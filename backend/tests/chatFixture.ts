import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'mysql2/promise';
import { chatService } from '../src/services/chatService';
import type { ChatProvider } from '../src/types/chat';

type RecordValue = Record<string, any>;
export function fixture(provider?: ChatProvider) {
  const conversations: RecordValue[] = [], messages: RecordValue[] = [], calls: string[] = [];
  let queue = Promise.resolve();
  let now = Date.parse('2026-11-04T12:00:00.000Z');
  let activeTransactions = 0;
  let loseCommit = false, failCommit = false, deferredDuplicate = false;
  let commitFailures = 0, reconciliationFailures = 0, queryFailures = 0;
  let rollbackFailures = 0;
  let onCommitFailure: (() => void) | undefined;
  const timestamp = () => new Date(now).toISOString();
  const publicConversation = (c: RecordValue) => ({ conversationId: c.conversationId, title: c.title,
    status: c.status, lastTurnNo: c.lastTurnNo, processing: c.activeRequestId !== null,
    createdAt: c.createdAt, updatedAt: c.updatedAt });
  const publicMessage = (m: RecordValue) => {
    const { requestHash, attemptCount, requestContext, ...dto } = m;
    return dto;
  };
  async function execute(sql: string, args: any[]) {
    calls.push(sql);
    if (sql.startsWith('INSERT INTO chat_conversations')) {
      const [conversationId, owner, creationKey] = args;
      if (conversations.some(c => c.owner === owner && c.key === creationKey)) {
        if (deferredDuplicate) { deferredDuplicate = false; failCommit = true; return [{ affectedRows: 1 }]; }
        throw { code: 'ER_DUP_ENTRY' };
      }
      conversations.push({ conversationId, owner, key: creationKey, title: 'New conversation', status: 'active',
        lastTurnNo: 0, activeRequestId: null, activeAttemptId: null, expiresAt: null, createdAt: timestamp(), updatedAt: timestamp() });
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('DELETE FROM chat_conversations WHERE owner_user_id = ?')) {
      const removed = conversations.filter(c => c.owner === args[0]).map(c => c.conversationId);
      for (let i = conversations.length - 1; i >= 0; i--) if (conversations[i].owner === args[0]) conversations.splice(i, 1);
      for (let i = messages.length - 1; i >= 0; i--) if (removed.includes(messages[i].conversationId)) messages.splice(i, 1);
      return [{ affectedRows: removed.length }];
    }
    if (sql.startsWith('DELETE FROM chat_conversations')) {
      assert.match(sql, /conversation_id = \? AND owner_user_id = \?/);
      const index = conversations.findIndex(c => c.conversationId === args[0] && c.owner === args[1]);
      if (index >= 0) {
        conversations.splice(index, 1);
        for (let i = messages.length - 1; i >= 0; i--) if (messages[i].conversationId === args[0]) messages.splice(i, 1);
      }
      return [{ affectedRows: index >= 0 ? 1 : 0 }];
    }
    if (sql.startsWith('INSERT INTO chat_messages')) {
      assert.match(sql, /c.conversation_id = \? AND c.owner_user_id = \?/);
      const [messageId, turnNo, role, requestId, requestHash, status, content, requestContext, attemptCount, id, owner] = args;
      if (!conversations.some(c => c.conversationId === id && c.owner === owner)) return [{ affectedRows: 0 }];
      if (messages.some(m => m.conversationId === id && m.role === role && (m.turnNo === turnNo || m.requestId === requestId))) throw { code: 'ER_DUP_ENTRY' };
      messages.push({ messageId, conversationId: id, turnNo, role, requestId, requestHash, status, content,
        requestContext, attemptCount, recommendations: null, errorCode: null, createdAt: timestamp(), completedAt: role === 'user' ? timestamp() : null });
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('UPDATE chat_messages')) {
      assert.match(sql, /c.owner_user_id = \? AND m.conversation_id = \? AND m.request_id = \?/);
      const retry = sql.includes('attempt_count + 1');
      const [owner, id, requestId] = retry ? args : args.slice(4);
      if (!conversations.some(c => c.conversationId === id && c.owner === owner)) return [{ affectedRows: 0 }];
      const row = messages.find(m => m.conversationId === id && m.requestId === requestId && m.role === 'assistant');
      if (!row) return [{ affectedRows: 0 }];
      if (retry) { row.status = 'pending'; row.errorCode = null; row.completedAt = null; row.attemptCount++; }
      else { [row.status, row.content, row.recommendations, row.errorCode] = args; row.completedAt = timestamp(); }
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('UPDATE chat_conversations')) {
      assert.match(sql, /conversation_id = \? AND owner_user_id = \?/);
      const id = args[args.length - 2], owner = args[args.length - 1];
      const row = conversations.find(c => c.conversationId === id && c.owner === owner);
      if (!row) return [{ affectedRows: 0 }];
      if (sql.includes('SET title =')) { if (row.title === args[1]) row.title = args[0]; else return [{ affectedRows: 0 }]; }
      else if (sql.includes('last_turn_no =')) row.lastTurnNo = args[0];
      else if (sql.includes('active_request_id = NULL')) { row.activeRequestId = null; row.activeAttemptId = null; row.expiresAt = null; row.updatedAt = timestamp(); }
      else { row.activeRequestId = args[0]; row.activeAttemptId = args[1]; row.expiresAt = now + args[2] * 1000; row.updatedAt = timestamp(); }
      return [{ affectedRows: 1 }];
    }
    throw new Error('Unrecognized fixture execute: ' + sql);
  }
  async function query(sql: string, args: any[]) {
    calls.push(sql);
    if (queryFailures > 0) { queryFailures--; throw new Error('private SQL reconciliation details'); }
    if (sql.includes('FROM chat_messages')) {
      assert.match(sql, /c.owner_user_id = \? AND m.conversation_id = \?/);
      const [owner, id] = args;
      if (!conversations.some(c => c.owner === owner && c.conversationId === id)) return [[]];
      let rows = messages.filter(m => m.conversationId === id);
      if (sql.includes('m.request_id =')) {
        if (activeTransactions > 0) assert.ok(sql.endsWith(' FOR UPDATE'), 'transactional request lookup must be a current locking read');
        return [rows.filter(m => m.requestId === args[2]).sort((a, b) => a.role === 'user' ? -1 : 1).map(m => ({ ...m }))];
      }
      if (sql.includes('SELECT DISTINCT')) {
        if (sql.includes('m.turn_no <')) rows = rows.filter(m => m.turnNo < args[2]);
        return [[...new Set(rows.map(m => m.turnNo))].sort((a, b) => b - a).slice(0, args[args.length - 1]).map(turnNo => ({ turnNo }))];
      }
      return [rows.filter(m => m.turnNo >= args[2] && m.turnNo <= args[3]).sort((a, b) => a.turnNo - b.turnNo || (a.role === 'user' ? -1 : 1)).map(publicMessage)];
    }
    assert.match(sql, /owner_user_id = \?/);
    let rows = conversations;
    if (sql.includes('WHERE conversation_id =')) rows = rows.filter(c => c.conversationId === args[0] && c.owner === args[1]);
    else if (sql.includes('creation_key =')) rows = rows.filter(c => c.owner === args[0] && c.key === args[1]);
    else {
      rows = rows.filter(c => c.owner === args[0]);
      if (sql.includes('updated_at <')) {
        const time = args[1].replace(' ', 'T') + 'Z';
        rows = rows.filter(c => c.updatedAt < time || (c.updatedAt === time && c.conversationId < args[3]));
      }
      rows = [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.conversationId.localeCompare(a.conversationId)).slice(0, args[args.length - 1]);
    }
    if (sql.includes('AS activeRequestId')) return [rows.map(c => ({ lastTurnNo: c.lastTurnNo, status: c.status,
      activeRequestId: c.activeRequestId, activeAttemptId: c.activeAttemptId, leasePresent: c.expiresAt !== null, expired: c.expiresAt !== null && c.expiresAt <= now }))];
    return [rows.map(publicConversation)];
  }
  const pool = { query, execute, async getConnection() {
    let unlock!: () => void;
    const previous = queue;
    queue = new Promise<void>(done => { unlock = done; });
    await previous;
    let snapshot: { conversations: RecordValue[]; messages: RecordValue[] } | null = null;
    let committed = false;
    return { query, execute,
      async beginTransaction() { calls.push('begin'); activeTransactions++; snapshot = structuredClone({ conversations, messages }); },
      async commit() {
        calls.push('commit');
        if (failCommit || commitFailures > 0) {
          failCommit = false;
          if (commitFailures > 0) commitFailures--;
          if (reconciliationFailures > 0) { reconciliationFailures--; queryFailures++; }
          if (onCommitFailure) { const callback = onCommitFailure; onCommitFailure = undefined; callback(); }
          throw { code: 'ER_LOCK_DEADLOCK' };
        }
        committed = true;
        if (loseCommit) { loseCommit = false; throw { code: 'PROTOCOL_CONNECTION_LOST' }; }
      },
      async rollback() {
        calls.push('rollback');
        if (!committed && snapshot) { conversations.splice(0, conversations.length, ...snapshot.conversations); messages.splice(0, messages.length, ...snapshot.messages); }
        if (rollbackFailures > 0) { rollbackFailures--; throw new Error('private rollback details'); }
      },
      release() { calls.push('release'); activeTransactions--; unlock(); },
    };
  } };
  const users = { async find(uid: string) {
    if (uid === 'deleted' || uid === 'new') return null;
    return { user_id: uid === 'alice' ? 1 : 2, is_active: uid !== 'inactive' } as any;
  } };
  const service = chatService(pool as unknown as Pool, users, provider);
  function seedTurn(id: string, turnNo: number) {
    for (const role of ['user', 'assistant'] as const) messages.push({ messageId: randomUUID(), conversationId: id,
      turnNo, role, requestId: randomUUID(), status: 'completed', content: role, recommendations: null,
      errorCode: null, createdAt: timestamp(), completedAt: timestamp() });
  }
  return { service, conversations, messages, calls, seedTurn, pool, users,
    advance: (milliseconds: number) => { now += milliseconds; },
    get activeTransactions() { return activeTransactions; },
    get now() { return now; },
    deferDuplicateUntilCommit: () => { deferredDuplicate = true; },
    failCommits: (count: number, failReconciliation = false) => { commitFailures = count; reconciliationFailures = failReconciliation ? count : 0; },
    failNextQuery: () => { queryFailures++; },
    failNextRollback: () => { rollbackFailures++; },
    onNextCommitFailure: (callback: () => void) => { onCommitFailure = callback; },
    loseNextCommit: () => { loseCommit = true; }, failNextCommit: () => { failCommit = true; } };
}
