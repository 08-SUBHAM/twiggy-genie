export type DietType = "veg" | "jain" | "eggetarian" | "nonveg";
export type VegType = "veg" | "egg" | "nonveg";
export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export type Clock = () => Date;

export class CoreError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    status = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "CoreError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface UserDomain {
  id: string;
  email: string;
  name: string;
  diet: DietType;
  allergens: string[];
  city: string;
  address: string;
  lat: number;
  lng: number;
  defaultBudget: number;
}

export interface RestaurantRecord {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description?: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
}

export interface SafeRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
}

export interface DishRecord {
  id: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: unknown;
  price: number;
  prepMinutes: number;
  rating: number;
}

export interface SafeDish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
}

export interface EffectiveConstraints {
  diet: DietType;
  allergens: string[];
}

export interface CartRecord {
  id: string;
  userId: string;
  restaurantId: string | null;
  extraDiet: DietType | null;
  extraAllergens: string[];
  version: number;
  updatedAt: Date;
}

export interface CartItemRecord {
  dishId: string;
  quantity: number;
}

export interface OrderItemSnapshot {
  dishId: string;
  dishName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  prepMinutes: number;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[];
}

export interface OrderPreviewRecord {
  confirmationId: string;
  userId: string;
  cartId: string;
  restaurantId: string;
  cartVersion: number;
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  etaMinutes: number;
  itemsSnapshot: OrderItemSnapshot[];
  constraintsSnapshot: EffectiveConstraints;
  expiresAt: Date;
  consumedAt: Date | null;
  createdAt: Date;
}

export interface OrderRecord {
  id: string;
  userId: string;
  restaurantId: string;
  confirmationId: string;
  status: OrderStatus;
  itemsSnapshot: OrderItemSnapshot[];
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
  deliveryAddress: string;
  deliveryLat: number;
  deliveryLng: number;
  etaMinutes: number;
  placedAt: Date;
  cancelledAt: Date | null;
  cancelReason: string | null;
}
