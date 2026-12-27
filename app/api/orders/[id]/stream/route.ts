import { trackOrderForUser } from "@/lib/commerce";
import { requireAuth } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let lastStatus = "";
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      const pushOnce = async () => {
        const order = await trackOrderForUser(auth.user, id);
        if (order.status !== lastStatus) {
          lastStatus = order.status;
          send("status", order);
        }
        return order;
      };

      try {
        const initial = await pushOnce();
        if (initial.status === "DELIVERED" || initial.status === "CANCELLED") {
          controller.close();
          return;
        }
      } catch (err) {
        send("error", { message: err instanceof Error ? err.message : "Order not found" });
        controller.close();
        return;
      }

      const interval = setInterval(async () => {
        try {
          const order = await pushOnce();
          if (order.status === "DELIVERED" || order.status === "CANCELLED") {
            clearInterval(interval);
            controller.close();
          }
        } catch {
          clearInterval(interval);
          controller.close();
        }
      }, 2500);

      req.signal.addEventListener("abort", () => {
        clearInterval(interval);
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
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
