import type { Pool, PoolConnection } from 'mysql2/promise';
export async function transaction<T>(pool: Pool, work: (connection: PoolConnection) => Promise<T>): Promise<T> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    // A broken connection can make rollback fail too. Preserve the original failure
    // so callers can reconcile the commit outcome rather than seeing a cleanup error.
    try { await connection.rollback(); } catch { /* Original error remains authoritative. */ }
    throw error;
  } finally {
    connection.release();
  }
}
