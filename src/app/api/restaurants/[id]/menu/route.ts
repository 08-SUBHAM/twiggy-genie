import { NextResponse } from "next/server";
import { defaultRepository } from "@/core/repository";
import { getRestaurantMenu } from "@/core/service";
import { coreErrorResponse, requireUser } from "@/lib/http";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const userOrRes = await requireUser(req);
  if (userOrRes instanceof NextResponse) return userOrRes;

  const { id } = await context.params;
  const url = new URL(req.url);
  const includeIneligible = url.searchParams.get("includeIneligible") === "true";

  try {
    const menu = await getRestaurantMenu(defaultRepository, userOrRes, id, {
      includeIneligible,
    });
    return NextResponse.json(menu);
  } catch (error) {
    return coreErrorResponse(error);
  }
}
