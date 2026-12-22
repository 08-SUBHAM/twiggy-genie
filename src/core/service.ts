import crypto from "node:crypto";
import { normalizeCity } from "@/lib/cities";
import {
  computeCartEtaMinutes,
  computeDishEtaMinutes,
  computeTravelMinutes,
  haversineKm,
} from "./eta";
import {
  checkDish,
  computeEffectiveConstraints,
  tightenDiet,
} from "./guard";
import {
  buildOrderTimeline,
  canCancelOrderStatus,
  computeOrderStatus,
  type TimelineEntry,
} from "./orderLifecycle";
import {
  HIGH_VALUE_CONFIRMATION_THRESHOLD,
  computeOrderPricing,
} from "./pricing";
import type { CoreRepository } from "./repository";
import { toSafeDish, toSafeRestaurant } from "./sanitize";
import {
  CoreError,
  type Clock,
  type DietType,
  type EffectiveConstraints,
  type OrderItemSnapshot,
  type OrderRecord,
  type OrderStatus,
  type SafeDish,
  type SafeRestaurant,
  type UserDomain,
} from "./types";

const PREVIEW_TTL_MS = 5 * 60 * 1000;
const defaultClock: Clock = () => new Date();

export interface SearchRestaurantsInput {
  query?: string;
  city?: string;
  cuisine?: string;
  diet?: DietType;
  allergens?: string[];
  maxPrice?: number;
  minRating?: number;
  spiceMin?: number;
  spiceMax?: number;
  maxEtaMinutes?: number;
  includeClosed?: boolean;
  limit?: number;
}

export interface SearchDishMatch extends SafeDish {
  etaMinutes: number;
}

export interface SearchRestaurantMatch extends SafeRestaurant {
  distanceKm: number;
  travelMinutes: number;
  estimatedEtaMinutes: number;
  matchingDishes: SearchDishMatch[];
}

export interface SearchResult {
  restaurants: SearchRestaurantMatch[];
  appliedConstraints: EffectiveConstraints;
  city: string;
}

export async function searchRestaurants(
  repo: CoreRepository,
  user: UserDomain,
  input: SearchRestaurantsInput = {}
): Promise<SearchResult> {
  const cartData = await repo.getCart(user.id);
  const baseConstraints = computeEffectiveConstraints(user, {
    diet: cartData?.cart.extraDiet ?? null,
    allergens: cartData?.cart.extraAllergens ?? [],
  });

  const appliedConstraints = computeEffectiveConstraints(baseConstraints, {
    diet: input.diet ?? null,
    allergens: input.allergens ?? [],
  });

  const targetCity = input.city
    ? normalizeCity(input.city) ?? input.city.trim()
    : user.city;

  const candidateRestaurants = await repo.listRestaurants({
    city: targetCity,
    includeClosed: input.includeClosed ?? false,
  });

  const cuisineFilter = input.cuisine?.trim().toLowerCase();
  const queryFilter = input.query?.trim().toLowerCase();

  const preFilteredRestaurants = candidateRestaurants.filter((r) => {
    if (cuisineFilter && !r.cuisine.toLowerCase().includes(cuisineFilter)) {
      return false;
    }
    if (input.minRating !== undefined && r.rating < input.minRating) {
      return false;
    }
    return true;
  });

  const restaurantDishes = await repo.listDishesByRestaurantIds(
    preFilteredRestaurants.map((r) => r.id)
  );
  const dishesByRest = new Map<string, typeof restaurantDishes>();
  for (const d of restaurantDishes) {
    const arr = dishesByRest.get(d.restaurantId) ?? [];
    arr.push(d);
    dishesByRest.set(d.restaurantId, arr);
  }

  const results: SearchRestaurantMatch[] = [];

  for (const r of preFilteredRestaurants) {
    const distanceKm = haversineKm(user.lat, user.lng, r.lat, r.lng);
    const travelMinutes = computeTravelMinutes(distanceKm);
    const restTextMatches = queryFilter
      ? r.name.toLowerCase().includes(queryFilter) ||
        r.cuisine.toLowerCase().includes(queryFilter)
      : true;

    const rawDishes = dishesByRest.get(r.id) ?? [];
    const matchedDishes: SearchDishMatch[] = [];

    for (const d of rawDishes) {
      const check = checkDish(d, appliedConstraints);
      if (!check.allowed) continue;

      if (input.maxPrice !== undefined && d.price > input.maxPrice) continue;
      if (input.spiceMin !== undefined && d.spiceLevel < input.spiceMin) continue;
      if (input.spiceMax !== undefined && d.spiceLevel > input.spiceMax) continue;

      const etaMinutes = computeDishEtaMinutes(d.prepMinutes, distanceKm);
      if (
        input.maxEtaMinutes !== undefined &&
        etaMinutes > input.maxEtaMinutes
      ) {
        continue;
      }

      if (queryFilter && !restTextMatches) {
        const dishMatches = d.name.toLowerCase().includes(queryFilter);
        if (!dishMatches) continue;
      }

      matchedDishes.push({
        ...toSafeDish(d),
        etaMinutes,
      });
    }

    if (matchedDishes.length === 0) continue;

    matchedDishes.sort(
      (a, b) => a.etaMinutes - b.etaMinutes || b.rating - a.rating
    );

    const estimatedEtaMinutes = matchedDishes[0].etaMinutes;

    results.push({
      ...toSafeRestaurant(r),
      distanceKm,
      travelMinutes,
      estimatedEtaMinutes,
      matchingDishes: matchedDishes.slice(0, 8),
    });
  }

  results.sort(
    (a, b) =>
      b.rating - a.rating || a.estimatedEtaMinutes - b.estimatedEtaMinutes
  );

  const limit = Math.min(Math.max(input.limit ?? 10, 1), 30);

  return {
    restaurants: results.slice(0, limit),
    appliedConstraints,
    city: targetCity,
  };
}

export interface MenuDishItem extends SafeDish {
  etaMinutes: number;
  eligible: boolean;
  blockedReasons: string[];
}

export interface MenuResult {
  restaurant: SafeRestaurant;
  distanceKm: number;
  travelMinutes: number;
  appliedConstraints: EffectiveConstraints;
  filteredOutCount: number;
  dishes: MenuDishItem[];
}

export async function getRestaurantMenu(
  repo: CoreRepository,
  user: UserDomain,
  restaurantId: string,
  options: { includeIneligible?: boolean } = {}
): Promise<MenuResult> {
  const restaurant = await repo.getRestaurantById(restaurantId);
  if (!restaurant) {
    throw new CoreError(
      "RESTAURANT_NOT_FOUND",
      `Restaurant "${restaurantId}" was not found.`,
      404
    );
  }

  const cartData = await repo.getCart(user.id);
  const appliedConstraints = computeEffectiveConstraints(user, {
    diet: cartData?.cart.extraDiet ?? null,
    allergens: cartData?.cart.extraAllergens ?? [],
  });

  const distanceKm = haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng);
  const travelMinutes = computeTravelMinutes(distanceKm);
  const rawDishes = await repo.listDishesByRestaurantIds([restaurant.id]);

  let filteredOutCount = 0;
  const menuDishes: MenuDishItem[] = [];

  for (const d of rawDishes) {
    const res = checkDish(d, appliedConstraints);
    if (!res.allowed) {
      filteredOutCount++;
      if (!options.includeIneligible) continue;
    }

    menuDishes.push({
      ...toSafeDish(d),
      etaMinutes: computeDishEtaMinutes(d.prepMinutes, distanceKm),
      eligible: res.allowed,
      blockedReasons: res.reasons,
    });
  }

  menuDishes.sort((a, b) => Number(b.eligible) - Number(a.eligible) || b.rating - a.rating);

  return {
    restaurant: toSafeRestaurant(restaurant),
    distanceKm,
    travelMinutes,
    appliedConstraints,
    filteredOutCount,
    dishes: menuDishes,
  };
}

export interface CartItemView {
  dishId: string;
  dishName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  prepMinutes: number;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  allergens: string[];
}

export interface CartView {
  id: string;
  version: number;
  restaurant: SafeRestaurant | null;
  items: CartItemView[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  etaMinutes: number | null;
  effectiveConstraints: EffectiveConstraints;
  extraDiet: DietType | null;
  extraAllergens: string[];
}

async function buildCartView(
  repo: CoreRepository,
  user: UserDomain
): Promise<CartView> {
  const cartData = await repo.getOrCreateCart(user.id);
  const { cart, items } = cartData;

  const effectiveConstraints = computeEffectiveConstraints(user, {
    diet: cart.extraDiet,
    allergens: cart.extraAllergens,
  });

  if (items.length === 0 || !cart.restaurantId) {
    return {
      id: cart.id,
      version: cart.version,
      restaurant: null,
      items: [],
      itemCount: 0,
      subtotal: 0,
      deliveryFee: 0,
      totalAmount: 0,
      etaMinutes: null,
      effectiveConstraints,
      extraDiet: cart.extraDiet,
      extraAllergens: cart.extraAllergens,
    };
  }

  const [restaurant, dishRows] = await Promise.all([
    repo.getRestaurantById(cart.restaurantId),
    repo.getDishesByIds(items.map((i) => i.dishId)),
  ]);

  const dishMap = new Map(dishRows.map((d) => [d.id, d]));
  const itemViews: CartItemView[] = [];
  let subtotal = 0;
  let itemCount = 0;
  const prepTimes: number[] = [];

  for (const item of items) {
    const dish = dishMap.get(item.dishId);
    if (!dish) continue;
    const safe = toSafeDish(dish);
    const lineTotal = safe.price * item.quantity;
    subtotal += lineTotal;
    itemCount += item.quantity;
    prepTimes.push(safe.prepMinutes);

    itemViews.push({
      dishId: safe.id,
      dishName: safe.name,
      quantity: item.quantity,
      unitPrice: safe.price,
      lineTotal,
      prepMinutes: safe.prepMinutes,
      vegType: safe.vegType,
      jainFriendly: safe.jainFriendly,
      allergens: safe.allergens,
    });
  }

  const pricing = computeOrderPricing(subtotal);
  const etaMinutes = restaurant
    ? computeCartEtaMinutes(
        prepTimes,
        haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng)
      )
    : null;

  return {
    id: cart.id,
    version: cart.version,
    restaurant: restaurant ? toSafeRestaurant(restaurant) : null,
    items: itemViews,
    itemCount,
    subtotal: pricing.subtotal,
    deliveryFee: pricing.deliveryFee,
    totalAmount: pricing.totalAmount,
    etaMinutes,
    effectiveConstraints,
    extraDiet: cart.extraDiet,
    extraAllergens: cart.extraAllergens,
  };
}

export async function viewCart(
  repo: CoreRepository,
  user: UserDomain
): Promise<CartView> {
  return buildCartView(repo, user);
}

export interface AddToCartInput {
  dishId: string;
  quantity: number;
  extraDiet?: DietType;
  extraAllergens?: string[];
  replaceCartIfDifferentRestaurant?: boolean;
}

export async function addToCart(
  repo: CoreRepository,
  user: UserDomain,
  input: AddToCartInput,
  clock: Clock = defaultClock
): Promise<CartView> {
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 50) {
    throw new CoreError(
      "INVALID_QUANTITY",
      "Quantity must be an integer between 1 and 50.",
      400
    );
  }

  const dish = await repo.getDishById(input.dishId);
  if (!dish) {
    throw new CoreError("DISH_NOT_FOUND", `Dish "${input.dishId}" was not found.`, 404);
  }

  const restaurant = await repo.getRestaurantById(dish.restaurantId);
  if (!restaurant) {
    throw new CoreError(
      "RESTAURANT_NOT_FOUND",
      `Restaurant "${dish.restaurantId}" was not found.`,
      404
    );
  }

  if (!restaurant.isOpen) {
    throw new CoreError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} is currently closed and cannot accept orders.`,
      400,
      { restaurantId: restaurant.id }
    );
  }

  await repo.runInTransaction(async (tx) => {
    const { cart, items } = await tx.getOrCreateCart(user.id);
    const now = clock();

    const switchingRestaurant =
      items.length > 0 &&
      cart.restaurantId !== null &&
      cart.restaurantId !== restaurant.id;

    if (switchingRestaurant && !input.replaceCartIfDifferentRestaurant) {
      throw new CoreError(
        "DIFFERENT_RESTAURANT",
        `Your cart already contains items from restaurant ${cart.restaurantId}. Clear your cart or pass replaceCartIfDifferentRestaurant=true to switch to ${restaurant.name}.`,
        409,
        {
          currentRestaurantId: cart.restaurantId,
          requestedRestaurantId: restaurant.id,
        }
      );
    }

    const baseDiet = switchingRestaurant
      ? user.diet
      : tightenDiet(user.diet, cart.extraDiet);

    const nextExtraDiet = input.extraDiet
      ? tightenDiet(baseDiet, input.extraDiet) === user.diet && !cart.extraDiet
        ? null
        : tightenDiet(baseDiet, input.extraDiet)
      : switchingRestaurant
        ? null
        : cart.extraDiet;

    const existingExtraAllergens = switchingRestaurant
      ? []
      : cart.extraAllergens;

    const mergedConstraints = computeEffectiveConstraints(user, {
      diet: nextExtraDiet,
      allergens: [
        ...existingExtraAllergens,
        ...(input.extraAllergens ?? []),
      ],
    });

    const check = checkDish(dish, mergedConstraints);
    if (!check.allowed) {
      throw new CoreError(
        "DISH_NOT_ALLOWED",
        `Cannot add "${dish.name}" to cart: ${check.reasons.join(" ")}`,
        400,
        { dishId: dish.id, reasons: check.reasons }
      );
    }

    if (switchingRestaurant) {
      await tx.clearCartItems(cart.id);
    } else if (items.length > 0) {
      // Re-verify existing cart items against tightened constraints
      const existingDishes = await tx.getDishesByIds(items.map((i) => i.dishId));
      for (const existingDish of existingDishes) {
        const recheck = checkDish(existingDish, mergedConstraints);
        if (!recheck.allowed) {
          throw new CoreError(
            "CART_CONSTRAINT_CONFLICT",
            `Existing cart item "${existingDish.name}" conflicts with tightened constraints: ${recheck.reasons.join(" ")}`,
            409,
            { dishId: existingDish.id, reasons: recheck.reasons }
          );
        }
      }
    }

    const existingQty = switchingRestaurant
      ? 0
      : items.find((i) => i.dishId === dish.id)?.quantity ?? 0;

    const nextQty = existingQty + input.quantity;
    if (nextQty > 50) {
      throw new CoreError(
        "INVALID_QUANTITY",
        "Total quantity for a single dish cannot exceed 50.",
        400
      );
    }

    await tx.upsertCartItem(cart.id, dish.id, nextQty);

    const nextStoredExtraAllergens = Array.from(
      new Set([
        ...existingExtraAllergens,
        ...(input.extraAllergens ?? []),
      ])
    ).map((a) => a.trim().toLowerCase()).filter(Boolean).sort();

    await tx.saveCartMeta(cart.id, {
      restaurantId: restaurant.id,
      extraDiet: nextExtraDiet,
      extraAllergens: nextStoredExtraAllergens,
      version: cart.version + 1,
      updatedAt: now,
    });
  });

  return buildCartView(repo, user);
}

export async function updateCartItem(
  repo: CoreRepository,
  user: UserDomain,
  dishId: string,
  quantity: number,
  clock: Clock = defaultClock
): Promise<CartView> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50) {
    throw new CoreError(
      "INVALID_QUANTITY",
      "Quantity must be an integer between 0 and 50.",
      400
    );
  }

  await repo.runInTransaction(async (tx) => {
    const cartData = await tx.getOrCreateCart(user.id);
    const { cart, items } = cartData;
    const existing = items.find((i) => i.dishId === dishId);
    if (!existing) {
      throw new CoreError(
        "CART_ITEM_NOT_FOUND",
        `Dish "${dishId}" is not in your cart.`,
        404
      );
    }

    const now = clock();
    if (quantity === 0) {
      await tx.deleteCartItem(cart.id, dishId);
      const remaining = items.filter((i) => i.dishId !== dishId);
      await tx.saveCartMeta(cart.id, {
        restaurantId: remaining.length > 0 ? cart.restaurantId : null,
        extraDiet: remaining.length > 0 ? cart.extraDiet : null,
        extraAllergens: remaining.length > 0 ? cart.extraAllergens : [],
        version: cart.version + 1,
        updatedAt: now,
      });
      return;
    }

    const dish = await tx.getDishById(dishId);
    if (!dish) {
      throw new CoreError("DISH_NOT_FOUND", `Dish "${dishId}" was not found.`, 404);
    }
    const restaurant = await tx.getRestaurantById(dish.restaurantId);
    if (!restaurant || !restaurant.isOpen) {
      throw new CoreError(
        "RESTAURANT_CLOSED",
        "Restaurant is closed and cannot accept updates.",
        400
      );
    }

    const constraints = computeEffectiveConstraints(user, {
      diet: cart.extraDiet,
      allergens: cart.extraAllergens,
    });
    const check = checkDish(dish, constraints);
    if (!check.allowed) {
      throw new CoreError(
        "DISH_NOT_ALLOWED",
        `Dish "${dish.name}" violates active constraints: ${check.reasons.join(" ")}`,
        400,
        { reasons: check.reasons }
      );
    }

    await tx.upsertCartItem(cart.id, dishId, quantity);
    await tx.saveCartMeta(cart.id, {
      restaurantId: cart.restaurantId,
      extraDiet: cart.extraDiet,
      extraAllergens: cart.extraAllergens,
      version: cart.version + 1,
      updatedAt: now,
    });
  });

  return buildCartView(repo, user);
}

export async function clearCart(
  repo: CoreRepository,
  user: UserDomain,
  clock: Clock = defaultClock
): Promise<CartView> {
  await repo.runInTransaction(async (tx) => {
    const { cart } = await tx.getOrCreateCart(user.id);
    await tx.clearCartItems(cart.id);
    await tx.saveCartMeta(cart.id, {
      restaurantId: null,
      extraDiet: null,
      extraAllergens: [],
      version: cart.version + 1,
      updatedAt: clock(),
    });
  });
  return buildCartView(repo, user);
}

export interface OrderPreviewResult {
  confirmationId: string;
  expiresAt: string;
  cartVersion: number;
  restaurantId: string;
  restaurantName: string;
  items: OrderItemSnapshot[];
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  etaMinutes: number;
  deliveryAddress: string;
  appliedConstraints: EffectiveConstraints;
  requiresDoubleConfirmation: boolean;
  doubleConfirmationNote?: string;
}

export async function previewOrder(
  repo: CoreRepository,
  user: UserDomain,
  clock: Clock = defaultClock
): Promise<OrderPreviewResult> {
  const now = clock();
  const cartData = await repo.getCart(user.id);
  if (!cartData || cartData.items.length === 0 || !cartData.cart.restaurantId) {
    throw new CoreError("EMPTY_CART", "Your cart is empty.", 400);
  }

  const { cart, items } = cartData;
  const restaurantId = cart.restaurantId;
  if (!restaurantId) {
    throw new CoreError("EMPTY_CART", "Your cart is empty.", 400);
  }
  const restaurant = await repo.getRestaurantById(restaurantId);
  if (!restaurant) {
    throw new CoreError("RESTAURANT_NOT_FOUND", "Restaurant not found.", 404);
  }
  if (!restaurant.isOpen) {
    throw new CoreError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} is currently closed and cannot take orders.`,
      400
    );
  }

  const constraints = computeEffectiveConstraints(user, {
    diet: cart.extraDiet,
    allergens: cart.extraAllergens,
  });

  const dishRows = await repo.getDishesByIds(items.map((i) => i.dishId));
  const dishMap = new Map(dishRows.map((d) => [d.id, d]));

  const itemsSnapshot: OrderItemSnapshot[] = [];
  let subtotal = 0;
  const prepTimes: number[] = [];

  for (const item of items) {
    const dish = dishMap.get(item.dishId);
    if (!dish) {
      throw new CoreError("DISH_NOT_FOUND", `Dish "${item.dishId}" no longer exists.`, 404);
    }

    const check = checkDish(dish, constraints);
    if (!check.allowed) {
      throw new CoreError(
        "SAFETY_VIOLATION",
        `Dish "${dish.name}" violates your constraints: ${check.reasons.join(" ")}`,
        400,
        { dishId: dish.id, reasons: check.reasons }
      );
    }

    const safe = toSafeDish(dish);
    const lineTotal = safe.price * item.quantity;
    subtotal += lineTotal;
    prepTimes.push(safe.prepMinutes);
    itemsSnapshot.push({
      dishId: safe.id,
      dishName: safe.name,
      quantity: item.quantity,
      unitPrice: safe.price,
      lineTotal,
      prepMinutes: safe.prepMinutes,
      vegType: safe.vegType,
      jainFriendly: safe.jainFriendly,
      allergens: safe.allergens,
    });
  }

  const pricing = computeOrderPricing(subtotal);
  const distanceKm = haversineKm(user.lat, user.lng, restaurant.lat, restaurant.lng);
  const etaMinutes = computeCartEtaMinutes(prepTimes, distanceKm);
  const confirmationId = `conf_${crypto.randomBytes(16).toString("hex")}`;
  const expiresAt = new Date(now.getTime() + PREVIEW_TTL_MS);

  await repo.createOrderPreview({
    confirmationId,
    userId: user.id,
    cartId: cart.id,
    restaurantId: restaurant.id,
    cartVersion: cart.version,
    subtotal: pricing.subtotal,
    deliveryFee: pricing.deliveryFee,
    totalAmount: pricing.totalAmount,
    etaMinutes,
    itemsSnapshot,
    constraintsSnapshot: constraints,
    expiresAt,
    consumedAt: null,
    createdAt: now,
  });

  const requiresDoubleConfirmation =
    pricing.totalAmount > HIGH_VALUE_CONFIRMATION_THRESHOLD;

  return {
    confirmationId,
    expiresAt: expiresAt.toISOString(),
    cartVersion: cart.version,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    items: itemsSnapshot,
    subtotal: pricing.subtotal,
    deliveryFee: pricing.deliveryFee,
    totalAmount: pricing.totalAmount,
    etaMinutes,
    deliveryAddress: user.address,
    appliedConstraints: constraints,
    requiresDoubleConfirmation,
    ...(requiresDoubleConfirmation
      ? {
          doubleConfirmationNote: `Order total is ₹${pricing.totalAmount} (above ₹${HIGH_VALUE_CONFIRMATION_THRESHOLD}). A second confirmation (and confirmed_total=${pricing.totalAmount} in place_order) is required.`,
        }
      : {}),
  };
}

export interface OrderView {
  id: string;
  restaurantId: string;
  restaurantName: string;
  confirmationId: string;
  status: OrderStatus;
  canCancel: boolean;
  items: OrderItemSnapshot[];
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  deliveryAddress: string;
  etaMinutes: number;
  placedAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  elapsedSeconds: number;
  timeline: TimelineEntry[];
}

function buildOrderView(
  order: OrderRecord,
  restaurantName: string,
  now: Date
): OrderView {
  const status = computeOrderStatus(order, now);
  return {
    id: order.id,
    restaurantId: order.restaurantId,
    restaurantName,
    confirmationId: order.confirmationId,
    status,
    canCancel: canCancelOrderStatus(status),
    items: order.itemsSnapshot,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    totalAmount: order.totalAmount,
    deliveryAddress: order.deliveryAddress,
    etaMinutes: order.etaMinutes,
    placedAt: order.placedAt.toISOString(),
    cancelledAt: order.cancelledAt ? order.cancelledAt.toISOString() : null,
    cancelReason: order.cancelReason,
    elapsedSeconds: Math.max(
      0,
      Math.floor((now.getTime() - order.placedAt.getTime()) / 1000)
    ),
    timeline: buildOrderTimeline(order, now),
  };
}

export interface PlaceOrderInput {
  confirmationId: string;
  confirmedTotal?: number;
}

export interface PlaceOrderResult {
  order: OrderView;
  idempotentReplay: boolean;
}

export async function placeOrder(
  repo: CoreRepository,
  user: UserDomain,
  input: PlaceOrderInput,
  clock: Clock = defaultClock
): Promise<PlaceOrderResult> {
  const now = clock();

  return repo.runInTransaction(async (tx) => {
    const preview = await tx.getOrderPreview(input.confirmationId);
    if (!preview) {
      throw new CoreError(
        "PREVIEW_NOT_FOUND",
        `Confirmation ID "${input.confirmationId}" was not found. Call preview_order first.`,
        404
      );
    }

    if (preview.userId !== user.id) {
      throw new CoreError(
        "FORBIDDEN",
        "You cannot use another user's confirmation ID.",
        403
      );
    }

    // Idempotent retry: if already consumed and order exists, return the existing order
    if (preview.consumedAt !== null) {
      const existingOrder = await tx.getOrderByConfirmationId(preview.confirmationId);
      if (existingOrder && existingOrder.userId === user.id) {
        const rest = await tx.getRestaurantById(existingOrder.restaurantId);
        return {
          order: buildOrderView(existingOrder, rest?.name ?? existingOrder.restaurantId, now),
          idempotentReplay: true,
        };
      }
      throw new CoreError(
        "PREVIEW_ALREADY_CONSUMED",
        "This confirmation ID has already been consumed.",
        409
      );
    }

    if (now.getTime() > preview.expiresAt.getTime()) {
      throw new CoreError(
        "PREVIEW_EXPIRED",
        "This confirmation ID has expired (valid for 5 minutes). Call preview_order again.",
        400
      );
    }

    const cartData = await tx.getCart(user.id);
    if (
      !cartData ||
      cartData.items.length === 0 ||
      cartData.cart.restaurantId !== preview.restaurantId ||
      cartData.cart.version !== preview.cartVersion
    ) {
      throw new CoreError(
        "CART_CHANGED",
        "Your cart changed after preview_order was generated. Call preview_order again to get a fresh confirmation ID.",
        409
      );
    }

    const restaurant = await tx.getRestaurantById(preview.restaurantId);
    if (!restaurant) {
      throw new CoreError("RESTAURANT_NOT_FOUND", "Restaurant not found.", 404);
    }
    if (!restaurant.isOpen) {
      throw new CoreError(
        "RESTAURANT_CLOSED",
        `${restaurant.name} is now closed and cannot accept orders.`,
        400
      );
    }

    // Re-check every item with checkDish & live prices
    const liveConstraints = computeEffectiveConstraints(user, {
      diet: cartData.cart.extraDiet,
      allergens: cartData.cart.extraAllergens,
    });
    const dishRows = await tx.getDishesByIds(
      cartData.items.map((i) => i.dishId)
    );
    const dishMap = new Map(dishRows.map((d) => [d.id, d]));

    let liveSubtotal = 0;
    for (const item of cartData.items) {
      const dish = dishMap.get(item.dishId);
      if (!dish) {
        throw new CoreError("DISH_NOT_FOUND", `Dish "${item.dishId}" not found.`, 404);
      }
      const check = checkDish(dish, liveConstraints);
      if (!check.allowed) {
        throw new CoreError(
          "SAFETY_VIOLATION",
          `Order blocked: "${dish.name}" violates your constraints (${check.reasons.join(" ")}).`,
          400,
          { dishId: dish.id, reasons: check.reasons }
        );
      }
      liveSubtotal += dish.price * item.quantity;
    }

    const livePricing = computeOrderPricing(liveSubtotal);
    if (livePricing.totalAmount !== preview.totalAmount) {
      throw new CoreError(
        "PRICE_CHANGED",
        `Order total changed from ₹${preview.totalAmount} to ₹${livePricing.totalAmount}. Call preview_order again.`,
        409
      );
    }

    if (preview.totalAmount > HIGH_VALUE_CONFIRMATION_THRESHOLD) {
      if (input.confirmedTotal !== preview.totalAmount) {
        throw new CoreError(
          "DOUBLE_CONFIRMATION_REQUIRED",
          `Order total is ₹${preview.totalAmount}, which exceeds ₹${HIGH_VALUE_CONFIRMATION_THRESHOLD}. Re-confirm by passing confirmed_total=${preview.totalAmount}.`,
          400,
          {
            requiredTotal: preview.totalAmount,
            threshold: HIGH_VALUE_CONFIRMATION_THRESHOLD,
          }
        );
      }
    }

    const consumed = await tx.consumeOrderPreview(preview.confirmationId, now);
    if (!consumed) {
      const existingOrder = await tx.getOrderByConfirmationId(preview.confirmationId);
      if (existingOrder && existingOrder.userId === user.id) {
        return {
          order: buildOrderView(existingOrder, restaurant.name, now),
          idempotentReplay: true,
        };
      }
      throw new CoreError(
        "PREVIEW_ALREADY_CONSUMED",
        "Confirmation ID was already consumed.",
        409
      );
    }

    const orderId = `ord_${crypto.randomBytes(8).toString("hex")}`;
    const created = await tx.createOrder({
      id: orderId,
      userId: user.id,
      restaurantId: restaurant.id,
      confirmationId: preview.confirmationId,
      status: "PLACED",
      itemsSnapshot: preview.itemsSnapshot,
      subtotal: preview.subtotal,
      deliveryFee: preview.deliveryFee,
      totalAmount: preview.totalAmount,
      deliveryAddress: user.address,
      deliveryLat: user.lat,
      deliveryLng: user.lng,
      etaMinutes: preview.etaMinutes,
      placedAt: now,
      cancelledAt: null,
      cancelReason: null,
    });

    await tx.clearCartItems(cartData.cart.id);
    await tx.saveCartMeta(cartData.cart.id, {
      restaurantId: null,
      extraDiet: null,
      extraAllergens: [],
      version: cartData.cart.version + 1,
      updatedAt: now,
    });

    return {
      order: buildOrderView(created, restaurant.name, now),
      idempotentReplay: false,
    };
  });
}

export async function listOrders(
  repo: CoreRepository,
  user: UserDomain,
  clock: Clock = defaultClock
): Promise<OrderView[]> {
  const now = clock();
  const rows = await repo.listOrdersForUser(user.id);
  const views: OrderView[] = [];
  for (const row of rows) {
    const rest = await repo.getRestaurantById(row.restaurantId);
    views.push(buildOrderView(row, rest?.name ?? row.restaurantId, now));
  }
  return views;
}

export async function trackOrder(
  repo: CoreRepository,
  user: UserDomain,
  orderId?: string,
  clock: Clock = defaultClock
): Promise<OrderView> {
  const now = clock();
  const order = orderId
    ? await repo.getOrderById(orderId)
    : await repo.getLatestOrderForUser(user.id);

  if (!order) {
    throw new CoreError(
      "ORDER_NOT_FOUND",
      orderId ? `Order "${orderId}" was not found.` : "You have no orders yet.",
      404
    );
  }

  if (order.userId !== user.id) {
    throw new CoreError(
      "FORBIDDEN",
      "You cannot access another user's order.",
      403
    );
  }

  const restaurant = await repo.getRestaurantById(order.restaurantId);
  return buildOrderView(order, restaurant?.name ?? order.restaurantId, now);
}

export async function cancelOrder(
  repo: CoreRepository,
  user: UserDomain,
  orderId: string,
  reason?: string,
  clock: Clock = defaultClock
): Promise<{ order: OrderView; cancelled: boolean }> {
  const now = clock();
  const existing = await repo.getOrderById(orderId);
  if (!existing) {
    throw new CoreError("ORDER_NOT_FOUND", `Order "${orderId}" was not found.`, 404);
  }
  if (existing.userId !== user.id) {
    throw new CoreError(
      "FORBIDDEN",
      "You cannot cancel another user's order.",
      403
    );
  }

  const currentStatus = computeOrderStatus(existing, now);
  if (currentStatus === "CANCELLED") {
    throw new CoreError(
      "ALREADY_CANCELLED",
      "This order is already cancelled.",
      409
    );
  }
  if (!canCancelOrderStatus(currentStatus)) {
    throw new CoreError(
      "CANNOT_CANCEL",
      `Orders in "${currentStatus}" status cannot be cancelled (cancellation is allowed during PLACED, ACCEPTED, or PREPARING before dispatch).`,
      409,
      { status: currentStatus }
    );
  }

  const updated = await repo.markOrderCancelled(existing.id, now, reason);
  const restaurant = await repo.getRestaurantById(updated.restaurantId);

  return {
    order: buildOrderView(updated, restaurant?.name ?? updated.restaurantId, now),
    cancelled: true,
  };
}
