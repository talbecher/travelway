/**
 * Fixed-window rate limiter in the memory of one server instance (a Worker isolate). It slows a
 * single caller hammering one instance; it is NOT a global limit, since every instance counts on its
 * own. Durable caps (e.g. total client registrations) are checked in the database instead.
 */
export type RateLimiter = { hit: (key: string, now?: number) => { ok: boolean; retryAfterSec: number } };

export function createRateLimiter(limit: number, windowMs: number, maxKeys = 10_000): RateLimiter {
  const hits = new Map<string, { count: number; reset: number }>();
  return {
    hit(key, now = Date.now()) {
      let e = hits.get(key);
      if (!e || e.reset <= now) {
        if (hits.size >= maxKeys) {
          for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
          if (hits.size >= maxKeys) hits.delete(hits.keys().next().value as string);
        }
        e = { count: 0, reset: now + windowMs };
        hits.set(key, e);
      }
      e.count++;
      return { ok: e.count <= limit, retryAfterSec: Math.max(1, Math.ceil((e.reset - now) / 1000)) };
    },
  };
}

/** The caller's IP as Cloudflare reports it; a shared bucket when it is missing. */
export function clientIp(request: Request): string {
  const cf = request.headers.get("cf-connecting-ip");
  if (cf) return cf.trim().slice(0, 64);
  const xff = request.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim().slice(0, 64);
  return "unknown";
}
