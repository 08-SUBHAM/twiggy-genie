import { NextResponse } from "next/server";
import { defaultRepository } from "@/core/repository";
import { trackOrder } from "@/core/service";
import { coreErrorResponse, requireUser } from "@/lib/http";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const userOrRes = await requireUser(req);
  if (userOrRes instanceof NextResponse) return userOrRes;

  const { id } = await context.params;
  try {
    const order = await trackOrder(defaultRepository, userOrRes, id);
    return NextResponse.json({ order });
  } catch (error) {
    return coreErrorResponse(error);
  }
}
