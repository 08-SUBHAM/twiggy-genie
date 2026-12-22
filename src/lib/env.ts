export function getAppUrl(req?: Request): string {
  const explicit =
    process.env.APP_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (explicit) {
    return explicit.replace(/\/+$/, "");
  }

  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim().replace(/\/+$/, "")}`;
  }

  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL.trim().replace(/\/+$/, "")}`;
  }

  if (req) {
    const url = new URL(req.url);
    return `${url.protocol}//${url.host}`;
  }

  throw new Error(
    "Unable to determine app URL. Set APP_URL or NEXT_PUBLIC_APP_URL."
  );
}

export function getEvalRateLimitPerMin(): number {
  const raw = Number(process.env.EVAL_RATE_LIMIT_PER_MIN ?? "60");
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 60;
}
