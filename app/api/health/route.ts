import { NextResponse } from "next/server";
import { getAllDishes, getAllRestaurants, getDatabaseMode } from "@/lib/db";
import { TWIGGY_TOOLS } from "@/lib/mcp-tools";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "twiggy-genie",
    database_mode: getDatabaseMode(),
    restaurants: getAllRestaurants().length,
    dishes: getAllDishes().length,
    mcp_endpoint: "/mcp",
    mcp_tools: TWIGGY_TOOLS.map((t) => t.name),
    llm_configured: Boolean(
      process.env.GEMINI_API_KEY ||
        process.env.GROQ_API_KEY ||
        process.env.OPENROUTER_API_KEY ||
        process.env.OPENAI_API_KEY
    ),
  });
}
