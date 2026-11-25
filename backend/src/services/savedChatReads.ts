/** Independently read-only saved-chat paths. Locked/durable reads deliberately remain with their transactions. */
import type {RowDataPacket} from 'mysql2/promise';
import type {SavedChatReader, SavedChatReadStorage} from '../database/savedChatStorage';
import type {VectorDatabaseLimits} from '../database/vectorDatabase';
import {chatPersistence} from '../database/chatPersistence';
import {DatabaseError} from '../database/errors';
import {validate} from '../database/validation';
import {chatUuid, conversationPageInput, decodeConversationCursor, encodeConversationCursor,
  stored, storedConversation, storedJson, storedTimestamp} from '../database/chatValidation';
import {vectorLibraryEntry, type VectorLibraryEntry, chatRequestContext} from '../database/vectorValidation';
import {chatRequestHash} from '../database/chatRequestHash';
import type {ChatIdentity, ChatProviderInput, ConversationDto, ConversationPage} from '../types/chat';
export interface SavedChatReadOptions { signal?: AbortSignal }
export interface SavedChatReadOperations {
  list(identity: ChatIdentity, input?: unknown, options?: SavedChatReadOptions): Promise<ConversationPage>;
  get(identity: ChatIdentity, input: unknown, options?: SavedChatReadOptions): Promise<ConversationDto>;
  preferences(ownerId: number, options?: SavedChatReadOptions): Promise<{preferredDifficulty: 'Easy' | 'Normal' | 'Hard' | 'Any'; availableTimeMinutes: number | null; userPlatforms: string[]; favoriteGenres: string[]}>;
  library(ownerId: number, options?: SavedChatReadOptions): Promise<VectorLibraryEntry[]>;
  loadRequest(input: ChatProviderInput, options?: SavedChatReadOptions): Promise<ReturnType<typeof chatRequestContext.parse>>;
  history(input: ChatProviderInput, options?: SavedChatReadOptions): Promise<unknown[]>;
}
const columns = `conversation_id AS conversationId, title, status,
  last_turn_no AS lastTurnNo, (active_request_id IS NOT NULL) AS processing,
  DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS createdAt,
  DATE_FORMAT(updated_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS updatedAt`;
function conversation(row: RowDataPacket): ConversationDto {
  if (![true, false, 0, 1].includes(row.processing)) throw new DatabaseError(500, 'CHAT_DATA_INVALID', 'Stored chat data is invalid.');
  return stored(storedConversation, {...row, processing: Boolean(row.processing), createdAt: storedTimestamp(row.createdAt), updatedAt: storedTimestamp(row.updatedAt)});
}
export function createSavedChatReads(storage: SavedChatReadStorage, limits: Readonly<Omit<VectorDatabaseLimits, 'signal'>>): SavedChatReadOperations {
  // Copy caller policy; nested helpers receive the same reader rather than creating/resetting scopes.
  const policy = Object.freeze({...limits});
  const run = <T>(options: SavedChatReadOptions | undefined, work: (reader: SavedChatReader) => Promise<T>) =>
    chatPersistence(() => storage.usingRead({...policy, signal: options?.signal}, work));
  async function owner(reader: SavedChatReader, identity: ChatIdentity) {
    if (!identity?.uid) throw new DatabaseError(401, 'UNAUTHORIZED', 'Authentication required.');
    const [rows] = await reader.read<[RowDataPacket[], unknown]>(
      'SELECT user_id, email, firebase_id, first_name, last_name, role, is_active FROM users WHERE firebase_id = ? AND BINARY firebase_id = BINARY ?', [identity.uid, identity.uid]);
    const user = rows[0];
    if (!user) throw new DatabaseError(403, 'CHAT_ACCOUNT_REQUIRED', 'An existing active account is required for persistent chat.');
    if (!user.is_active) throw new DatabaseError(403, 'ACCOUNT_INACTIVE', 'Account is inactive.');
    return user.user_id as number;
  }
  return {
    list: (identity, input = {}, options) => run(options, async reader => {
      const page = validate(conversationPageInput, input), cursor = page.cursor ? decodeConversationCursor(page.cursor) : null;
      const ownerId = await owner(reader, identity), time = cursor?.updatedAt.replace('T', ' ').replace('Z', '');
      const [rows] = await reader.read<[RowDataPacket[], unknown]>(
        `SELECT ${columns} FROM chat_conversations WHERE owner_user_id = ?
       ${cursor ? 'AND (updated_at < ? OR (updated_at = ? AND conversation_id < ?))' : ''}
       ORDER BY updated_at DESC, conversation_id DESC LIMIT ?`,
        [ownerId, ...(cursor ? [time!, time!, cursor.conversationId] : []), page.limit + 1]);
      const conversations = rows.slice(0, page.limit).map(conversation), last = conversations[conversations.length - 1];
      return {conversations, nextCursor: rows.length > page.limit && last ? encodeConversationCursor({updatedAt: last.updatedAt, conversationId: last.conversationId}) : null};
    }),
    get: (identity, input, options) => run(options, async reader => {
      const id = validate(chatUuid, input), ownerId = await owner(reader, identity);
      const [rows] = await reader.read<[RowDataPacket[], unknown]>(`SELECT ${columns} FROM chat_conversations WHERE conversation_id = ? AND owner_user_id = ?`, [id, ownerId]);
      if (!rows[0]) throw new DatabaseError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.');
      return conversation(rows[0]);
    }),
    preferences: (ownerId, options) => run(options, async reader => {
      const [prefRows] = await reader.read<[RowDataPacket[], unknown]>(
        `SELECT preferred_difficulty, available_time_minutes
     FROM user_preferences
     WHERE user_id = ?
     LIMIT 1`, [ownerId]);
      const [platRows] = await reader.read<[RowDataPacket[], unknown]>(
        `SELECT p.name
     FROM user_platforms up
     JOIN platforms p ON up.platform_id = p.platform_id
     WHERE up.user_id = ?`, [ownerId]);
      const [genreRows] = await reader.read<[RowDataPacket[], unknown]>(
        `SELECT g.name
     FROM user_preferred_genres upg
     JOIN genres g ON upg.genre_id = g.genre_id
     WHERE upg.user_id = ?`, [ownerId]);
      const preferredDifficulty: 'Easy' | 'Normal' | 'Hard' | 'Any' = ['Easy', 'Normal', 'Hard'].includes(prefRows[0]?.preferred_difficulty) ? prefRows[0].preferred_difficulty : 'Any';
      return {preferredDifficulty, availableTimeMinutes: prefRows[0]?.available_time_minutes ?? null,
        userPlatforms: platRows.map(r => r.name as string), favoriteGenres: genreRows.map(r => r.name as string)};
    }),
    library: (ownerId, options) => run(options, async reader => {
      const [rows] = await reader.read<[RowDataPacket[], unknown]>(
        `SELECT g.title, ugl.status, ugl.rating, ugl.review_text
         FROM user_game_library ugl JOIN games g ON g.game_id = ugl.game_id
         WHERE ugl.user_id = ?
           AND ugl.status IN ('backlog', 'playing', 'completed', 'dropped')
         ORDER BY (ugl.rating IS NULL), ugl.rating DESC, ugl.updated_at DESC
         LIMIT 40`, [ownerId]);
      let reviewsIncluded = 0;
      return rows.flatMap(row => {
        const hasReview = typeof row.review_text === 'string' && row.review_text.trim() !== '';
        const review = hasReview && reviewsIncluded < 8 ? row.review_text.trim().slice(0, 200) : null;
        if (review) reviewsIncluded++;
        const entry = vectorLibraryEntry.safeParse({title: row.title, status: row.status, rating: row.rating ?? null, review});
        return entry.success ? [entry.data] : [];
      });
    }),
    loadRequest: (input, options) => run(options, async reader => {
      const [rows] = await reader.read<[RowDataPacket[], unknown]>(
        `SELECT m.content, m.request_hash AS requestHash, m.request_context AS requestContext
       FROM chat_messages m JOIN chat_conversations c ON c.conversation_id = m.conversation_id
       JOIN users owner ON owner.user_id = c.owner_user_id AND owner.is_active = TRUE
       WHERE c.owner_user_id = ? AND c.conversation_id = ? AND m.request_id = ?
         AND m.turn_no = ? AND m.role = 'user' AND m.status = 'completed'`,
        [input.ownerUserId, input.conversationId, input.requestId, input.turnNo]);
      if (rows.length !== 1) throw new DatabaseError(404, 'CHAT_REQUEST_NOT_FOUND', 'Turn not found.');
      const row = rows[0], context = stored(chatRequestContext, storedJson(row.requestContext, 16384));
      if (row.content !== input.message || context.filter !== input.filter || context.expectedLastTurnNo !== input.turnNo - 1 ||
        (context.ignoreUserPreferences === true) !== input.ignoreUserPreferences ||
        row.requestHash !== chatRequestHash({message: input.message, filter: input.filter, expectedLastTurnNo: context.expectedLastTurnNo, ignoreUserPreferences: input.ignoreUserPreferences})) {
        throw new DatabaseError(500, 'CHAT_DATA_INVALID', 'Stored chat input is invalid.');
      }
      return context;
    }),
    history: (input, options) => run(options, async reader => {
      const [rows] = await reader.read<[RowDataPacket[], unknown]>(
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
