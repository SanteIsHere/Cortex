import {fenceVectorProvider,VectorProviderFailure,reportVectorProvider} from './vectorProvider';
import {hasVectorExecution} from './vectorExecution';
// Provider-neutral game metadata routing (IGDB and RAWG).
//
// - List lookups (search/browse) try the primary provider first and fall back to the other.
// - A provider that just failed is skipped for a cooldown period, so an outage costs one
//   timeout instead of one per request.
// - Detail lookups are routed strictly by the ID's source: IGDB and RAWG number their games
//   differently, so an ID is never sent to the other provider.
//
// This module is pure (no network, no environment) so it can be unit tested.

export type MetadataSource = 'igdb' | 'rawg';

export interface MetadataProvider<List, Details> {
  search(query: string, page: number, pageSize: number, options: unknown): Promise<List>;
  browse(genres: string | undefined, page: number, pageSize: number, options: unknown): Promise<List>;
  details(id: string): Promise<Details>;
}

export interface MetadataRouterOptions {
  primary?: MetadataSource;
  /** How long to skip a provider after it fails. */
  cooldownMs?: number;
  now?: () => number;
  warn?: (message: string, error: unknown) => void;
}

export function isMetadataSource(value: unknown): value is MetadataSource {
  return value === 'igdb' || value === 'rawg';
}

/** Accepts GAME_METADATA_PRIMARY-style values; anything else falls back to IGDB. */
export function parsePrimarySource(value: unknown): MetadataSource {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return isMetadataSource(normalized) ? normalized : 'igdb';
}

export function createMetadataRouter<List, Details>(
  providers: Record<MetadataSource, MetadataProvider<List, Details>>,
  options: MetadataRouterOptions = {}
) {
  const primary = options.primary ?? 'igdb';
  const secondary: MetadataSource = primary === 'igdb' ? 'rawg' : 'igdb';
  const cooldownMs = options.cooldownMs ?? 120_000;
  const now = options.now ?? Date.now;
  const warn = options.warn ?? ((message, error) => console.warn(message, error));
  const unavailableUntil: Record<MetadataSource, number> = { igdb: 0, rawg: 0 };

  const available = (source: MetadataSource) => now() >= unavailableUntil[source];
  const markFailed = (source: MetadataSource) => { unavailableUntil[source] = now() + cooldownMs; };
  const markHealthy = (source: MetadataSource) => { unavailableUntil[source] = 0; };

  /** Healthy providers first (primary before secondary), then any cooling-down ones as a last resort. */
  function order(): MetadataSource[] {
    const preferred = [primary, secondary];
    return [...preferred.filter(available), ...preferred.filter((source) => !available(source))];
  }

  async function withFallback<T>(label: string, call: (provider: MetadataProvider<List, Details>) => Promise<T>): Promise<T> {
    let firstError: unknown;
    for (const source of order()) {
      fenceVectorProvider('metadata');
      try {
        const result = await call(providers[source]);
        fenceVectorProvider('metadata');
        markHealthy(source);
        return result;
      } catch (error) {
        fenceVectorProvider('metadata');
        if(error instanceof VectorProviderFailure && error.outcome==='cancelled')throw error;
        markFailed(source);
        firstError ??= error;
        if(hasVectorExecution())reportVectorProvider('metadata',error instanceof VectorProviderFailure?error.outcome:'failed');
        else warn(`[Metadata] ${source.toUpperCase()} ${label} failed; trying the next provider.`, error);
      }
    }
    throw firstError;
  }

  async function details(id: string, source: MetadataSource): Promise<Details> {
    if (!isMetadataSource(source)) throw new Error(`Unknown metadata source: ${String(source)}`);
    fenceVectorProvider('metadata');
    try {
      const result = await providers[source].details(id);
      fenceVectorProvider('metadata');
      markHealthy(source);
      return result;
    } catch (error) {
      fenceVectorProvider('metadata');
      if(error instanceof VectorProviderFailure && error.outcome==='cancelled')throw error;
      markFailed(source);
      throw error;
    }
  }

  return {
    primary,
    search: (query: string, page: number, pageSize: number, opts: unknown) =>
      withFallback(`search "${query}"`, (provider) => provider.search(query, page, pageSize, opts)),
    browse: (genres: string | undefined, page: number, pageSize: number, opts: unknown) =>
      withFallback(`browse "${genres ?? ''}"`, (provider) => provider.browse(genres, page, pageSize, opts)),
    details,
    /** For diagnostics/tests. */
    isAvailable: available,
  };
}
