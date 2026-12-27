import { NextResponse } from "next/server";
import { getUserUsualSuggestion } from "@/lib/commerce";
import { getMealPeriod } from "@/lib/geo";
import { getAuthenticatedUser } from "@/lib/request-auth";

export async function GET(req: Request) {
  const user = await getAuthenticatedUser(req);
  const meal = getMealPeriod();

  let weather: { temp_c?: number; condition: string; tip: string } = {
    condition: "Warm & pleasant",
    tip: "Great weather for something fresh and aromatic.",
  };

  // Optional live weather lookup via Open-Meteo (fast timeout, graceful fallback)
  if (user) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 1800);
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${user.lat}&longitude=${user.lng}&current_weather=true`;
      const resp = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);
      if (resp.ok) {
        const json = (await resp.json()) as {
          current_weather?: { temperature?: number; weathercode?: number };
        };
        const temp = json.current_weather?.temperature;
        const code = json.current_weather?.weathercode ?? 0;
        if (code >= 51) {
          weather = {
            temp_c: temp,
            condition: "Rainy",
            tip: "Rainy skies — spicy snacks or hot biryani hit the spot right now!",
          };
        } else if (typeof temp === "number" && temp >= 31) {
          weather = {
            temp_c: temp,
            condition: "Warm",
            tip: "Sunny & warm — try something light, healthy, or chilled dessert.",
          };
        } else if (typeof temp === "number" && temp <= 20) {
          weather = {
            temp_c: temp,
            condition: "Cool",
            tip: "Cool breeze — warm North Indian or spicy South Indian comfort food fits well.",
          };
        } else if (typeof temp === "number") {
          weather = {
            temp_c: temp,
            condition: "Pleasant",
            tip: `Pleasant ${Math.round(temp)}°C in ${user.city} — perfect for ${meal.period.toLowerCase()}.`,
          };
        }
      }
    } catch {
      // keep fallback
    }
  }

  const usual = user ? await getUserUsualSuggestion(user) : null;

  return NextResponse.json({
    ...meal,
    weather,
    usual,
  });
}
