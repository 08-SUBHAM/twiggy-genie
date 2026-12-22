import type { OrderRecord, OrderStatus } from "./types";

export const ORDER_STAGE_THRESHOLDS_SEC = {
  ACCEPTED: 15,
  PREPARING: 45,
  OUT_FOR_DELIVERY: 90,
  DELIVERED: 150,
} as const;

export const CANCELLABLE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
]);

/**
 * Computes order status deterministically from placedAt and cancelledAt timestamps.
 * Survives Vercel serverless invocations with zero background timers or in-memory state.
 */
export function computeOrderStatus(
  order: Pick<OrderRecord, "status" | "placedAt" | "cancelledAt">,
  now: Date
): OrderStatus {
  if (order.status === "CANCELLED" || order.cancelledAt !== null) {
    return "CANCELLED";
  }

  const elapsedSec = Math.max(
    0,
    (now.getTime() - order.placedAt.getTime()) / 1000
  );

  if (elapsedSec >= ORDER_STAGE_THRESHOLDS_SEC.DELIVERED) return "DELIVERED";
  if (elapsedSec >= ORDER_STAGE_THRESHOLDS_SEC.OUT_FOR_DELIVERY) {
    return "OUT_FOR_DELIVERY";
  }
  if (elapsedSec >= ORDER_STAGE_THRESHOLDS_SEC.PREPARING) return "PREPARING";
  if (elapsedSec >= ORDER_STAGE_THRESHOLDS_SEC.ACCEPTED) return "ACCEPTED";
  return "PLACED";
}

export function canCancelOrderStatus(status: OrderStatus): boolean {
  return CANCELLABLE_STATUSES.has(status);
}

export interface TimelineEntry {
  status: Exclude<OrderStatus, "CANCELLED">;
  reached: boolean;
  reachedAt: string | null;
}

export function buildOrderTimeline(
  order: Pick<OrderRecord, "status" | "placedAt" | "cancelledAt">,
  now: Date
): TimelineEntry[] {
  const effectiveNow =
    order.cancelledAt && order.cancelledAt < now ? order.cancelledAt : now;
  const elapsedSec = Math.max(
    0,
    (effectiveNow.getTime() - order.placedAt.getTime()) / 1000
  );
  const stages: Array<{
    status: Exclude<OrderStatus, "CANCELLED">;
    offsetSec: number;
  }> = [
    { status: "PLACED", offsetSec: 0 },
    { status: "ACCEPTED", offsetSec: ORDER_STAGE_THRESHOLDS_SEC.ACCEPTED },
    { status: "PREPARING", offsetSec: ORDER_STAGE_THRESHOLDS_SEC.PREPARING },
    {
      status: "OUT_FOR_DELIVERY",
      offsetSec: ORDER_STAGE_THRESHOLDS_SEC.OUT_FOR_DELIVERY,
    },
    { status: "DELIVERED", offsetSec: ORDER_STAGE_THRESHOLDS_SEC.DELIVERED },
  ];

  const cancelled = order.status === "CANCELLED" || order.cancelledAt !== null;

  return stages.map((stage) => {
    const reached = cancelled
      ? stage.offsetSec === 0 ||
        (order.cancelledAt !== null &&
          (order.cancelledAt.getTime() - order.placedAt.getTime()) / 1000 >=
            stage.offsetSec)
      : elapsedSec >= stage.offsetSec;
    return {
      status: stage.status,
      reached,
      reachedAt: reached
        ? new Date(
            order.placedAt.getTime() + stage.offsetSec * 1000
          ).toISOString()
        : null,
    };
  });
}
