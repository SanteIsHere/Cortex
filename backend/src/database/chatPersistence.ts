import { DatabaseError } from './errors';

export function chatPersistenceUncertain(): DatabaseError {
  return new DatabaseError(503, 'CHAT_PERSISTENCE_UNCERTAIN',
    'Chat persistence could not be confirmed; retrieve or retry using the same request ID or creation key.');
}

/** Preserve safe application errors; never expose driver/rollback/reconciliation details. */
export async function chatPersistence<T>(operation: () => Promise<T>): Promise<T> {
  try { return await operation(); }
  catch (error) {
    if (error instanceof DatabaseError) throw error;
    throw chatPersistenceUncertain();
  }
}
