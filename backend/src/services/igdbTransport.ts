/** Injectable Twitch/IGDB transport. No environment reads, production clients or raw diagnostics. */
import {providerJson, fenceVectorProvider} from './vectorProvider';
import {hasVectorExecution} from './vectorExecution';
export function createIgdbTransport(options: {clientId?: string; clientSecret?: string; fetcher?: typeof fetch; now?: () => number}) {
const TWITCH_CLIENT_ID=options.clientId, TWITCH_CLIENT_SECRET=options.clientSecret;
const IGDB_BASE_URL='https://api.igdb.com/v4', IGDB_TIMEOUT_MS=6000;
const fetcher=options.fetcher??fetch, now=options.now??Date.now;
let cachedToken: string | null = null;
let tokenExpiresAt = 0;

/**
 * Obtains or refreshes the Twitch OAuth Bearer token using Client Credentials
 */
async function getTwitchAppToken(): Promise<string | null> {
  if (!TWITCH_CLIENT_ID || !TWITCH_CLIENT_SECRET) {
    return null;
  }

  // Reuse token if still valid (with 60-second safety buffer)
  if (cachedToken && now() < tokenExpiresAt - 60000) {
    return cachedToken;
  }

  try {
    const params = new URLSearchParams({
      client_id: TWITCH_CLIENT_ID,
      client_secret: TWITCH_CLIENT_SECRET,
      grant_type: 'client_credentials',
    });

    const data = await providerJson<{access_token: string; expires_in?: number}>('twitch', fetcher, `https://id.twitch.tv/oauth2/token?${params.toString()}`, {method:'POST'}, IGDB_TIMEOUT_MS, status=>new Error(`Twitch authentication failed (${status}).`));
    fenceVectorProvider('twitch');

    cachedToken = data.access_token;

    tokenExpiresAt = now() + (data.expires_in || 3600) * 1000;

    return cachedToken;
  } catch (err) {
    if (hasVectorExecution()) throw err;
    console.error('[IGDB Auth Exception] Request failed.');
    return null;
  }
}

/**
 * Executes an Apicalypse query against IGDB
 */
async function queryIgdb(endpoint: string, queryBody: string): Promise<any[]> {
  fenceVectorProvider('igdb');
  const token = await getTwitchAppToken();
  fenceVectorProvider('igdb');
  if (!token || !TWITCH_CLIENT_ID) {
    throw new Error('IGDB/Twitch credentials not configured or unreachable');
  }

  return providerJson<any[]>('igdb', fetcher, `${IGDB_BASE_URL}/${endpoint}`, {
    method: 'POST', headers: {'Client-ID': TWITCH_CLIENT_ID, Authorization: `Bearer ${token}`, Accept:'application/json'}, body: queryBody,
  }, IGDB_TIMEOUT_MS, status=>new Error(`IGDB request to /${endpoint} failed with HTTP ${status}`));
}


return {queryIgdb};
}
