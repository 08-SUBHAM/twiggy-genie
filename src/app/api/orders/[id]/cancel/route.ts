import { NextResponse } from "next/server";
import { z } from "zod";
import { defaultRepository } from "@/core/repository";
import { cancelOrder } from "@/core/service";
import { coreErrorResponse, requireUser } from "@/lib/http";

const CancelSchema = z
  .object({
    reason: z.string().trim().max(240).optional(),
  })
  .optional();

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const userOrRes = await requireUser(req);
  if (userOrRes instanceof NextResponse) return userOrRes;

  const { id } = await context.params;
  let reason: string | undefined;
  try {
    const text = await req.text();
    if (text.trim()) {
      const parsed = CancelSchema.safeParse(JSON.parse(text));
      if (!parsed.success) {
        return NextResponse.json(
          { error: "Validation failed", details: parsed.error.flatten() },
          { status: 400 }
        );
      }
      reason = parsed.data?.reason;
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const result = await cancelOrder(defaultRepository, userOrRes, id, reason);
    return NextResponse.json(result);
  } catch (error) {
    return coreErrorResponse(error);
  }
}
