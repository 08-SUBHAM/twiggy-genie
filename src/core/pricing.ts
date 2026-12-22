export const FREE_DELIVERY_THRESHOLD = 500;
export const STANDARD_DELIVERY_FEE = 25;
export const HIGH_VALUE_CONFIRMATION_THRESHOLD = 2000;

export function computeOrderPricing(subtotal: number): {
  subtotal: number;
  deliveryFee: number;
  totalAmount: number;
} {
  if (subtotal <= 0) {
    return { subtotal: 0, deliveryFee: 0, totalAmount: 0 };
  }
  const deliveryFee =
    subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : STANDARD_DELIVERY_FEE;
  return {
    subtotal,
    deliveryFee,
    totalAmount: subtotal + deliveryFee,
  };
}
