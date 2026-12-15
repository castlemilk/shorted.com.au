// Lightweight LRU + TTL + stale-while-revalidate + in-flight request deduplication cache
// for dashboard series and telemetry queries. Zero React, zero DOM, zero runtime dependencies.
/**
 * Create a bounded LRU/TTL cache with in-flight promise coalescing and optional
 * stale-while-revalidate. Rejections are never cached so transient failures retry cleanly.
 */
export function createSeriesCache(options = {}) {
    const ttlMs = Math.max(0, options.ttlMs ?? 60_000);
    const staleTtlMs = Math.max(0, options.staleTtlMs ?? 0);
    const maxEntries = Math.max(1, Math.floor(options.maxEntries ?? 256));
    const now = options.now ?? (() => Date.now());
    const shouldCache = options.shouldCache ?? ((value) => value !== undefined);
    const entries = new Map();
    const inFlight = new Map();
    let hits = 0;
    let misses = 0;
    let coalesced = 0;
    let staleHits = 0;
    let evictions = 0;
    function touch(key, entry) {
        entries.delete(key);
        entries.set(key, entry);
    }
    function write(key, value) {
        if (!shouldCache(value))
            return;
        const t = now();
        entries.delete(key);
        entries.set(key, {
            value,
            freshUntil: t + ttlMs,
            staleUntil: t + ttlMs + staleTtlMs,
        });
        while (entries.size > maxEntries) {
            const oldest = entries.keys().next().value;
            if (oldest === undefined)
                break;
            entries.delete(oldest);
            evictions++;
        }
    }
    function startFetch(key, fetcher) {
        const existing = inFlight.get(key);
        if (existing) {
            coalesced++;
            return existing;
        }
        let raw;
        try {
            raw = Promise.resolve(fetcher());
        }
        catch (error) {
            return Promise.reject(error);
        }
        const promise = raw
            .then((value) => {
            write(key, value);
            return value;
        })
            .finally(() => {
            inFlight.delete(key);
        });
        inFlight.set(key, promise);
        return promise;
    }
    return {
        async getOrFetch(key, fetcher) {
            const t = now();
            const entry = entries.get(key);
            if (entry) {
                if (t <= entry.freshUntil) {
                    hits++;
                    touch(key, entry);
                    return entry.value;
                }
                if (t <= entry.staleUntil) {
                    staleHits++;
                    touch(key, entry);
                    if (!inFlight.has(key)) {
                        startFetch(key, fetcher).catch(() => undefined);
                    }
                    return entry.value;
                }
                entries.delete(key);
            }
            const existing = inFlight.get(key);
            if (existing) {
                coalesced++;
                return existing;
            }
            misses++;
            return startFetch(key, fetcher);
        },
        peek(key) {
            const entry = entries.get(key);
            if (!entry)
                return undefined;
            if (now() > entry.staleUntil) {
                entries.delete(key);
                return undefined;
            }
            touch(key, entry);
            return entry.value;
        },
        set(key, value) {
            write(key, value);
        },
        delete(key) {
            return entries.delete(key);
        },
        clear() {
            entries.clear();
            inFlight.clear();
        },
        getStats() {
            const lookups = hits + staleHits + coalesced + misses;
            return {
                hits,
                misses,
                coalesced,
                staleHits,
                evictions,
                size: entries.size,
                hitRate: lookups > 0 ? (hits + staleHits + coalesced) / lookups : 0,
            };
        },
    };
}
