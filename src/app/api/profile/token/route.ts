import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { authTokens } from "@/db/schema";
import { authenticateRequest, issueAuthToken } from "@/lib/auth";

export async function POST(req: Request) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Revoke previous personal MCP tokens and mint a fresh one
  await db
    .delete(authTokens)
    .where(
      and(
        eq(authTokens.userId, user.id),
        eq(authTokens.kind, "mcp_bearer"),
        eq(authTokens.label, "personal")
      )
    );

  const issued = await issueAuthToken(user.id, "mcp_bearer", {
    label: "personal",
  });

  return NextResponse.json({
    token: issued.token,
  });
}
