import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";

export async function GET() {
  try {
    const start = Date.now();
    await db.execute(sql`SELECT 1`);
    const countRes = await db.execute<{ restaurants: string; dishes: string }>(sql`
      SELECT
        (SELECT COUNT(*)::text FROM restaurants) AS restaurants,
        (SELECT COUNT(*)::text FROM dishes) AS dishes
    `);
    const row = countRes.rows[0];
    return NextResponse.json({
      ok: true,
      db: "connected",
      latencyMs: Date.now() - start,
      counts: {
        restaurants: Number(row?.restaurants ?? 0),
        dishes: Number(row?.dishes ?? 0),
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        db: "error",
        error: error instanceof Error ? error.message : "Database unavailable",
      },
      { status: 503 }
    );
  }
}
