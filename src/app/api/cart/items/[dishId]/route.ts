import { NextResponse } from "next/server";
import { z } from "zod";
import { defaultRepository } from "@/core/repository";
import { updateCartItem } from "@/core/service";
import { coreErrorResponse, requireUser } from "@/lib/http";

const UpdateQtySchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ dishId: string }> }
) {
  const userOrRes = await requireUser(req);
  if (userOrRes instanceof NextResponse) return userOrRes;

  const { dishId } = await context.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = UpdateQtySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const cart = await updateCartItem(
      defaultRepository,
      userOrRes,
      dishId,
      parsed.data.quantity
    );
    return NextResponse.json({ cart });
  } catch (error) {
    return coreErrorResponse(error);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ dishId: string }> }
) {
  const userOrRes = await requireUser(req);
  if (userOrRes instanceof NextResponse) return userOrRes;

  const { dishId } = await context.params;
  try {
    const cart = await updateCartItem(defaultRepository, userOrRes, dishId, 0);
    return NextResponse.json({ cart });
  } catch (error) {
    return coreErrorResponse(error);
  }
}
