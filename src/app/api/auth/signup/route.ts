import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  SESSION_COOKIE_NAME,
  hashPassword,
  issueAuthToken,
  sanitizeUserProfile,
  sessionCookieOptions,
} from "@/lib/auth";
import { getCityCenter, SUPPORTED_CITIES } from "@/lib/cities";
import { SignupSchema } from "@/lib/validation";

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = SignupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const cityCenter = getCityCenter(data.city);
  if (!cityCenter) {
    return NextResponse.json(
      {
        error: `Unsupported city "${data.city}". Supported cities: ${SUPPORTED_CITIES.join(", ")}.`,
      },
      { status: 400 }
    );
  }

  const emailLower = data.email.toLowerCase();
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, emailLower))
    .limit(1);

  if (existing.length > 0) {
    return NextResponse.json(
      { error: "An account with this email already exists." },
      { status: 409 }
    );
  }

  const normalizedAllergens = Array.from(
    new Set(data.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean))
  );

  const [created] = await db
    .insert(users)
    .values({
      email: emailLower,
      name: data.name,
      passwordHash: hashPassword(data.password),
      diet: data.diet,
      allergens: normalizedAllergens,
      city: cityCenter.city,
      address: data.address ?? cityCenter.defaultAddress,
      lat: cityCenter.lat,
      lng: cityCenter.lng,
      defaultBudget: data.defaultBudget,
      isEval: false,
    })
    .returning();

  const session = await issueAuthToken(created.id, "session", {
    label: "web-signup",
  });
  const mcpToken = await issueAuthToken(created.id, "mcp_bearer", {
    label: "personal-default",
  });

  const res = NextResponse.json(
    {
      user: sanitizeUserProfile(created),
      mcpToken: mcpToken.token,
    },
    { status: 201 }
  );

  if (session.expiresAt) {
    res.cookies.set(
      SESSION_COOKIE_NAME,
      session.token,
      sessionCookieOptions(session.expiresAt)
    );
  }

  return res;
}
