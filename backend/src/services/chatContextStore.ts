import {legacySavedChatTransactions,savedChatRows,withSavedChatOperation,type SavedChatOwnedTransactions,type SavedChatReader} from '../database/savedChatStorage';
import type {SavedChatReadOperations} from './savedChatReads';
import type { Pool, PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { chatPersistence } from '../database/chatPersistence';
import { DatabaseError } from '../database/errors';
import { stored, storedJson } from '../database/chatValidation';
import { chatRequestContext, generationContext, GenerationContext } from '../database/vectorValidation';
import { chatRequestHash } from '../database/chatRequestHash';
import type { ChatProviderInput } from '../types/chat';
export interface ChatContextStore {
  loadRequest(input: ChatProviderInput): Promise<ReturnType<typeof chatRequestContext.parse>>;
  freezeRequest(input: ChatProviderInput, context: GenerationContext): Promise<GenerationContext>;
  history(input: ChatProviderInput): Promise<unknown[]>;
}
export function chatContextStore(pool: Pool, readOperations?: Pick<SavedChatReadOperations, 'loadRequest' | 'history'>, ownedTransactions?: SavedChatOwnedTransactions): ChatContextStore {
  const transactions = ownedTransactions ?? legacySavedChatTransactions(pool);
  async function readRequest(db: Pool | PoolConnection | SavedChatReader, input: ChatProviderInput, lock = false) {
    const [rows] = await savedChatRows(db,
      `SELECT m.content, m.request_hash AS requestHash, m.request_context AS requestContext
       FROM chat_messages m JOIN chat_conversations c ON c.conversation_id = m.conversation_id
       JOIN users owner ON owner.user_id = c.owner_user_id AND owner.is_active = TRUE
       WHERE c.owner_user_id = ? AND c.conversation_id = ? AND m.request_id = ?
         AND m.turn_no = ? AND m.role = 'user' AND m.status = 'completed'${lock ? ' FOR UPDATE' : ''}`,
      [input.ownerUserId, input.conversationId, input.requestId, input.turnNo]);
    if (rows.length !== 1) throw new DatabaseError(404, 'CHAT_REQUEST_NOT_FOUND', 'Turn not found.');
    const row = rows[0];
    const context = stored(chatRequestContext, storedJson(row.requestContext, 16384));
    if (row.content !== input.message || context.filter !== input.filter || context.expectedLastTurnNo !== input.turnNo - 1 ||
      (context.ignoreUserPreferences === true) !== input.ignoreUserPreferences ||
      row.requestHash !== chatRequestHash({ message: input.message, filter: input.filter, expectedLastTurnNo: context.expectedLastTurnNo,
        ignoreUserPreferences: input.ignoreUserPreferences })) {
      throw new DatabaseError(500, 'CHAT_DATA_INVALID', 'Stored chat input is invalid.');
    }
    return context;
  }
  return {
    loadRequest: input => chatPersistence(() => readOperations ? readOperations.loadRequest(input) : readRequest(pool, input)),
    freezeRequest: (input, rawContext) => chatPersistence(() => withSavedChatOperation(transactions, operation => operation.transaction(async connection => {
      const context = stored(generationContext, rawContext);
      // No external calls occur while this transaction holds the conversation lock.
      const [owners] = await connection.read<[RowDataPacket[], unknown]>(
        `SELECT c.conversation_id FROM chat_conversations c JOIN users owner ON owner.user_id = c.owner_user_id AND owner.is_active = TRUE
         WHERE c.owner_user_id = ? AND c.conversation_id = ? AND c.active_request_id = ?
           AND c.active_attempt_id = ? AND c.last_turn_no = ? AND c.status = 'active'
           AND c.lease_expires_at > UTC_TIMESTAMP(3) FOR UPDATE`,
        [input.ownerUserId, input.conversationId, input.requestId, input.attemptId, input.turnNo]);
      if (owners.length !== 1) throw new DatabaseError(409, 'STALE_ATTEMPT', 'Attempt no longer owns this turn.');
      const original = await readRequest(connection, input, true);
      if (original.generationContext) return original.generationContext;
      const [updated] = await connection.write<[ResultSetHeader, unknown]>(
        `UPDATE chat_messages m JOIN chat_conversations c ON c.conversation_id = m.conversation_id
         SET m.request_context = ?, m.model_name = ?, m.prompt_version = ?
         WHERE c.owner_user_id = ? AND c.conversation_id = ? AND m.request_id = ? AND m.turn_no = ?`,
        [JSON.stringify({ ...original, generationContext: context }), context.model, context.promptVersion,
          input.ownerUserId, input.conversationId, input.requestId, input.turnNo]);
      if (updated.affectedRows !== 2) throw new DatabaseError(500, 'CHAT_DATA_INVALID', 'Stored chat pair is invalid.');
      return context;
    }))),
    history: input => chatPersistence(async () => {
      if (readOperations) return readOperations.history(input);
      // At most 30 completed candidate pairs are scanned, allowing malformed pairs to be skipped.
      const [rows] = await pool.query<RowDataPacket[]>(
        `SELECT c.owner_user_id AS ownerUserId, m.message_id AS messageId, m.conversation_id AS conversationId,
         m.turn_no AS turnNo, m.role, m.request_id AS requestId, m.status, m.content,
         m.recommendation_snapshot AS recommendations, m.error_code AS errorCode,
         DATE_FORMAT(m.created_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS createdAt,
         DATE_FORMAT(m.completed_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS completedAt,
         m.request_hash AS requestHash, m.request_context AS requestContext
         FROM chat_messages m JOIN chat_conversations c ON c.conversation_id = m.conversation_id
         JOIN users owner ON owner.user_id = c.owner_user_id AND owner.is_active = TRUE
         WHERE c.owner_user_id = ? AND c.conversation_id = ? AND m.turn_no < ? AND m.request_id <> ?
         AND m.status = 'completed' AND m.role IN ('user', 'assistant')
         AND EXISTS (SELECT 1 FROM chat_messages partner WHERE partner.conversation_id = m.conversation_id
           AND partner.turn_no = m.turn_no AND partner.request_id = m.request_id
           AND partner.request_hash = m.request_hash AND partner.status = 'completed'
           AND partner.role = CASE m.role WHEN 'user' THEN 'assistant' ELSE 'user' END)
         ORDER BY m.turn_no DESC, CASE m.role WHEN 'user' THEN 0 ELSE 1 END LIMIT 60`,
        [input.ownerUserId, input.conversationId, input.turnNo, input.requestId]);
      return rows;
    }),
  };
}
