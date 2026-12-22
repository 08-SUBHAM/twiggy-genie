import { NextResponse } from "next/server";
import { defaultRepository } from "@/core/repository";
import { previewOrder } from "@/core/service";
import { coreErrorResponse, requireUser } from "@/lib/http";

export async function POST(req: Request) {
  const userOrRes = await requireUser(req);
  if (userOrRes instanceof NextResponse) return userOrRes;

  try {
    const preview = await previewOrder(defaultRepository, userOrRes);
    return NextResponse.json({ preview });
  } catch (error) {
    return coreErrorResponse(error);
  }
}
