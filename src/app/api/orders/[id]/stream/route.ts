import { NextResponse } from "next/server";
import { defaultRepository } from "@/core/repository";
import { trackOrder } from "@/core/service";
import { coreErrorResponse, requireUser } from "@/lib/http";

export const maxDuration = 60;

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const userOrRes = await requireUser(req);
  if (userOrRes instanceof NextResponse) return userOrRes;

  const { id } = await context.params;

  // Validate ownership & existence upfront before opening SSE stream
  let initial;
  try {
    initial = await trackOrder(defaultRepository, userOrRes, id);
  } catch (error) {
    return coreErrorResponse(error);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      try {
        let lastStatus = initial.status;
        send("status", initial);

        if (lastStatus === "DELIVERED" || lastStatus === "CANCELLED") {
          controller.close();
          return;
        }

        const deadline = Date.now() + 45_000;
        while (Date.now() < deadline && !req.signal.aborted) {
          await new Promise((r) => setTimeout(r, 3000));
          if (req.signal.aborted) break;

          const current = await trackOrder(defaultRepository, userOrRes, id);
          if (current.status !== lastStatus) {
            lastStatus = current.status;
            send("status", current);
          } else {
            send("heartbeat", {
              status: current.status,
              elapsedSeconds: current.elapsedSeconds,
            });
          }

          if (lastStatus === "DELIVERED" || lastStatus === "CANCELLED") {
            break;
          }
        }

        // Tell client to reconnect seamlessly if order is still in flight
        if (lastStatus !== "DELIVERED" && lastStatus !== "CANCELLED") {
          send("reconnect", { retryMs: 1500 });
        }
      } catch {
        // Stream terminated cleanly
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
