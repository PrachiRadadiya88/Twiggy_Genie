import { NextResponse } from "next/server";
import { searchRestaurantsForUser } from "@/lib/commerce";
import { getAuthenticatedUser, handleApiError } from "@/lib/request-auth";
import { getCityCenter } from "@/lib/geo";
import { User } from "@/lib/types";

function getGuestUser(city?: string | null): User {
  const center = getCityCenter(city);
  const now = new Date().toISOString();
  return {
    id: "guest",
    email: "guest@twiggy.local",
    passwordHash: "",
    name: "Guest",
    city: city || "Bengaluru",
    address: center.address,
    lat: center.lat,
    lng: center.lng,
    diet: "nonveg",
    allergens: [],
    budget: 500,
    isEval: false,
    createdAt: now,
    updatedAt: now,
  };
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const sp = url.searchParams;
    const authUser = await getAuthenticatedUser(req);
    const cityParam = sp.get("city");
    const user = authUser ?? getGuestUser(cityParam);

    const result = searchRestaurantsForUser(user, {
      city: cityParam ?? undefined,
      cuisine: sp.get("cuisine") ?? undefined,
      query: sp.get("query") ?? sp.get("q") ?? undefined,
      veg_only: sp.get("veg_only") === "true",
      jain_only: sp.get("jain_only") === "true",
      min_rating: sp.get("min_rating") ? Number(sp.get("min_rating")) : undefined,
      max_price: sp.get("max_price") ? Number(sp.get("max_price")) : undefined,
      max_eta: sp.get("max_eta") ? Number(sp.get("max_eta")) : undefined,
      open_only: sp.get("open_only") === "true",
      limit: sp.get("limit") ? Number(sp.get("limit")) : 30,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
