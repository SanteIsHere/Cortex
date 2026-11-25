import type {VectorDatabaseValue} from '../database/vectorDatabase';
import {legacySavedChatTransactions,savedChatRows,savedChatOwner,withSavedChatOperation,type SavedChatOwnedTransactions,type SavedChatReader} from '../database/savedChatStorage';
import type {SavedChatReadOperations} from './savedChatReads';
import { randomUUID } from 'node:crypto';
import { chatPersistence, chatPersistenceUncertain } from '../database/chatPersistence';
import { createChatTurns } from './chatTurns';
import { stored, storedConversation, storedMessage, storedRecommendations, storedTimestamp } from '../database/chatValidation';
import type { Pool, PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import type { userService } from './userService';
import { DatabaseError } from '../database/errors';
import { validate } from '../database/validation';
import { chatUuid, createConversationInput, conversationPageInput, messagePageInput,
  decodeConversationCursor, encodeConversationCursor } from '../database/chatValidation';
import type { ChatIdentity, ConversationDto, ConversationPage, MessagePage, ChatMessageDto, ChatProvider } from '../types/chat';

type Users = Pick<ReturnType<typeof userService>, 'find'>;
type ConversationRow = RowDataPacket & ConversationDto;
type MessageRow = RowDataPacket & ChatMessageDto;
const conversationColumns = `conversation_id AS conversationId, title, status,
  last_turn_no AS lastTurnNo, (active_request_id IS NOT NULL) AS processing,
  DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS createdAt,
  DATE_FORMAT(updated_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS updatedAt`;
// DATETIME(3) values are explicitly written as UTC, independent of session timezone.
const iso = storedTimestamp;
function conversation(row: ConversationRow): ConversationDto {
  if (![true, false, 0, 1].includes(row.processing)) throw new DatabaseError(500, 'CHAT_DATA_INVALID', 'Stored chat data is invalid.');
  return stored(storedConversation, { ...row, processing: Boolean(row.processing), createdAt: iso(row.createdAt), updatedAt: iso(row.updatedAt) });
}
const missing = () => new DatabaseError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.');
export function chatService(pool: Pool, users: Users, provider?: ChatProvider, readOperations?: Pick<SavedChatReadOperations, 'list' | 'get'>, reservationStorage?: SavedChatOwnedTransactions, durableStorage?: SavedChatOwnedTransactions) {
  const storage = durableStorage ?? legacySavedChatTransactions(pool);
  async function owner(identity: ChatIdentity): Promise<number> {
    if (!identity?.uid) throw new DatabaseError(401, 'UNAUTHORIZED', 'Authentication required.');
    const user = await users.find(identity.uid);
    if (!user) throw new DatabaseError(403, 'CHAT_ACCOUNT_REQUIRED', 'An existing active account is required for persistent chat.');
    if (!user.is_active) throw new DatabaseError(403, 'ACCOUNT_INACTIVE', 'Account is inactive.');
    return user.user_id;
  }
  async function owned(connection: Pool | PoolConnection | SavedChatReader, ownerId: number, id: string, lock = false) {
    const [rows] = await savedChatRows<ConversationRow>(connection,
      `SELECT ${conversationColumns} FROM chat_conversations WHERE conversation_id = ? AND owner_user_id = ?${lock ? ' FOR UPDATE' : ''}`, [id, ownerId]);
    if (!rows[0]) throw missing();
    return conversation(rows[0]);
  }
  async function create(identity: ChatIdentity, input: unknown, operation: SavedChatOwnedTransactions) {
    const { creationKey } = validate(createConversationInput, input);
    const ownerId = await savedChatOwner(operation, identity, owner);
    try {
      return await operation.transaction(async connection => {
        await connection.write(
          `INSERT INTO chat_conversations (conversation_id, owner_user_id, creation_key, created_at, updated_at)
           VALUES (?, ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))`, [randomUUID(), ownerId, creationKey]);
        const [rows] = await savedChatRows<ConversationRow>(connection,
          `SELECT ${conversationColumns} FROM chat_conversations WHERE owner_user_id = ? AND creation_key = ? FOR UPDATE`, [ownerId, creationKey]);
        if (!rows[0]) throw new DatabaseError(500, 'CHAT_PERSISTENCE_FAILED', 'Could not retrieve conversation.');
        return { conversation: conversation(rows[0]), created: true };
      });
    } catch (error) {
      if (error instanceof DatabaseError) throw error;
      // Reconcile from a fresh connection after statement OR commit errors. Never repeat the INSERT.
      await savedChatOwner(operation, identity, owner);
      const [rows] = await savedChatRows<ConversationRow>(operation.read ? {read: operation.read} : pool,
        `SELECT ${conversationColumns} FROM chat_conversations WHERE owner_user_id = ? AND creation_key = ?`, [ownerId, creationKey]);
      if (rows[0]) return { conversation: conversation(rows[0]), created: false };
      throw chatPersistenceUncertain();
    }
  }

  async function list(identity: ChatIdentity, input: unknown = {}): Promise<ConversationPage> {
    const page = validate(conversationPageInput, input);
    const cursor = page.cursor ? decodeConversationCursor(page.cursor) : null;
    const ownerId = await owner(identity);
    const time = cursor?.updatedAt.replace('T', ' ').replace('Z', '');
    const [rows] = await pool.query<ConversationRow[]>(
      `SELECT ${conversationColumns} FROM chat_conversations WHERE owner_user_id = ?
       ${cursor ? 'AND (updated_at < ? OR (updated_at = ? AND conversation_id < ?))' : ''}
       ORDER BY updated_at DESC, conversation_id DESC LIMIT ?`,
      [ownerId, ...(cursor ? [time, time, cursor.conversationId] : []), page.limit + 1]);
    const conversations = rows.slice(0, page.limit).map(conversation);
    const last = conversations[conversations.length - 1];
    return { conversations, nextCursor: rows.length > page.limit && last
      ? encodeConversationCursor({ updatedAt: last.updatedAt, conversationId: last.conversationId }) : null };
  }
  async function get(identity: ChatIdentity, input: unknown): Promise<ConversationDto> {
    const id = validate(chatUuid, input);
    return owned(pool, await owner(identity), id);
  }
  async function messages(identity: ChatIdentity, input: unknown, query: unknown, operation: SavedChatOwnedTransactions): Promise<MessagePage> {
    const id = validate(chatUuid, input);
    const page = validate(messagePageInput, query);
    const ownerId = await savedChatOwner(operation, identity, owner);
    return operation.transaction(async connection => {
      await owned(connection, ownerId, id, true);
      const [turns] = await connection.read<[(RowDataPacket & { turnNo: number })[], unknown]>(
        `SELECT DISTINCT m.turn_no AS turnNo FROM chat_messages m
         JOIN chat_conversations c ON c.conversation_id = m.conversation_id
         WHERE c.owner_user_id = ? AND m.conversation_id = ? ${page.beforeTurn ? 'AND m.turn_no < ?' : ''}
         ORDER BY m.turn_no DESC LIMIT ?`, [ownerId, id, ...(page.beforeTurn ? [page.beforeTurn] : []), page.limit + 1]);
      const selected = turns.slice(0, page.limit);
      if (!selected.length) return { messages: [], nextBeforeTurn: null };
      const turnNumber = (value: unknown) => {
        if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > 4294967295) throw new DatabaseError(500, 'CHAT_DATA_INVALID', 'Stored turn number is invalid.');
        return Number(value);
      };
      const oldest = turnNumber(selected[selected.length - 1].turnNo);
      const newest = turnNumber(selected[0].turnNo);
      const [rows] = await connection.read<[MessageRow[], unknown]>(
        `SELECT m.message_id AS messageId, m.conversation_id AS conversationId, m.turn_no AS turnNo,
         m.role, m.request_id AS requestId, m.status, m.content,
         m.recommendation_snapshot AS recommendations, m.error_code AS errorCode,
         DATE_FORMAT(m.created_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS createdAt,
         DATE_FORMAT(m.completed_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS completedAt
         FROM chat_messages m JOIN chat_conversations c ON c.conversation_id = m.conversation_id
         WHERE c.owner_user_id = ? AND m.conversation_id = ? AND m.turn_no BETWEEN ? AND ?
         ORDER BY m.turn_no ASC, CASE m.role WHEN 'user' THEN 0 ELSE 1 END ASC`, [ownerId, id, oldest, newest]);
      return { messages: rows.map(row => stored(storedMessage, { ...row,
        recommendations: storedRecommendations(row.recommendations),
        createdAt: iso(row.createdAt), completedAt: row.completedAt === null ? null : iso(row.completedAt) })),
        nextBeforeTurn: turns.length > page.limit ? oldest : null };
    });
  }
  async function remove(identity: ChatIdentity, input: unknown, operation: SavedChatOwnedTransactions): Promise<void> {
    const id = validate(chatUuid, input);
    const ownerId = await savedChatOwner(operation, identity, owner);
    const [result] = await (operation.write ? operation.write<[ResultSetHeader, unknown]> : async (sql: string, values: readonly VectorDatabaseValue[]) => pool.execute<ResultSetHeader>(sql, [...values]))(
      'DELETE FROM chat_conversations WHERE conversation_id = ? AND owner_user_id = ?', [id, ownerId]);
    if (!result.affectedRows) throw missing();
  }
  /** Deletes every saved chat the user owns (messages cascade). Returns how many were deleted. */
  async function removeAll(identity: ChatIdentity, operation: SavedChatOwnedTransactions): Promise<number> {
    const ownerId = await savedChatOwner(operation, identity, owner);
    const [result] = await (operation.write ? operation.write<[ResultSetHeader, unknown]> : async (sql: string, values: readonly VectorDatabaseValue[]) => pool.execute<ResultSetHeader>(sql, [...values]))(
      'DELETE FROM chat_conversations WHERE owner_user_id = ?', [ownerId]);
    return result.affectedRows;
  }
  return {
    create: (identity: ChatIdentity, input: unknown) => chatPersistence(() => withSavedChatOperation(storage, operation => create(identity, input, operation))),
    list: (identity: ChatIdentity, input: unknown = {}) => chatPersistence(() => readOperations ? readOperations.list(identity, input) : list(identity, input)),
    get: (identity: ChatIdentity, input: unknown) => chatPersistence(() => readOperations ? readOperations.get(identity, input) : get(identity, input)),
    messages: (identity: ChatIdentity, input: unknown, query: unknown = {}) => chatPersistence(() => withSavedChatOperation(storage, operation => messages(identity, input, query, operation))),
    remove: (identity: ChatIdentity, input: unknown) => chatPersistence(() => withSavedChatOperation(storage, operation => remove(identity, input, operation))),
    removeAll: (identity: ChatIdentity) => chatPersistence(() => withSavedChatOperation(storage, operation => removeAll(identity, operation))),
    ...createChatTurns(pool, owner, provider, reservationStorage, durableStorage),
  };
}
