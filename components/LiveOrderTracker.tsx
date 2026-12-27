"use client";

import React, { useEffect, useState } from "react";
import { Bike, Check, ChefHat, Clock, PackageCheck, XCircle, FastForward } from "lucide-react";
import { OrderView } from "@/lib/types";

const STEP_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  PLACED: { label: "Placed", icon: Clock },
  ACCEPTED: { label: "Accepted", icon: Check },
  PREPARING: { label: "Preparing", icon: ChefHat },
  OUT_FOR_DELIVERY: { label: "On the way", icon: Bike },
  DELIVERED: { label: "Delivered", icon: PackageCheck },
};

export function LiveOrderTracker({
  orderId,
  initialOrder,
  token,
  onOrderUpdated,
}: {
  orderId: string;
  initialOrder?: OrderView;
  token: string;
  onOrderUpdated?: (order: OrderView) => void;
}) {
  const [order, setOrder] = useState<OrderView | null>(initialOrder ?? null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!orderId || !token) return;
    let active = true;
    const controller = new AbortController();

    const connectSse = async () => {
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/stream`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";

        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const frames = buf.split("\n\n");
          buf = frames.pop() ?? "";
          for (const frame of frames) {
            const lines = frame.split("\n");
            const eventLine = lines.find((l) => l.startsWith("event:"));
            const dataLine = lines.find((l) => l.startsWith("data:"));
            if (eventLine?.includes("status") && dataLine) {
              try {
                const next = JSON.parse(dataLine.slice(5).trim()) as OrderView;
                if (active) {
                  setOrder(next);
                  onOrderUpdated?.(next);
                }
              } catch {
                // ignore malformed SSE chunk
              }
            }
          }
        }
      } catch {
        // stream aborted or closed
      }
    };

    connectSse();
    return () => {
      active = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, token]);

  const handleAdvance = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/advance`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const next = (await res.json()) as OrderView;
        setOrder(next);
        onOrderUpdated?.(next);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const next = (await res.json()) as OrderView;
        setOrder(next);
        onOrderUpdated?.(next);
      }
    } finally {
      setBusy(false);
    }
  };

  if (!order) {
    return (
      <div className="mt-3 rounded-xl border border-[#e7e0d6] bg-[#faf8f5] p-3 text-[13px] text-[#78716c]">
        Connecting to live tracker for <span className="font-mono font-semibold">{orderId}</span>…
      </div>
    );
  }

  const isCancelled = order.status === "CANCELLED";
  const isDelivered = order.status === "DELIVERED";

  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-[#e7e0d6] bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0ebe3] bg-[#faf8f5] px-4 py-2.5">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[12px] font-bold text-[#1c1917]">{order.order_id}</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                isCancelled
                  ? "bg-red-100 text-red-700"
                  : isDelivered
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-orange-100 text-[#c2410c]"
              }`}
            >
              {order.status.replace(/_/g, " ")}
            </span>
          </div>
          <p className="text-[12px] text-[#6b6258]">
            {order.restaurant_name} · ₹{order.total} · ETA ~{order.eta_minutes} mins
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {!isCancelled && !isDelivered && (
            <button
              type="button"
              onClick={handleAdvance}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-lg border border-[#e7e0d6] bg-white px-2.5 py-1 text-[11px] font-medium text-[#44403c] transition hover:border-[#ea580c] hover:text-[#ea580c] disabled:opacity-50"
            >
              <FastForward className="h-3 w-3" />
              Next Step
            </button>
          )}
          {order.can_cancel && (
            <button
              type="button"
              onClick={handleCancel}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-medium text-red-700 transition hover:bg-red-100 disabled:opacity-50"
            >
              <XCircle className="h-3 w-3" />
              Cancel
            </button>
          )}
        </div>
      </div>

      {!isCancelled && (
        <div className="px-4 py-3.5">
          <div className="relative flex items-center justify-between">
            <div className="absolute top-3.5 right-4 left-4 h-0.5 bg-[#e7e0d6]" />
            <div
              className="absolute top-3.5 left-4 h-0.5 bg-[#ea580c] transition-all duration-500"
              style={{
                width: `${Math.max(0, (order.step_index / 4) * 100) * 0.9}%`,
              }}
            />
            {order.timeline.map((step) => {
              const meta = STEP_META[step.status];
              const Icon = meta.icon;
              return (
                <div key={step.status} className="relative z-10 flex flex-col items-center gap-1">
                  <div
                    className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition-all ${
                      step.active
                        ? "border-[#ea580c] bg-[#ea580c] text-white shadow-sm"
                        : step.reached
                        ? "border-[#ea580c] bg-[#fff2eb] text-[#ea580c]"
                        : "border-[#e7e0d6] bg-white text-[#a8a29e]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <span
                    className={`text-[10px] font-medium ${
                      step.reached ? "text-[#1c1917]" : "text-[#a8a29e]"
                    }`}
                  >
                    {meta.label}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="mt-2.5 text-[11px] text-[#78716c]">
            Live updates stream via SSE from <span className="font-mono">/api/orders/{order.order_id}/stream</span> · Delivering to {order.delivery_address}
          </p>
        </div>
      )}
    </div>
  );
}
