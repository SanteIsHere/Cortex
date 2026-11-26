import type {Pool,RowDataPacket} from 'mysql2/promise';
import {transaction} from './transaction';
import {DatabaseError} from './errors';
import type {ChatIdentity} from '../types/chat';
import type {VectorDatabaseValue} from './vectorDatabase';
/** Explicit read-only and owned-transaction Vector capabilities; no production bootstrap. */
import type {createVectorDatabase,VectorDatabaseLimits,VectorStatements} from './vectorDatabase';
import {vectorOptionalSignal} from '../services/vectorExecution';
export type SavedChatReader=Pick<VectorStatements,'read'>;
/** An owned transaction exposes statements, never raw connection or lifecycle methods. */
export interface SavedChatTransaction extends SavedChatReader { write: VectorStatements['write'] }
export interface SavedChatOwnedTransactions {
  /** Present only on a scoped operation, to bound pre-transaction account reads and retry fences. */
  readonly read?: SavedChatReader['read'];
  /** Standalone autocommit capability for existing deletion behavior; no implicit transaction. */
  readonly write?: SavedChatTransaction['write'];
  readonly checkActive?: () => void;
  /** Starts one absolute budget shared by nested transactions/reconciliation/retries. */
  operation?<T>(work: (storage: SavedChatOwnedTransactions) => Promise<T>): Promise<T>;
  transaction<T>(work: (connection: SavedChatTransaction) => Promise<T>): Promise<T>;
}
export interface SavedChatReadStorage {
  usingRead<T>(limits:VectorDatabaseLimits,work:(reader:SavedChatReader)=>Promise<T>):Promise<T>;
}
export function createSavedChatReadStorage(database:ReturnType<typeof createVectorDatabase>):SavedChatReadStorage {
 return {usingRead<T>(limits:VectorDatabaseLimits,work:(reader:SavedChatReader)=>Promise<T>):Promise<T>{
  const scope=database.scope({...limits,signal:vectorOptionalSignal(limits.signal)});
  return scope.run(statements=>work(Object.freeze({read:statements.read})));
 }};
}

/** Standalone transactions get one scope; multi-transaction operations explicitly share one. */
export function createSavedChatOwnedTransactions(database: ReturnType<typeof createVectorDatabase>, limits: Readonly<VectorDatabaseLimits>): SavedChatOwnedTransactions {
  const policy = Object.freeze({...limits});
  async function operation<T>(work: (storage: SavedChatOwnedTransactions) => Promise<T>): Promise<T> {
    const scope = database.scope(policy);
    // Deliberately no operation() factory on the child: nested calls cannot reset its deadline.
    const storage: SavedChatOwnedTransactions = Object.freeze({read: scope.read, write: scope.write, checkActive: scope.checkActive, transaction: scope.transaction});
    try { return await work(storage); } finally { scope.dispose(); }
  }
  return {operation, transaction: work => operation(storage => storage.transaction(work))};
}
export function withSavedChatOperation<T>(storage: SavedChatOwnedTransactions, work: (storage: SavedChatOwnedTransactions) => Promise<T>): Promise<T> {
  return storage.operation ? storage.operation(work) : work(storage);
}
/** Same UID query and account policy as userService.find; no provisioning, and no raw-pool escape from a scoped operation. */
export async function savedChatOwner(storage: SavedChatOwnedTransactions, identity: ChatIdentity, fallback: (identity: ChatIdentity) => Promise<number>): Promise<number> {
  storage.checkActive?.();
  if (!storage.read) return fallback(identity);
  if (!identity?.uid) throw new DatabaseError(401, 'UNAUTHORIZED', 'Authentication required.');
  const [rows] = await storage.read<[RowDataPacket[], unknown]>(
    'SELECT user_id, email, firebase_id, first_name, last_name, role, is_active FROM users WHERE firebase_id = ? AND BINARY firebase_id = BINARY ?', [identity.uid, identity.uid]);
  if (!rows[0]) throw new DatabaseError(403, 'CHAT_ACCOUNT_REQUIRED', 'An existing active account is required for persistent chat.');
  if (!rows[0].is_active) throw new DatabaseError(403, 'ACCOUNT_INACTIVE', 'Account is inactive.');
  return rows[0].user_id;
}
/** Preserve the existing transaction implementation for callers not opting into Vector ownership. */
export function legacySavedChatTransactions(pool: Pool): SavedChatOwnedTransactions {
  return {
    transaction: work => transaction(pool, connection => work({
      read: async <T>(sql: string, values: readonly VectorDatabaseValue[] = []) => await connection.query(sql, [...values]) as T,
      write: async <T>(sql: string, values: readonly VectorDatabaseValue[] = []) => await connection.execute(sql, [...values]) as T,
    })),
  };
}
/** Shared validation helpers can read from either explicit Vector capabilities or their unchanged legacy caller. */
export async function savedChatRows<T extends RowDataPacket = RowDataPacket>(db: SavedChatReader | Pick<Pool, 'query'>, sql: string, values: VectorDatabaseValue[]): Promise<[T[], unknown]> {
  return 'read' in db ? db.read<[T[], unknown]>(sql, values) : db.query<T[]>(sql, values);
}
