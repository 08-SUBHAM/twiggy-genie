import crypto from "node:crypto";
import { cookies } from "next/headers";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { authTokens, users, type UserRow } from "@/db/schema";

export const SESSION_COOKIE_NAME = "twiggy_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const expectedBuf = Buffer.from(expectedHex, "hex");
  const actualBuf = crypto.scryptSync(password, salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function hashToken(plaintextToken: string): string {
  return crypto.createHash("sha256").update(plaintextToken).digest("hex");
}

export function generatePlaintextToken(kind: "session" | "mcp_bearer"): string {
  const prefix = kind === "session" ? "tws_" : "twg_";
  return `${prefix}${crypto.randomBytes(32).toString("hex")}`;
}

export async function issueAuthToken(
  userId: string,
  kind: "session" | "mcp_bearer",
  options?: { label?: string; ttlMs?: number }
): Promise<{ token: string; expiresAt: Date | null }> {
  const token = generatePlaintextToken(kind);
  const tokenHash = hashToken(token);
  const expiresAt = options?.ttlMs
    ? new Date(Date.now() + options.ttlMs)
    : kind === "session"
      ? new Date(Date.now() + SESSION_TTL_MS)
      : null;

  await db.insert(authTokens).values({
    userId,
    tokenHash,
    kind,
    label: options?.label ?? (kind === "session" ? "web-session" : "mcp"),
    expiresAt,
  });

  return { token, expiresAt };
}

export async function revokeToken(plaintextToken: string): Promise<void> {
  const tokenHash = hashToken(plaintextToken);
  await db.delete(authTokens).where(eq(authTokens.tokenHash, tokenHash));
}

export async function resolveUserByToken(
  plaintextToken: string,
  allowedKinds?: Array<"session" | "mcp_bearer">
): Promise<{ user: UserRow; kind: "session" | "mcp_bearer" } | null> {
  if (!plaintextToken) return null;
  const tokenHash = hashToken(plaintextToken);
  const now = new Date();

  const rows = await db
    .select({
      user: users,
      tokenId: authTokens.id,
      kind: authTokens.kind,
    })
    .from(authTokens)
    .innerJoin(users, eq(authTokens.userId, users.id))
    .where(
      and(
        eq(authTokens.tokenHash, tokenHash),
        or(isNull(authTokens.expiresAt), gt(authTokens.expiresAt, now))
      )
    )
    .limit(1);

  const match = rows[0];
  if (!match) return null;
  if (allowedKinds && !allowedKinds.includes(match.kind)) {
    return null;
  }

  // Update lastUsedAt asynchronously without blocking auth resolution
  db.update(authTokens)
    .set({ lastUsedAt: now })
    .where(eq(authTokens.id, match.tokenId))
    .catch(() => {});

  return { user: match.user, kind: match.kind };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export async function authenticateRequest(req: Request): Promise<UserRow | null> {
  const bearer = extractBearerToken(req);
  if (bearer) {
    const resolved = await resolveUserByToken(bearer);
    if (resolved) return resolved.user;
  }

  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (sessionToken) {
    const resolved = await resolveUserByToken(sessionToken, ["session"]);
    if (resolved) return resolved.user;
  }

  return null;
}

export function sessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  };
}

export function sanitizeUserProfile(user: UserRow) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    diet: user.diet,
    allergens: user.allergens,
    city: user.city,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
    defaultBudget: user.defaultBudget,
    createdAt: user.createdAt,
  };
}
