import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import type { PoolOptions } from 'mysql2/promise';

export function databaseOptions(env: NodeJS.ProcessEnv): PoolOptions {
  const required = (name: string): string => {
    const value = env[name];
    if (!value?.trim()) throw new Error(`Missing required database setting: ${name}`);
    return value;
  };
  const mode = required('DATABASE_MODE');
  if (!['local-test', 'cloud-sql-direct', 'cloud-sql-proxy'].includes(mode)) throw new Error('Invalid DATABASE_MODE.');
  const host = required('DATABASE_HOST');
  if (host.includes('/') || host.includes('://') || /\s/.test(host)) throw new Error('Invalid database host.');
  const rawPort = required('DATABASE_PORT');
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid database port.');
  const user = required('DATABASE_USER');
  if (user.toLowerCase() === 'root') throw new Error('Use a dedicated database user, not root.');
  const database = required('DATABASE_NAME');
  if (database.length > 64 || !/^[A-Za-z0-9_]+$/.test(database)) throw new Error('Invalid database name.');
  const password = env.DATABASE_PASSWORD_FILE
    ? readFileSync(env.DATABASE_PASSWORD_FILE, 'utf8').replace(/\r?\n$/, '')
    : required('DATABASE_PASSWORD');
  if (!password.trim()) throw new Error('Database password cannot be empty.');
  const loopback = ['127.0.0.1', 'localhost', '::1'].includes(host);
  let ssl: PoolOptions['ssl'];
  if (mode === 'local-test') {
    const disposable = env.DATABASE_DISPOSABLE_TEST === 'true';
    const expectedPort = disposable ? 3308 : 3307;
    const expectedName = disposable ? 'cortex_disposable' : 'gamefinder_test';
    if (env.NODE_ENV === 'production' || env.DATABASE_LOCAL_TEST !== 'true' || host !== '127.0.0.1' || port !== expectedPort ||
        database !== expectedName || user !== expectedName || env.DATABASE_SSL !== 'false') {
      throw new Error('Local tests require explicit opt-in and the exact approved local database target.');
    }
  } else if (mode === 'cloud-sql-proxy') {
    if (!loopback || env.DATABASE_PROXY_CONFIRMED !== 'true' || env.DATABASE_SSL !== 'false') {
      throw new Error('Proxy mode requires explicit confirmation, loopback host and DATABASE_SSL=false.');
    }
    // The external Cloud SQL Auth Proxy verifies/encrypts its upstream connection.
    // SQL authentication remains a dedicated DB user/password over local loopback.
  } else {
    if (loopback || env.DATABASE_SSL !== 'true') throw new Error('Direct Cloud SQL requires a remote host and verified TLS.');
    const identity = required('DATABASE_TLS_SERVER_NAME');
    if (isIP(identity) || !/^[A-Za-z0-9.-]+$/.test(identity)) throw new Error('TLS server identity must be a certificate DNS name.');
    if (host !== identity) throw new Error('Use the certificate DNS name as DATABASE_HOST for hostname verification.');
    const ca = readFileSync(required('DATABASE_SSL_CA_FILE'), 'utf8');
    const certFile = env.DATABASE_SSL_CERT_FILE, keyFile = env.DATABASE_SSL_KEY_FILE;
    if (Boolean(certFile) !== Boolean(keyFile)) throw new Error('Client certificate and key must be supplied together.');
    ssl = { ca, rejectUnauthorized: true, verifyIdentity: true,
      ...(certFile && keyFile ? { cert: readFileSync(certFile, 'utf8'), key: readFileSync(keyFile, 'utf8') } : {}) };
  }
  return { host, port, user, password, database, ssl, waitForConnections: true, connectionLimit: 10, queueLimit: 100, connectTimeout: 10000 };
}
