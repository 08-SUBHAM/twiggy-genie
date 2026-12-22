import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  cartItems,
  carts,
  dishes,
  orderPreviews,
  orders,
  restaurants,
} from "@/db/schema";
import type {
  CartItemRecord,
  CartRecord,
  DishRecord,
  OrderPreviewRecord,
  OrderRecord,
  RestaurantRecord,
} from "./types";

export interface CartWithItems {
  cart: CartRecord;
  items: CartItemRecord[];
}

export interface CoreRepository {
  runInTransaction<T>(fn: (txRepo: CoreRepository) => Promise<T>): Promise<T>;

  listRestaurants(filter: { city?: string; includeClosed?: boolean }): Promise<RestaurantRecord[]>;
  getRestaurantById(id: string): Promise<RestaurantRecord | null>;
  listDishesByRestaurantIds(restaurantIds: string[]): Promise<DishRecord[]>;
  getDishById(id: string): Promise<DishRecord | null>;
  getDishesByIds(ids: string[]): Promise<DishRecord[]>;

  getOrCreateCart(userId: string): Promise<CartWithItems>;
  getCart(userId: string): Promise<CartWithItems | null>;
  saveCartMeta(
    cartId: string,
    patch: {
      restaurantId: string | null;
      extraDiet: CartRecord["extraDiet"];
      extraAllergens: string[];
      version: number;
      updatedAt: Date;
    }
  ): Promise<void>;
  upsertCartItem(cartId: string, dishId: string, quantity: number): Promise<void>;
  deleteCartItem(cartId: string, dishId: string): Promise<void>;
  clearCartItems(cartId: string): Promise<void>;

  createOrderPreview(preview: OrderPreviewRecord): Promise<OrderPreviewRecord>;
  getOrderPreview(confirmationId: string): Promise<OrderPreviewRecord | null>;
  consumeOrderPreview(confirmationId: string, consumedAt: Date): Promise<boolean>;

  createOrder(order: OrderRecord): Promise<OrderRecord>;
  getOrderById(orderId: string): Promise<OrderRecord | null>;
  getOrderByConfirmationId(confirmationId: string): Promise<OrderRecord | null>;
  getLatestOrderForUser(userId: string): Promise<OrderRecord | null>;
  listOrdersForUser(userId: string, limit?: number): Promise<OrderRecord[]>;
  markOrderCancelled(
    orderId: string,
    cancelledAt: Date,
    reason?: string | null
  ): Promise<OrderRecord>;
}

type DbClient = Pick<
  typeof db,
  "select" | "insert" | "update" | "delete" | "transaction"
>;

export class DrizzleRepository implements CoreRepository {
  constructor(private readonly client: DbClient = db) {}

  async runInTransaction<T>(
    fn: (txRepo: CoreRepository) => Promise<T>
  ): Promise<T> {
    return this.client.transaction(async (tx) => {
      const txRepo = new DrizzleRepository(tx as unknown as DbClient);
      return fn(txRepo);
    });
  }

  async listRestaurants(filter: {
    city?: string;
    includeClosed?: boolean;
  }): Promise<RestaurantRecord[]> {
    const conditions = [];
    if (filter.city) {
      conditions.push(eq(restaurants.city, filter.city));
    }
    if (!filter.includeClosed) {
      conditions.push(eq(restaurants.isOpen, true));
    }

    const rows =
      conditions.length > 0
        ? await this.client
            .select()
            .from(restaurants)
            .where(and(...conditions))
        : await this.client.select().from(restaurants);

    return rows;
  }

  async getRestaurantById(id: string): Promise<RestaurantRecord | null> {
    const rows = await this.client
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async listDishesByRestaurantIds(
    restaurantIds: string[]
  ): Promise<DishRecord[]> {
    if (restaurantIds.length === 0) return [];
    return this.client
      .select()
      .from(dishes)
      .where(inArray(dishes.restaurantId, restaurantIds));
  }

  async getDishById(id: string): Promise<DishRecord | null> {
    const rows = await this.client
      .select()
      .from(dishes)
      .where(eq(dishes.id, id))
      .limit(1);
    return rows[0] ?? null;
  }

  async getDishesByIds(ids: string[]): Promise<DishRecord[]> {
    if (ids.length === 0) return [];
    return this.client.select().from(dishes).where(inArray(dishes.id, ids));
  }

  async getCart(userId: string): Promise<CartWithItems | null> {
    const [cart] = await this.client
      .select()
      .from(carts)
      .where(eq(carts.userId, userId))
      .limit(1);
    if (!cart) return null;

    const items = await this.client
      .select({
        dishId: cartItems.dishId,
        quantity: cartItems.quantity,
      })
      .from(cartItems)
      .where(eq(cartItems.cartId, cart.id));

    return { cart, items };
  }

  async getOrCreateCart(userId: string): Promise<CartWithItems> {
    const existing = await this.getCart(userId);
    if (existing) return existing;

    await this.client
      .insert(carts)
      .values({ userId })
      .onConflictDoNothing({ target: carts.userId });

    const fetched = await this.getCart(userId);
    if (!fetched) {
      throw new Error("Failed to initialize user cart.");
    }
    return fetched;
  }

  async saveCartMeta(
    cartId: string,
    patch: {
      restaurantId: string | null;
      extraDiet: CartRecord["extraDiet"];
      extraAllergens: string[];
      version: number;
      updatedAt: Date;
    }
  ): Promise<void> {
    await this.client
      .update(carts)
      .set({
        restaurantId: patch.restaurantId,
        extraDiet: patch.extraDiet,
        extraAllergens: patch.extraAllergens,
        version: patch.version,
        updatedAt: patch.updatedAt,
      })
      .where(eq(carts.id, cartId));
  }

  async upsertCartItem(
    cartId: string,
    dishId: string,
    quantity: number
  ): Promise<void> {
    await this.client
      .insert(cartItems)
      .values({ cartId, dishId, quantity })
      .onConflictDoUpdate({
        target: [cartItems.cartId, cartItems.dishId],
        set: { quantity: sql`excluded.quantity` },
      });
  }

  async deleteCartItem(cartId: string, dishId: string): Promise<void> {
    await this.client
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, cartId), eq(cartItems.dishId, dishId)));
  }

  async clearCartItems(cartId: string): Promise<void> {
    await this.client.delete(cartItems).where(eq(cartItems.cartId, cartId));
  }

  async createOrderPreview(
    preview: OrderPreviewRecord
  ): Promise<OrderPreviewRecord> {
    const [row] = await this.client
      .insert(orderPreviews)
      .values(preview)
      .returning();
    return row;
  }

  async getOrderPreview(
    confirmationId: string
  ): Promise<OrderPreviewRecord | null> {
    const rows = await this.client
      .select()
      .from(orderPreviews)
      .where(eq(orderPreviews.confirmationId, confirmationId))
      .limit(1);
    return rows[0] ?? null;
  }

  async consumeOrderPreview(
    confirmationId: string,
    consumedAt: Date
  ): Promise<boolean> {
    const updated = await this.client
      .update(orderPreviews)
      .set({ consumedAt })
      .where(
        and(
          eq(orderPreviews.confirmationId, confirmationId),
          isNull(orderPreviews.consumedAt)
        )
      )
      .returning({ confirmationId: orderPreviews.confirmationId });
    return updated.length > 0;
  }

  async createOrder(order: OrderRecord): Promise<OrderRecord> {
    const [row] = await this.client.insert(orders).values(order).returning();
    return row;
  }

  async getOrderById(orderId: string): Promise<OrderRecord | null> {
    const rows = await this.client
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    return rows[0] ?? null;
  }

  async getOrderByConfirmationId(
    confirmationId: string
  ): Promise<OrderRecord | null> {
    const rows = await this.client
      .select()
      .from(orders)
      .where(eq(orders.confirmationId, confirmationId))
      .limit(1);
    return rows[0] ?? null;
  }

  async getLatestOrderForUser(userId: string): Promise<OrderRecord | null> {
    const rows = await this.client
      .select()
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.placedAt))
      .limit(1);
    return rows[0] ?? null;
  }

  async listOrdersForUser(userId: string, limit = 20): Promise<OrderRecord[]> {
    return this.client
      .select()
      .from(orders)
      .where(eq(orders.userId, userId))
      .orderBy(desc(orders.placedAt))
      .limit(limit);
  }

  async markOrderCancelled(
    orderId: string,
    cancelledAt: Date,
    reason?: string | null
  ): Promise<OrderRecord> {
    const [updated] = await this.client
      .update(orders)
      .set({
        status: "CANCELLED",
        cancelledAt,
        cancelReason: reason ?? null,
      })
      .where(eq(orders.id, orderId))
      .returning();
    return updated;
  }
}

export const defaultRepository = new DrizzleRepository();
