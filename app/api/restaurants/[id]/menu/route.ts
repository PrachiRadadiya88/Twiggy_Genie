import { NextResponse } from "next/server";
import { getMenuForUser } from "@/lib/commerce";
import { getAuthenticatedUser, handleApiError } from "@/lib/request-auth";
import { getCityCenter } from "@/lib/geo";
import { getRestaurantById } from "@/lib/db";
import { User } from "@/lib/types";

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const rest = getRestaurantById(id);
    const authUser = await getAuthenticatedUser(req);
    const center = getCityCenter(rest?.city);
    const now = new Date().toISOString();
    const user: User = authUser ?? {
      id: "guest",
      email: "guest@twiggy.local",
      passwordHash: "",
      name: "Guest",
      city: rest?.city ?? "Bengaluru",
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

    const sp = new URL(req.url).searchParams;
    const excludeParam = sp.get("exclude_allergens");
    const vegTypeParam = sp.get("veg_type");
    const menu = getMenuForUser(user, {
      restaurant_id: id,
      query: sp.get("query") ?? sp.get("q") ?? undefined,
      veg_type:
        vegTypeParam === "veg" || vegTypeParam === "egg" || vegTypeParam === "nonveg"
          ? vegTypeParam
          : undefined,
      jain_only: sp.get("jain_only") === "true",
      max_price: sp.get("max_price") ? Number(sp.get("max_price")) : undefined,
      min_spice: sp.get("min_spice") ? Number(sp.get("min_spice")) : undefined,
      max_spice: sp.get("max_spice") ? Number(sp.get("max_spice")) : undefined,
      max_eta: sp.get("max_eta") ? Number(sp.get("max_eta")) : undefined,
      exclude_allergens: excludeParam ? excludeParam.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
      safe_only: sp.get("safe_only") === "true",
    });

    return NextResponse.json(menu);
  } catch (err) {
    return handleApiError(err);
  }
}
