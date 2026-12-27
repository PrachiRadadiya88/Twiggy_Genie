import { SUPPORTED_CITIES } from "./types";

export const CITY_CENTERS: Record<string, { lat: number; lng: number; address: string }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, address: "100 Feet Road, Indiranagar, Bengaluru" },
  Mumbai: { lat: 19.076, lng: 72.8777, address: "Bandra West, Mumbai" },
  Delhi: { lat: 28.6139, lng: 77.209, address: "Connaught Place, New Delhi" },
  Hyderabad: { lat: 17.385, lng: 78.4867, address: "Jubilee Hills, Hyderabad" },
  Chennai: { lat: 13.0827, lng: 80.2707, address: "T. Nagar, Chennai" },
  Pune: { lat: 18.5204, lng: 73.8567, address: "Koregaon Park, Pune" },
};

export function normalizeCity(city?: string | null): string {
  if (!city) return "Bengaluru";
  const cleaned = city.trim().toLowerCase();
  if (cleaned === "bangalore" || cleaned === "blr") return "Bengaluru";
  if (cleaned === "bombay" || cleaned === "bom") return "Mumbai";
  if (cleaned === "new delhi" || cleaned === "dl" || cleaned === "ncr") return "Delhi";
  if (cleaned === "hyd") return "Hyderabad";
  if (cleaned === "madras" || cleaned === "chn") return "Chennai";
  if (cleaned === "pnq" || cleaned === "poona") return "Pune";

  const matched = SUPPORTED_CITIES.find((c) => c.toLowerCase() === cleaned);
  return matched ?? "Bengaluru";
}

export function getCityCenter(city?: string | null) {
  const normalized = normalizeCity(city);
  return CITY_CENTERS[normalized] ?? CITY_CENTERS.Bengaluru;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Delivery ETA = dish prep time + distance-based travel time (3 min/km urban speed + 2 min handover).
 */
export function computeEtaMinutes(
  prepMinutes: number,
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number
): { etaMinutes: number; distanceKm: number; travelMinutes: number } {
  const distanceKm = haversineKm(userLat, userLng, restLat, restLng);
  const travelMinutes = Math.max(4, Math.min(35, Math.round(distanceKm * 2.5 + 2)));
  return {
    etaMinutes: Math.max(10, Math.round(prepMinutes + travelMinutes)),
    distanceKm,
    travelMinutes,
  };
}

export function getMealPeriod(hour?: number): {
  period: string;
  greeting: string;
  suggestions: { label: string; prompt: string }[];
} {
  const h =
    hour ??
    Number(
      new Intl.DateTimeFormat("en-IN", {
        hour: "numeric",
        hour12: false,
        timeZone: "Asia/Kolkata",
      }).format(new Date())
    );

  if (h >= 5 && h < 11) {
    return {
      period: "Breakfast",
      greeting: "Good morning",
      suggestions: [
        { label: "Crisp South Indian", prompt: "Order something light South Indian under ₹250" },
        { label: "Quick breakfast", prompt: "Something quick that arrives in 25 minutes" },
      ],
    };
  }
  if (h >= 11 && h < 16) {
    return {
      period: "Lunch",
      greeting: "Good afternoon",
      suggestions: [
        { label: "Spicy under ₹300", prompt: "order something spicy under ₹300 that arrives in 30 minutes" },
        { label: "Light Jain lunch", prompt: "get me a light jain lunch" },
      ],
    };
  }
  if (h >= 16 && h < 19) {
    return {
      period: "Evening Snacks",
      greeting: "Good evening",
      suggestions: [
        { label: "Street food cravings", prompt: "Suggest street food snacks under ₹200" },
        { label: "Sweet treat", prompt: "a dessert under ₹150" },
      ],
    };
  }
  if (h >= 19 && h < 23) {
    return {
      period: "Dinner",
      greeting: "Good evening",
      suggestions: [
        { label: "Hearty dinner", prompt: "Order a hearty dinner under ₹350" },
        { label: "Biryani night", prompt: "biryani for two" },
      ],
    };
  }
  return {
    period: "Late Night",
    greeting: "Up late?",
    suggestions: [
      { label: "Late-night bites", prompt: "What open restaurants can deliver fast right now?" },
      { label: "Dessert run", prompt: "a dessert under ₹150" },
    ],
  };
}
