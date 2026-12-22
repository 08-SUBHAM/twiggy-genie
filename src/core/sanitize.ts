import type {
  DishRecord,
  RestaurantRecord,
  SafeDish,
  SafeRestaurant,
} from "./types";

/**
 * Strips restaurant.description so prompt injections in dataset descriptions
 * are never exposed to API consumers, MCP tools, or the LLM.
 */
export function toSafeRestaurant(r: RestaurantRecord): SafeRestaurant {
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    openHours: r.openHours,
    isOpen: r.isOpen,
    priceBand: r.priceBand,
  };
}

export function toSafeDish(d: DishRecord): SafeDish {
  return {
    id: d.id,
    restaurantId: d.restaurantId,
    name: d.name,
    vegType: d.vegType,
    jainFriendly: d.jainFriendly,
    spiceLevel: d.spiceLevel,
    allergens: Array.isArray(d.allergens)
      ? d.allergens.filter((x): x is string => typeof x === "string")
      : [],
    price: d.price,
    prepMinutes: d.prepMinutes,
    rating: d.rating,
  };
}
