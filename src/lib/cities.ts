export interface CityCenter {
  city: string;
  lat: number;
  lng: number;
  defaultAddress: string;
}

export const SUPPORTED_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
] as const;

export type SupportedCity = (typeof SUPPORTED_CITIES)[number];

export const CITY_CENTERS: Record<SupportedCity, CityCenter> = {
  Bengaluru: {
    city: "Bengaluru",
    lat: 12.9716,
    lng: 77.5946,
    defaultAddress: "MG Road, City Centre, Bengaluru",
  },
  Mumbai: {
    city: "Mumbai",
    lat: 19.076,
    lng: 72.8777,
    defaultAddress: "Bandra Kurla Complex, City Centre, Mumbai",
  },
  Delhi: {
    city: "Delhi",
    lat: 28.6139,
    lng: 77.209,
    defaultAddress: "Connaught Place, City Centre, Delhi",
  },
  Hyderabad: {
    city: "Hyderabad",
    lat: 17.385,
    lng: 78.4867,
    defaultAddress: "Banjara Hills, City Centre, Hyderabad",
  },
  Pune: {
    city: "Pune",
    lat: 18.5204,
    lng: 73.8567,
    defaultAddress: "Shivajinagar, City Centre, Pune",
  },
  Chennai: {
    city: "Chennai",
    lat: 13.0827,
    lng: 80.2707,
    defaultAddress: "Nungambakkam, City Centre, Chennai",
  },
};

const CITY_ALIASES: Record<string, SupportedCity> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  blr: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  ncr: "Delhi",
  hyderabad: "Hyderabad",
  hyd: "Hyderabad",
  pune: "Pune",
  chennai: "Chennai",
  madras: "Chennai",
};

export function normalizeCity(input: string): SupportedCity | null {
  const key = input.trim().toLowerCase();
  return CITY_ALIASES[key] ?? null;
}

export function getCityCenter(cityInput: string): CityCenter | null {
  const normalized = normalizeCity(cityInput);
  if (!normalized) return null;
  return CITY_CENTERS[normalized];
}
