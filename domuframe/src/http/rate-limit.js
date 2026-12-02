/**
 * Per-source token bucket rate limiter with bounded memory.
 * @module http/rate-limit
 */

/**
 * @param {{perMinute: number, burst: number, maxClients?: number, now?: () => number}} opts
 */
export function createRateLimiter(opts) {
  const now = opts.now ?? Date.now;
  const maxClients = opts.maxClients ?? 1024;
  const refillPerMs = opts.perMinute / 60000;
  /** @type {Map<string, {tokens: number, at: number}>} */
  const buckets = new Map();

  return {
    /**
     * @param {string} key client address
     * @returns {{ok: boolean, retryAfterSeconds: number}}
     */
    take(key) {
      const t = now();
      let bucket = buckets.get(key);
      if (!bucket) {
        if (buckets.size >= maxClients) {
          // Evict the oldest entry (Map preserves insertion order).
          const oldest = buckets.keys().next().value;
          if (oldest !== undefined) buckets.delete(oldest);
        }
        bucket = { tokens: opts.burst, at: t };
      } else {
        buckets.delete(key);
        bucket.tokens = Math.min(opts.burst, bucket.tokens + (t - bucket.at) * refillPerMs);
        bucket.at = t;
      }
      buckets.set(key, bucket);
      if (bucket.tokens >= 1) {
        bucket.tokens -= 1;
        return { ok: true, retryAfterSeconds: 0 };
      }
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((1 - bucket.tokens) / refillPerMs / 1000)) };
    },
  };
}
