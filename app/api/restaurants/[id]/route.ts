import { NextResponse } from "next/server";
import { getRestaurantById, getDishesForRestaurant } from "@/lib/db";
import { sanitizeRestaurant } from "@/lib/guardrails";
import { computeEtaMinutes } from "@/lib/geo";
import { getAuthenticatedUser, handleApiError } from "@/lib/request-auth";
import { getCityCenter } from "@/lib/geo";

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const rest = getRestaurantById(id);
    if (!rest) {
      return NextResponse.json({ error: "NOT_FOUND", message: `Restaurant ${id} not found.` }, { status: 404 });
    }
    const user = await getAuthenticatedUser(req);
    const center = user ? { lat: user.lat, lng: user.lng } : getCityCenter(rest.city);
    const dishes = getDishesForRestaurant(rest.id);
    const minPrep = dishes.length > 0 ? Math.min(...dishes.map((d) => d.prep_minutes)) : 20;
    const { etaMinutes, distanceKm } = computeEtaMinutes(minPrep, center.lat, center.lng, rest.lat, rest.lng);

    return NextResponse.json({
      restaurant: {
        ...sanitizeRestaurant(rest),
        distance_km: distanceKm,
        eta_minutes: etaMinutes,
        dish_count: dishes.length,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
