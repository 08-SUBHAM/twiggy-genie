import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { users } from "@/db/schema";
import { hashPassword, issueAuthToken } from "@/lib/auth";
import { getCityCenter, SUPPORTED_CITIES } from "@/lib/cities";
import { getEvalRateLimitPerMin } from "@/lib/env";
import { checkRateLimit, getClientIp } from "@/lib/rateLimit";
import { EvalTokenSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const ip = getClientIp(req);
  const limit = getEvalRateLimitPerMin();
  const rate = await checkRateLimit(`eval_token:${ip}`, limit, 60_000);

  if (!rate.allowed) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((rate.resetAt.getTime() - Date.now()) / 1000)
    );
    return NextResponse.json(
      { error: "Rate limit exceeded. Try again shortly." },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfterSec),
          "X-RateLimit-Remaining": "0",
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = EvalTokenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const center = getCityCenter(data.city);
  if (!center) {
    return NextResponse.json(
      {
        error: `Unsupported city "${data.city}". Supported cities: ${SUPPORTED_CITIES.join(", ")}.`,
      },
      { status: 400 }
    );
  }

  const normalizedAllergens = Array.from(
    new Set(data.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean))
  );

  const syntheticEmail = `eval-${crypto.randomUUID()}@eval.twiggy.local`;
  const [created] = await db
    .insert(users)
    .values({
      email: syntheticEmail,
      name: `Eval User (${center.city})`,
      passwordHash: hashPassword(crypto.randomBytes(24).toString("hex")),
      diet: data.diet,
      allergens: normalizedAllergens,
      city: center.city,
      address: center.defaultAddress,
      lat: center.lat,
      lng: center.lng,
      defaultBudget: data.budget,
      isEval: true,
    })
    .returning();

  const issued = await issueAuthToken(created.id, "mcp_bearer", {
    label: "eval",
    ttlMs: 1000 * 60 * 60 * 24, // 24h TTL for eval sessions
  });

  return NextResponse.json(
    { token: issued.token },
    {
      headers: {
        "X-RateLimit-Remaining": String(rate.remaining),
      },
    }
  );
}
