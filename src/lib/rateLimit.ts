import { sql } from "drizzle-orm";
import { db } from "@/db";

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  resetAt: Date;
}

/**
 * Atomic Postgres-backed fixed-window rate limiter safe for serverless deployments.
 */
export async function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<RateLimitResult> {
  const result = await db.execute<{ count: number; window_start: string | Date }>(sql`
    INSERT INTO rate_limits (key, count, window_start)
    VALUES (${key}, 1, NOW())
    ON CONFLICT (key) DO UPDATE SET
      count = CASE
        WHEN rate_limits.window_start + (${windowMs} * interval '1 millisecond') <= NOW() THEN 1
        ELSE rate_limits.count + 1
      END,
      window_start = CASE
        WHEN rate_limits.window_start + (${windowMs} * interval '1 millisecond') <= NOW() THEN NOW()
        ELSE rate_limits.window_start
      END
    RETURNING count, window_start
  `);

  const row = result.rows[0];
  const count = Number(row?.count ?? 1);
  const windowStart = new Date(row?.window_start ?? Date.now());
  const resetAt = new Date(windowStart.getTime() + windowMs);
  const remaining = Math.max(0, limit - count);

  return {
    allowed: count <= limit,
    count,
    remaining,
    resetAt,
  };
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}
