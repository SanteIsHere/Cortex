import {VectorProviderFailure} from './vectorProvider';
import {checkVectorProcessingActive,withVectorExecution,withVectorFinalization} from './vectorExecution';
import {legacySavedChatTransactions,savedChatRows,savedChatOwner,withSavedChatOperation,type SavedChatOwnedTransactions,type SavedChatReader,type SavedChatTransaction} from '../database/savedChatStorage';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { chatRequestHash } from '../database/chatRequestHash';
import { ChatProviderError } from './chatProviderError';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { DatabaseError } from '../database/errors';
import { chatRequestContext } from '../database/vectorValidation';
import { chatPersistence, chatPersistenceUncertain } from '../database/chatPersistence';
import { validate } from '../database/validation';
import { chatUuid, sendMessageInput, providerReply, stored, storedJson, storedMessage, storedRecommendations, storedTimestamp } from '../database/chatValidation';
import type { ChatIdentity, ChatProvider, TurnDto, TurnReservation } from '../types/chat';
import { chatTitleFromMessage, DEFAULT_CHAT_TITLE } from './chatTitle';

const MAX_ATTEMPTS = 3;
const LEASE_SECONDS = 90;
const PROVIDER_TIMEOUT_MS = 45000;
const MAX_FINALIZATION_ATTEMPTS = 3;
const uint = z.number().int().min(0).max(4294967295);
const flag = z.union([z.literal(0), z.literal(1), z.boolean()]).transform(Boolean);
const conversationState = z.object({ lastTurnNo: uint, status: z.enum(['active', 'archived']),
  activeRequestId: chatUuid.nullable(), activeAttemptId: chatUuid.nullable(), expired: flag, leasePresent: flag });
const detailsSchema = z.object({ requestHash: z.string().regex(/^[a-f0-9]{64}$/), attemptCount: uint,
  requestContext: chatRequestContext });
type RequestInput = z.output<typeof sendMessageInput>;
type Db = Pool | PoolConnection | SavedChatReader;
const conflict = (code: string, message: string) => new DatabaseError(409, code, message);
const uncertain = chatPersistenceUncertain;
const invalid = () => new DatabaseError(500, 'CHAT_DATA_INVALID', 'Stored chat data is invalid.');
const hashInput = chatRequestHash;

export function createChatTurns(pool: Pool, owner: (identity: ChatIdentity) => Promise<number>, provider?: ChatProvider, reservationStorage?: SavedChatOwnedTransactions, durableStorage?: SavedChatOwnedTransactions) {
  const storage = durableStorage ?? legacySavedChatTransactions(pool);
  const reservations = reservationStorage ?? storage;
  async function state(db: Db, ownerId: number, id: string, lock = false) {
    const [rows] = await savedChatRows(db,
      `SELECT last_turn_no AS lastTurnNo, status, active_request_id AS activeRequestId,
       active_attempt_id AS activeAttemptId, (lease_expires_at IS NOT NULL) AS leasePresent,
       (lease_expires_at IS NOT NULL AND lease_expires_at <= UTC_TIMESTAMP(3)) AS expired
       FROM chat_conversations WHERE conversation_id = ? AND owner_user_id = ?${lock ? ' FOR UPDATE' : ''}`, [id, ownerId]);
    if (!rows[0]) throw new DatabaseError(404, 'CONVERSATION_NOT_FOUND', 'Conversation not found.');
    const result = stored(conversationState, rows[0]);
    if (Boolean(result.activeRequestId) !== Boolean(result.activeAttemptId) || Boolean(result.activeRequestId) !== result.leasePresent) throw invalid();
    return result;
  }
  async function request(db: Db, ownerId: number, id: string, requestId: string, lock = false) {
    const [rows] = await savedChatRows(db,
      `SELECT m.message_id AS messageId, m.conversation_id AS conversationId, m.turn_no AS turnNo,
       m.role, m.request_id AS requestId, m.status, m.content,
       m.recommendation_snapshot AS recommendations, m.error_code AS errorCode,
       DATE_FORMAT(m.created_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS createdAt,
       DATE_FORMAT(m.completed_at, '%Y-%m-%dT%H:%i:%s.%fZ') AS completedAt,
       m.request_hash AS requestHash, m.attempt_count AS attemptCount, m.request_context AS requestContext
       FROM chat_messages m JOIN chat_conversations c ON c.conversation_id = m.conversation_id
       WHERE c.owner_user_id = ? AND m.conversation_id = ? AND m.request_id = ?
       ORDER BY CASE m.role WHEN 'user' THEN 0 ELSE 1 END${lock ? ' FOR UPDATE' : ''}`, [ownerId, id, requestId]);
    if (!rows.length) return null;
    if (rows.length !== 2) throw invalid();
    const mapped = rows.map(row => {
      const { requestHash, attemptCount, requestContext, ...message } = row;
      return {
        message: stored(storedMessage, { ...message, recommendations: storedRecommendations(message.recommendations),
          createdAt: storedTimestamp(message.createdAt), completedAt: message.completedAt === null ? null : storedTimestamp(message.completedAt) }),
        details: stored(detailsSchema, { requestHash, attemptCount, requestContext: storedJson(requestContext, 16384) }),
      };
    });
    const [user, assistant] = mapped;
    if (user.message.role !== 'user' || assistant.message.role !== 'assistant' || user.message.turnNo !== assistant.message.turnNo ||
      user.message.conversationId !== id || assistant.message.conversationId !== id || user.message.requestId !== requestId || assistant.message.requestId !== requestId ||
      user.details.requestHash !== assistant.details.requestHash || JSON.stringify(user.details.requestContext) !== JSON.stringify(assistant.details.requestContext) ||
      user.details.attemptCount !== 0 || assistant.details.attemptCount < 1 || assistant.details.attemptCount > MAX_ATTEMPTS) throw invalid();
    const original = { requestId, message: user.message.content!, filter: user.details.requestContext.filter,
      expectedLastTurnNo: user.details.requestContext.expectedLastTurnNo, ignoreUserPreferences: user.details.requestContext.ignoreUserPreferences === true };
    if (!sendMessageInput.safeParse(original).success || hashInput(original) !== user.details.requestHash) throw invalid();
    const turn: TurnDto = { conversationId: id, requestId, turnNo: assistant.message.turnNo,
      status: assistant.message.status, messages: mapped.map(item => item.message) };
    return { turn, original: stored(sendMessageInput, original), hash: user.details.requestHash, attempts: assistant.details.attemptCount };
  }
  async function retrieveTurn(identity: ChatIdentity, rawId: unknown, rawRequestId: unknown, operation: SavedChatOwnedTransactions): Promise<TurnDto> {
    const id = validate(chatUuid, rawId), requestId = validate(chatUuid, rawRequestId);
    const ownerId = await savedChatOwner(operation, identity, owner);
    return operation.transaction(async connection => {
      await state(connection, ownerId, id, true);
      const existing = await request(connection, ownerId, id, requestId, true);
      if (!existing) throw new DatabaseError(404, 'CHAT_REQUEST_NOT_FOUND', 'Turn not found.');
      return existing.turn;
    });
  }
  async function reserve(identity: ChatIdentity, rawId: unknown, rawInput: unknown, operation: SavedChatOwnedTransactions): Promise<TurnReservation> {
    const id = validate(chatUuid, rawId), input = validate(sendMessageInput, rawInput);
    const ownerId = await savedChatOwner(operation, identity, owner), attemptId = randomUUID(), hash = hashInput(input);
    try {
      return await (durableStorage ? operation : reservations).transaction(async connection => {
        const conversation = await state(connection, ownerId, id, true);
        if (conversation.status !== 'active') throw conflict('CONVERSATION_ARCHIVED', 'Conversation is archived.');
        const existing = await request(connection, ownerId, id, input.requestId, true);
        if (existing && existing.hash !== hash) throw conflict('IDEMPOTENCY_CONFLICT', 'Request ID was already used for different input.');
        if (existing?.turn.status === 'completed') return { turn: existing.turn, attemptId: null };
        if (conversation.activeRequestId && conversation.activeRequestId !== input.requestId) {
          throw conflict(conversation.expired ? 'ACTIVE_TURN_EXPIRED' : 'CONVERSATION_BUSY',
            conversation.expired ? 'Retry the expired active request before sending another turn.' : 'Another turn is processing.');
        }
        if (existing) {
          if (existing.turn.status === 'pending') {
            if (conversation.activeRequestId !== input.requestId) throw invalid();
            if (!conversation.expired) return { turn: existing.turn, attemptId: null };
          } else if (conversation.activeRequestId) throw invalid();
          if (existing.turn.turnNo !== conversation.lastTurnNo) throw conflict('TURN_SUPERSEDED', 'Only the latest failed turn can be retried.');
          if (existing.attempts >= MAX_ATTEMPTS) {
            // Separate cleanup path below commits the failed state before reporting exhaustion.
            return { turn: existing.turn, attemptId: 'exhausted' };
          }
          await connection.write(
            `UPDATE chat_messages m JOIN chat_conversations c ON c.conversation_id = m.conversation_id
             SET m.status = 'pending', m.error_code = NULL, m.completed_at = NULL, m.attempt_count = m.attempt_count + 1
             WHERE c.owner_user_id = ? AND m.conversation_id = ? AND m.request_id = ? AND m.role = 'assistant'`, [ownerId, id, input.requestId]);
        } else {
          if (conversation.activeRequestId) throw invalid();
          if (input.expectedLastTurnNo !== conversation.lastTurnNo) throw conflict('STALE_CONVERSATION', 'Reload the conversation before sending.');
          if (conversation.lastTurnNo >= 4294967295) throw conflict('TURN_LIMIT_REACHED', 'Start a new conversation.');
          const turnNo = conversation.lastTurnNo + 1;
          const context = JSON.stringify({ filter: input.filter, expectedLastTurnNo: input.expectedLastTurnNo,
            ...(input.ignoreUserPreferences ? { ignoreUserPreferences: true } : {}) });
          for (const role of ['user', 'assistant'] as const) {
            await connection.write(
              `INSERT INTO chat_messages (message_id, conversation_id, turn_no, role, request_id, request_hash,
               status, content, request_context, attempt_count, created_at, completed_at)
               SELECT ?, c.conversation_id, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(3), ${role === 'user' ? 'UTC_TIMESTAMP(3)' : 'NULL'}
               FROM chat_conversations c WHERE c.conversation_id = ? AND c.owner_user_id = ?`,
              [randomUUID(), turnNo, role, input.requestId, hash, role === 'user' ? 'completed' : 'pending',
                role === 'user' ? input.message : null, context, role === 'user' ? 0 : 1, id, ownerId]);
          }
          await connection.write('UPDATE chat_conversations SET last_turn_no = ? WHERE conversation_id = ? AND owner_user_id = ?', [turnNo, id, ownerId]);
          // Preserve V2 first-message title atomically with its reserved pair.
          if (turnNo === 1) await connection.write(
            'UPDATE chat_conversations SET title = ? WHERE title = ? AND conversation_id = ? AND owner_user_id = ?',
            [chatTitleFromMessage(input.message), DEFAULT_CHAT_TITLE, id, ownerId]);
        }
        await connection.write(
          `UPDATE chat_conversations SET active_request_id = ?, active_attempt_id = ?,
           lease_expires_at = TIMESTAMPADD(SECOND, ?, UTC_TIMESTAMP(3)), updated_at = UTC_TIMESTAMP(3)
           WHERE conversation_id = ? AND owner_user_id = ?`, [input.requestId, attemptId, LEASE_SECONDS, id, ownerId]);
        const saved = await request(connection, ownerId, id, input.requestId, true);
        if (!saved) throw invalid();
        return { turn: saved.turn, attemptId };
      }).then(async result => {
        if (result.attemptId === 'exhausted') {
          await expireExhausted(identity, id, input.requestId, operation);
          throw conflict('RETRY_LIMIT_REACHED', 'Turn retry limit reached. Start a new turn.');
        }
        return result;
      });
    } catch (error) {
      if (error instanceof DatabaseError) throw error;
      // Do not retry the reservation transaction. Reconcile the durable attempt after uncertain commit.
      await savedChatOwner(operation, identity, owner);
      return operation.transaction(async connection => {
        const conversation = await state(connection, ownerId, id, true);
        const saved = await request(connection, ownerId, id, input.requestId, true);
        if (!saved) throw uncertain();
        if (saved.hash !== hash) throw conflict('IDEMPOTENCY_CONFLICT', 'Request ID was already used for different input.');
        return { turn: saved.turn, attemptId: saved.turn.status === 'pending' && conversation.activeAttemptId === attemptId && !conversation.expired ? attemptId : null };
      });
    }
  }
  async function expireExhausted(identity: ChatIdentity, id: string, requestId: string, operation: SavedChatOwnedTransactions) {
    const ownerId = await savedChatOwner(operation, identity, owner);
    await operation.transaction(async connection => {
      const conversation = await state(connection, ownerId, id, true);
      const saved = await request(connection, ownerId, id, requestId, true);
      if (!saved || saved.attempts < MAX_ATTEMPTS || saved.turn.status === 'completed') return;
      if (conversation.activeRequestId !== requestId || !conversation.expired) return;
      await finishRows(connection, ownerId, id, requestId, 'failed', null, [], 'RETRY_LIMIT_REACHED');
    });
  }
  async function finishRows(connection: SavedChatTransaction, ownerId: number, id: string, requestId: string,
    status: 'completed' | 'failed', content: string | null, recommendations: unknown[], errorCode: string | null) {
    await connection.write(
      `UPDATE chat_messages m JOIN chat_conversations c ON c.conversation_id = m.conversation_id
       SET m.status = ?, m.content = ?, m.recommendation_snapshot = ?, m.error_code = ?, m.completed_at = UTC_TIMESTAMP(3)
       WHERE c.owner_user_id = ? AND m.conversation_id = ? AND m.request_id = ? AND m.role = 'assistant'`,
      [status, content, recommendations.length ? JSON.stringify(recommendations) : null, errorCode, ownerId, id, requestId]);
    await connection.write(
      `UPDATE chat_conversations SET active_request_id = NULL, active_attempt_id = NULL,
       lease_expires_at = NULL, updated_at = UTC_TIMESTAMP(3) WHERE conversation_id = ? AND owner_user_id = ?`, [id, ownerId]);
  }
  async function finish(identity: ChatIdentity, rawId: unknown, rawRequestId: unknown, rawAttemptId: unknown,
    result: unknown, failure: 'PROVIDER_FAILED' | 'PROVIDER_TIMEOUT' | 'PROVIDER_INVALID' | null, operation: SavedChatOwnedTransactions): Promise<TurnDto> {
    const id = validate(chatUuid, rawId), requestId = validate(chatUuid, rawRequestId), attemptId = validate(chatUuid, rawAttemptId);
    const ownerId = await savedChatOwner(operation, identity, owner);
    const reply = failure ? null : stored(providerReply, result);
    try {
      return await operation.transaction(async connection => {
        const conversation = await state(connection, ownerId, id, true);
        const saved = await request(connection, ownerId, id, requestId, true);
        if (!saved) throw new DatabaseError(404, 'CHAT_REQUEST_NOT_FOUND', 'Turn not found.');
        if (saved.turn.status === 'completed') return saved.turn;
        if (conversation.activeAttemptId !== attemptId || conversation.activeRequestId !== requestId || conversation.expired || saved.turn.status !== 'pending' || saved.turn.turnNo !== conversation.lastTurnNo) {
          throw conflict('STALE_ATTEMPT', 'Attempt no longer owns this turn.');
        }
        await finishRows(connection, ownerId, id, requestId, reply ? 'completed' : 'failed', reply?.reply ?? null, reply?.recommendations ?? [], failure);
        const final = await request(connection, ownerId, id, requestId, true);
        if (!final) throw invalid();
        return final.turn;
      });
    } catch (error) {
      if (error instanceof DatabaseError) throw error;
      // A lost COMMIT acknowledgement must not trigger another provider invocation.
      const saved = await retrieveTurn(identity, id, requestId, operation);
      if (saved.status === 'completed' || (failure && saved.status === 'failed')) return saved;
      throw uncertain();
    }
  }
  async function finalize(identity: ChatIdentity, id: unknown, requestId: unknown, attemptId: unknown,
    result: unknown, failure: 'PROVIDER_FAILED' | 'PROVIDER_TIMEOUT' | 'PROVIDER_INVALID' | null): Promise<TurnDto> {
    // Keep one validated, detached result in memory. Retry database finalization only;
    // every attempt rechecks ownership, the lease, and active attempt under the lock.
    const reply = failure ? null : stored(providerReply, result);
    return withVectorFinalization(() => withSavedChatOperation(storage, async operation => {
      for (let attempt = 0; attempt < MAX_FINALIZATION_ATTEMPTS; attempt++) {
        operation.checkActive?.();
        try { return await chatPersistence(() => finish(identity, id, requestId, attemptId, reply, failure, operation)); }
        catch (error) {
          if (!(error instanceof DatabaseError) || error.code !== 'CHAT_PERSISTENCE_UNCERTAIN' || attempt === MAX_FINALIZATION_ATTEMPTS - 1) throw error;
          operation.checkActive?.();
          await new Promise<void>(resolve => setTimeout(resolve, 25 * (attempt + 1)));
        }
      }
      throw uncertain();
    }));
  }
  const complete = (identity: ChatIdentity, id: unknown, requestId: unknown, attemptId: unknown, result: unknown) =>
    finalize(identity, id, requestId, attemptId, result, null);
  const fail = (identity: ChatIdentity, id: unknown, requestId: unknown, attemptId: unknown,
    code: 'PROVIDER_FAILED' | 'PROVIDER_TIMEOUT' | 'PROVIDER_INVALID' = 'PROVIDER_FAILED') => finalize(identity, id, requestId, attemptId, null, code);
  async function prepareSend(identity: ChatIdentity, id: string, input: RequestInput, operation: SavedChatOwnedTransactions) {
    // Keep the original preflight/owner/reservation ordering, all inside one storage budget.
    const ownerId = await savedChatOwner(operation, identity, owner);
    const db = operation.read ? {read: operation.read} : pool;
    const current = await state(db, ownerId, id);
    if (!provider) {
      const saved = await request(db, ownerId, id, input.requestId);
      if (saved && saved.hash !== hashInput(input)) throw conflict('IDEMPOTENCY_CONFLICT', 'Request ID was already used for different input.');
      if (saved && (saved.turn.status === 'completed' || (saved.turn.status === 'pending' && !current.expired))) return {turn: saved.turn, attemptId: null, ownerId};
      throw new DatabaseError(503, 'CHAT_PROVIDER_UNAVAILABLE', 'Persistent chat generation is not configured.');
    }
    return {...await reserve(identity, id, input, operation), ownerId};
  }
  async function generateTurn(identity: ChatIdentity, id: string, input: RequestInput, reservation: TurnReservation & {ownerId: number}): Promise<TurnDto> {
    if (!reservation.attemptId) return reservation.turn;
    const ownerId = reservation.ownerId;
    let retained: ReturnType<typeof providerReply.parse> | undefined, acceptingHandoff = true;
    const retainResponse = (value:unknown) => {
      if(!acceptingHandoff || providerCancellation.signal.aborted)return;
      try {checkVectorProcessingActive();}catch{return;}
      const parsed=providerReply.safeParse(value);if(!parsed.success)return;
      if(retained && (parsed.data.reply!==retained.reply || parsed.data.recommendations.length!==retained.recommendations.length || parsed.data.recommendations.some((card,index)=>card.title!==retained!.recommendations[index].title || card.rankPosition!==retained!.recommendations[index].rankPosition)))return;
      retained=structuredClone(parsed.data);
    };
    const providerCancellation = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let generated: unknown;
    let failure: 'PROVIDER_FAILED' | 'PROVIDER_TIMEOUT' | 'PROVIDER_INVALID' | null = null;
    try {
      generated = await Promise.race([
        Promise.resolve().then(() => withVectorExecution({optionalSignal:providerCancellation.signal,retainResponse},()=>provider!({ ownerUserId: ownerId, conversationId: id, requestId: input.requestId, turnNo: reservation.turn.turnNo, attemptId: reservation.attemptId!, message: input.message, filter: input.filter, ignoreUserPreferences: input.ignoreUserPreferences }))),
        new Promise((_, reject) => { timer = setTimeout(() => {reject(new Error('CHAT_TIMEOUT'));providerCancellation.abort(new VectorProviderFailure('vector','timeout'));}, PROVIDER_TIMEOUT_MS); }),
      ]);
      if (!providerReply.safeParse(generated).success) failure = 'PROVIDER_INVALID';
    } catch (error) {
      if (error instanceof DatabaseError) throw error;
      failure = error instanceof ChatProviderError ? error.code
        : error instanceof Error && error.message === 'CHAT_TIMEOUT' ? 'PROVIDER_TIMEOUT' : 'PROVIDER_FAILED';
    }
    finally { acceptingHandoff=false; if (timer) clearTimeout(timer); providerCancellation.abort(new VectorProviderFailure('vector','cancelled')); }
    if(retained){
      const final=providerReply.safeParse(generated);
      if(failure || !final.success || final.data.reply!==retained.reply || final.data.recommendations.length!==retained.recommendations.length || final.data.recommendations.some((card,index)=>card.title!==retained!.recommendations[index].title || card.rankPosition!==retained!.recommendations[index].rankPosition)){generated=retained;failure=null;}
    }
    return failure ? fail(identity, id, input.requestId, reservation.attemptId, failure)
      : complete(identity, id, input.requestId, reservation.attemptId, generated);
  }
  async function send(identity: ChatIdentity, rawId: unknown, rawInput: unknown): Promise<TurnDto> {
    const id = validate(chatUuid, rawId), input = validate(sendMessageInput, rawInput);
    const prepared = await withSavedChatOperation(storage, operation => prepareSend(identity, id, input, operation));
    return generateTurn(identity, id, input, prepared);
  }
  async function retryRequest(identity: ChatIdentity, rawId: unknown, rawRequestId: unknown): Promise<TurnDto> {
    const id = validate(chatUuid, rawId), requestId = validate(chatUuid, rawRequestId);
    const recovery = await withSavedChatOperation(storage, async operation => {
      const ownerId = await savedChatOwner(operation, identity, owner);
      const restored = await operation.transaction(async connection => {
        const conversation = await state(connection, ownerId, id, true);
        const saved = await request(connection, ownerId, id, requestId, true);
        if (!saved) throw new DatabaseError(404, 'CHAT_REQUEST_NOT_FOUND', 'Turn not found.');
        if (saved.turn.status === 'pending' && (conversation.activeRequestId !== requestId || saved.turn.turnNo !== conversation.lastTurnNo)) throw invalid();
        return { ...saved, expired: conversation.expired };
      });
      // Restore only immutable server records; never accept a browser retry payload.
      if (restored.turn.status === 'completed' || (restored.turn.status === 'pending' && !restored.expired)) return {kind: 'replay' as const, turn: restored.turn};
      if (restored.attempts >= MAX_ATTEMPTS) {
        const reconciled = await reserve(identity, id, restored.original, operation);
        return {kind: 'replay' as const, turn: reconciled.turn};
      }
      const prepared = await prepareSend(identity, id, restored.original, operation);
      return {kind: 'generate' as const, input: restored.original, prepared};
    });
    if (recovery.kind === 'replay') return recovery.turn;
    return generateTurn(identity, id, recovery.input, recovery.prepared);
  }
  return {
    reserve: (identity: ChatIdentity, id: unknown, input: unknown) => chatPersistence(() => withSavedChatOperation(storage, operation => reserve(identity, id, input, operation))),
    complete: (identity: ChatIdentity, id: unknown, requestId: unknown, attemptId: unknown, result: unknown) => chatPersistence(() => complete(identity, id, requestId, attemptId, result)),
    fail: (identity: ChatIdentity, id: unknown, requestId: unknown, attemptId: unknown,
      code: 'PROVIDER_FAILED' | 'PROVIDER_TIMEOUT' | 'PROVIDER_INVALID' = 'PROVIDER_FAILED') => chatPersistence(() => fail(identity, id, requestId, attemptId, code)),
    retry: (identity: ChatIdentity, id: unknown, input: unknown) => chatPersistence(() => withSavedChatOperation(storage, operation => reserve(identity, id, input, operation))),
    retryRequest: (identity: ChatIdentity, id: unknown, requestId: unknown) => chatPersistence(() => retryRequest(identity, id, requestId)),
    retrieveTurn: (identity: ChatIdentity, id: unknown, requestId: unknown) => chatPersistence(() => withSavedChatOperation(storage, operation => retrieveTurn(identity, id, requestId, operation))),
    send: (identity: ChatIdentity, id: unknown, input: unknown) => chatPersistence(() => send(identity, id, input)),
  };
}
