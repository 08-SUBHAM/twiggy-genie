export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.asin(Math.min(1, Math.sqrt(a)));
  return Number((R * c).toFixed(2));
}

/**
 * Deterministic urban travel time estimate (~24 km/h + 4 min pickup/handoff).
 */
export function computeTravelMinutes(distanceKm: number): number {
  return Math.round(distanceKm * 2.5) + 4;
}

export function computeDishEtaMinutes(
  prepMinutes: number,
  distanceKm: number
): number {
  return prepMinutes + computeTravelMinutes(distanceKm);
}

export function computeCartEtaMinutes(
  prepMinutesList: number[],
  distanceKm: number
): number {
  if (prepMinutesList.length === 0) {
    return computeTravelMinutes(distanceKm);
  }
  const longestPrep = Math.max(...prepMinutesList);
  return longestPrep + computeTravelMinutes(distanceKm);
}
