import { NextResponse } from "next/server";
import type { UserRow } from "@/db/schema";
import { authenticateRequest } from "@/lib/auth";
import { CoreError, type UserDomain } from "@/core/types";

export function toUserDomain(user: UserRow): UserDomain {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    diet: user.diet,
    allergens: user.allergens ?? [],
    city: user.city,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
    defaultBudget: user.defaultBudget,
  };
}

export async function requireUser(req: Request): Promise<UserDomain | NextResponse> {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return toUserDomain(user);
}

export function coreErrorResponse(error: unknown): NextResponse {
  if (error instanceof CoreError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        ...(error.details ? { details: error.details } : {}),
      },
      { status: error.status }
    );
  }
  console.error("Unexpected API error:", error);
  return NextResponse.json(
    { error: "Internal server error" },
    { status: 500 }
  );
}
