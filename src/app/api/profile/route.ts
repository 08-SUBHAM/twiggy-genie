import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { authenticateRequest, sanitizeUserProfile } from "@/lib/auth";
import { getCityCenter, SUPPORTED_CITIES } from "@/lib/cities";
import { ProfileUpdateSchema } from "@/lib/validation";

export async function GET(req: Request) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json({ profile: sanitizeUserProfile(user) });
}

export async function PATCH(req: Request) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = ProfileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const updates = parsed.data;
  let city = user.city;
  let lat = updates.lat ?? user.lat;
  let lng = updates.lng ?? user.lng;
  let address = updates.address ?? user.address;

  if (updates.city) {
    const center = getCityCenter(updates.city);
    if (!center) {
      return NextResponse.json(
        {
          error: `Unsupported city "${updates.city}". Supported cities: ${SUPPORTED_CITIES.join(", ")}.`,
        },
        { status: 400 }
      );
    }
    city = center.city;
    if (updates.lat === undefined && updates.lng === undefined) {
      lat = center.lat;
      lng = center.lng;
    }
    if (updates.address === undefined && city !== user.city) {
      address = center.defaultAddress;
    }
  }

  const normalizedAllergens =
    updates.allergens !== undefined
      ? Array.from(
          new Set(updates.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean))
        )
      : user.allergens;

  const [updated] = await db
    .update(users)
    .set({
      name: updates.name ?? user.name,
      diet: updates.diet ?? user.diet,
      allergens: normalizedAllergens,
      city,
      address,
      lat,
      lng,
      defaultBudget: updates.defaultBudget ?? user.defaultBudget,
      updatedAt: new Date(),
    })
    .where(eq(users.id, user.id))
    .returning();

  return NextResponse.json({ profile: sanitizeUserProfile(updated) });
}
