import { z } from "zod";
import { runGenieAgent } from "@/lib/genie-agent";
import { requireAuth } from "@/lib/request-auth";
import { ChatMessageRecord } from "@/lib/types";

export const dynamic = "force-dynamic";

const chatSchema = z.object({
  message: z.string().min(1).max(2000),
  history: z
    .array(
      z.object({
        id: z.string(),
        role: z.enum(["user", "assistant"]),
        content: z.string(),
        preview: z
          .object({
            confirmation_id: z.string(),
            total: z.number(),
            restaurant_name: z.string(),
            expires_at: z.string(),
            requires_high_value_confirmation: z.boolean(),
          })
          .optional(),
        orderId: z.string().optional(),
        createdAt: z.string(),
      })
    )
    .default([]),
});

export async function POST(req: Request) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;

  const body = await req.json().catch(() => ({}));
  const parsed = chatSchema.safeParse(body);
  if (!parsed.success) {
    return new Response(
      JSON.stringify({ error: "VALIDATION_ERROR", message: "Please provide a valid chat message." }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      try {
        const result = await runGenieAgent(
          auth.user,
          parsed.data.history as ChatMessageRecord[],
          parsed.data.message,
          (ev) => send(ev.type, ev.data)
        );
        send("done", {
          reply: result.reply,
          toolCalls: result.toolCalls,
          engine: result.engine,
          preview: result.preview,
          orderId: result.orderId,
          estimatedCostUsd: result.estimatedCostUsd,
        });
      } catch (err) {
        send("error", {
          message: err instanceof Error ? err.message : "Genie encountered an error.",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
