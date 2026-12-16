export interface SeriesCacheOptions<V> {
    /** Fresh lifetime in milliseconds. Defaults to 60_000 (1 minute). */
    ttlMs?: number;
    /**
     * Optional additional stale-while-revalidate window in milliseconds beyond ttlMs.
     * When > 0, reads inside (ttlMs, ttlMs + staleTtlMs] return the cached value
     * immediately and refresh in the background without blocking paint.
     */
    staleTtlMs?: number;
    /** Maximum number of entries retained in LRU order. Defaults to 256. */
    maxEntries?: number;
    /** Optional clock override for deterministic tests. */
    now?: () => number;
    /** Optional guard deciding whether a resolved value should be cached. */
    shouldCache?: (value: V) => boolean;
}
export interface SeriesCacheStats {
    hits: number;
    misses: number;
    coalesced: number;
    staleHits: number;
    evictions: number;
    size: number;
    hitRate: number;
}
export interface SeriesCache<V> {
    getOrFetch: (key: string, fetcher: () => Promise<V>) => Promise<V>;
    peek: (key: string) => V | undefined;
    set: (key: string, value: V) => void;
    delete: (key: string) => boolean;
    clear: () => void;
    getStats: () => SeriesCacheStats;
}
/**
 * Create a bounded LRU/TTL cache with in-flight promise coalescing and optional
 * stale-while-revalidate. Rejections are never cached so transient failures retry cleanly.
 */
export declare function createSeriesCache<V>(options?: SeriesCacheOptions<V>): SeriesCache<V>;
