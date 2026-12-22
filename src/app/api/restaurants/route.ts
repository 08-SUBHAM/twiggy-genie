import { NextResponse } from "next/server";
import { z } from "zod";
import { defaultRepository } from "@/core/repository";
import { searchRestaurants } from "@/core/service";
import { coreErrorResponse, requireUser } from "@/lib/http";
import { DietSchema } from "@/lib/validation";

const SearchQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  city: z.string().trim().max(60).optional(),
  cuisine: z.string().trim().max(60).optional(),
  diet: DietSchema.optional(),
  allergens: z.array(z.string().trim().min(1).max(40)).optional(),
  maxPrice: z.coerce.number().int().min(1).max(50000).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  spiceMin: z.coerce.number().int().min(0).max(5).optional(),
  spiceMax: z.coerce.number().int().min(0).max(5).optional(),
  maxEta: z.coerce.number().int().min(1).max(240).optional(),
  includeClosed: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  limit: z.coerce.number().int().min(1).max(30).optional(),
});

export async function GET(req: Request) {
  const userOrRes = await requireUser(req);
  if (userOrRes instanceof NextResponse) return userOrRes;

  const url = new URL(req.url);
  const allergensParam = url.searchParams.get("allergens");
  const raw = {
    q: url.searchParams.get("q") ?? undefined,
    city: url.searchParams.get("city") ?? undefined,
    cuisine: url.searchParams.get("cuisine") ?? undefined,
    diet: url.searchParams.get("diet") ?? undefined,
    allergens: allergensParam
      ? allergensParam
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined,
    maxPrice: url.searchParams.get("maxPrice") ?? undefined,
    minRating: url.searchParams.get("minRating") ?? undefined,
    spiceMin: url.searchParams.get("spiceMin") ?? undefined,
    spiceMax: url.searchParams.get("spiceMax") ?? undefined,
    maxEta: url.searchParams.get("maxEta") ?? undefined,
    includeClosed: url.searchParams.get("includeClosed") ?? undefined,
    limit: url.searchParams.get("limit") ?? undefined,
  };

  const parsed = SearchQuerySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid query parameters", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const result = await searchRestaurants(defaultRepository, userOrRes, {
      query: parsed.data.q,
      city: parsed.data.city,
      cuisine: parsed.data.cuisine,
      diet: parsed.data.diet,
      allergens: parsed.data.allergens,
      maxPrice: parsed.data.maxPrice,
      minRating: parsed.data.minRating,
      spiceMin: parsed.data.spiceMin,
      spiceMax: parsed.data.spiceMax,
      maxEtaMinutes: parsed.data.maxEta,
      includeClosed: parsed.data.includeClosed,
      limit: parsed.data.limit,
    });
    return NextResponse.json(result);
  } catch (error) {
    return coreErrorResponse(error);
  }
}
