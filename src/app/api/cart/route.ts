import { NextResponse } from "next/server";
import { defaultRepository } from "@/core/repository";
import { clearCart, viewCart } from "@/core/service";
import { coreErrorResponse, requireUser } from "@/lib/http";

export async function GET(req: Request) {
  const userOrRes = await requireUser(req);
  if (userOrRes instanceof NextResponse) return userOrRes;

  try {
    const cart = await viewCart(defaultRepository, userOrRes);
    return NextResponse.json({ cart });
  } catch (error) {
    return coreErrorResponse(error);
  }
}

export async function DELETE(req: Request) {
  const userOrRes = await requireUser(req);
  if (userOrRes instanceof NextResponse) return userOrRes;

  try {
    const cart = await clearCart(defaultRepository, userOrRes);
    return NextResponse.json({ cart });
  } catch (error) {
    return coreErrorResponse(error);
  }
}
