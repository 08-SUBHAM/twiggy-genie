import { NextResponse } from "next/server";
import { z } from "zod";
import { defaultRepository } from "@/core/repository";
import { addToCart } from "@/core/service";
import { coreErrorResponse, requireUser } from "@/lib/http";
import { DietSchema } from "@/lib/validation";

const AddToCartSchema = z.object({
  dishId: z.string().trim().min(1),
  quantity: z.number().int().min(1).max(50).default(1),
  extraDiet: DietSchema.optional(),
  extraAllergens: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  replaceCartIfDifferentRestaurant: z.boolean().optional(),
});

export async function POST(req: Request) {
  const userOrRes = await requireUser(req);
  if (userOrRes instanceof NextResponse) return userOrRes;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = AddToCartSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const cart = await addToCart(defaultRepository, userOrRes, parsed.data);
    return NextResponse.json({ cart });
  } catch (error) {
    return coreErrorResponse(error);
  }
}
