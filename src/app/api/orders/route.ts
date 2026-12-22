import { NextResponse } from "next/server";
import { z } from "zod";
import { defaultRepository } from "@/core/repository";
import { listOrders, placeOrder } from "@/core/service";
import { coreErrorResponse, requireUser } from "@/lib/http";

const PlaceOrderSchema = z.object({
  confirmationId: z.string().trim().min(1),
  confirmedTotal: z.number().int().positive().optional(),
});

export async function GET(req: Request) {
  const userOrRes = await requireUser(req);
  if (userOrRes instanceof NextResponse) return userOrRes;

  try {
    const orders = await listOrders(defaultRepository, userOrRes);
    return NextResponse.json({ orders });
  } catch (error) {
    return coreErrorResponse(error);
  }
}

export async function POST(req: Request) {
  const userOrRes = await requireUser(req);
  if (userOrRes instanceof NextResponse) return userOrRes;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = PlaceOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const result = await placeOrder(defaultRepository, userOrRes, parsed.data);
    return NextResponse.json(result, {
      status: result.idempotentReplay ? 200 : 201,
    });
  } catch (error) {
    return coreErrorResponse(error);
  }
}
