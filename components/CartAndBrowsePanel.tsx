"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Minus,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
  Trash2,
} from "lucide-react";
import { CartSummary, DishWithSafety, PublicUser, SanitizedRestaurant } from "@/lib/types";

export function CartAndBrowsePanel({
  activeTab,
  setActiveTab,
  user,
  token,
  cart,
  onCartUpdated,
  onRequestPreviewInChat,
}: {
  activeTab: "cart" | "browse";
  setActiveTab: (t: "cart" | "browse") => void;
  user: PublicUser | null;
  token: string | null;
  cart: CartSummary | null;
  onCartUpdated: (cart: CartSummary) => void;
  onRequestPreviewInChat: () => void;
}) {
  const [restaurants, setRestaurants] = useState<SanitizedRestaurant[]>([]);
  const [selectedRest, setSelectedRest] = useState<SanitizedRestaurant | null>(null);
  const [menu, setMenu] = useState<DishWithSafety[]>([]);
  const [query, setQuery] = useState("");
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [banner, setBanner] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (activeTab !== "browse") return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (user?.city) params.set("city", user.city);
    if (query.trim()) params.set("query", query.trim());
    params.set("limit", "25");

    fetch(`/api/restaurants?${params.toString()}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      signal: controller.signal,
    })
      .then((r) => r.json())
      .then((json) => {
        if (Array.isArray(json.restaurants)) setRestaurants(json.restaurants);
      })
      .catch(() => {});

    return () => controller.abort();
  }, [activeTab, user?.city, query, token]);

  const openMenu = async (rest: SanitizedRestaurant) => {
    setSelectedRest(rest);
    setLoadingMenu(true);
    setBanner(null);
    try {
      const res = await fetch(`/api/restaurants/${rest.id}/menu`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      const json = await res.json();
      if (Array.isArray(json.dishes)) setMenu(json.dishes);
    } finally {
      setLoadingMenu(false);
    }
  };

  const addDish = async (dishId: string) => {
    if (!token) {
      setBanner({ kind: "error", text: "Please sign in first to add items." });
      return;
    }
    setBusyId(dishId);
    setBanner(null);
    try {
      const res = await fetch("/api/cart/items", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
      });
      const json = await res.json();
      if (!res.ok) {
        setBanner({ kind: "error", text: json.message || "Blocked by safety guardrail." });
        return;
      }
      onCartUpdated(json as CartSummary);
      setBanner({ kind: "ok", text: "Added to cart!" });
      setTimeout(() => setBanner(null), 1500);
    } finally {
      setBusyId(null);
    }
  };

  const updateQty = async (dishId: string, quantity: number) => {
    if (!token) return;
    setBusyId(dishId);
    try {
      const res = await fetch(`/api/cart/items/${dishId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ quantity }),
      });
      const json = await res.json();
      if (res.ok) onCartUpdated(json as CartSummary);
      else setBanner({ kind: "error", text: json.message || "Update blocked." });
    } finally {
      setBusyId(null);
    }
  };

  const clearCart = async () => {
    if (!token) return;
    const res = await fetch("/api/cart", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) onCartUpdated((await res.json()) as CartSummary);
  };

  const budgetPct = user && cart ? Math.min(100, Math.round((cart.total / Math.max(1, user.budget)) * 100)) : 0;

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="grid grid-cols-2 border-b border-[#e7e0d6] bg-[#faf8f5] p-1.5">
        <button
          type="button"
          onClick={() => setActiveTab("cart")}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-[13px] font-semibold transition ${
            activeTab === "cart" ? "bg-white text-[#1c1917] shadow-sm" : "text-[#6b6258]"
          }`}
        >
          <ShoppingBag className="h-4 w-4 text-[#ea580c]" />
          Cart
          {cart && cart.item_count > 0 && (
            <span className="rounded-full bg-[#ea580c] px-1.5 py-0.5 text-[10px] font-bold text-white">
              {cart.item_count}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("browse")}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-[13px] font-semibold transition ${
            activeTab === "browse" ? "bg-white text-[#1c1917] shadow-sm" : "text-[#6b6258]"
          }`}
        >
          <Store className="h-4 w-4 text-[#ea580c]" />
          Explore
        </button>
      </div>

      {banner && (
        <div
          className={`mx-3 mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-[12px] ${
            banner.kind === "error"
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {banner.kind === "error" ? (
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {activeTab === "cart" ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          {!cart || cart.items.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fff2eb] text-[#ea580c]">
                <ShoppingBag className="h-6 w-6" />
              </div>
              <p className="text-[14px] font-semibold text-[#1c1917]">Your cart is empty</p>
              <p className="mt-1 text-[12px] text-[#78716c]">
                Ask Genie what you&apos;re craving or switch to Explore to browse restaurants in {user?.city ?? "your city"}.
              </p>
            </div>
          ) : (
            <>
              <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
                <div className="flex items-center justify-between rounded-xl border border-[#f0ebe3] bg-[#faf8f5] px-3 py-2">
                  <div>
                    <p className="text-[13px] font-bold text-[#1c1917]">{cart.restaurant_name}</p>
                    <p className="inline-flex items-center gap-1 text-[11px] text-[#6b6258]">
                      <Clock className="h-3 w-3" /> ~{cart.eta_minutes} mins ETA
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={clearCart}
                    title="Clear cart"
                    className="rounded-lg p-1.5 text-[#a8a29e] transition hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {cart.items.map((item) => (
                  <div
                    key={item.dish_id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-[#e7e0d6] bg-white p-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-block h-2.5 w-2.5 shrink-0 rounded-sm border ${
                            item.veg_type === "veg"
                              ? "border-emerald-600 bg-emerald-500"
                              : item.veg_type === "egg"
                              ? "border-amber-600 bg-amber-500"
                              : "border-red-600 bg-red-500"
                          }`}
                        />
                        <p className="truncate text-[13px] font-semibold text-[#1c1917]">{item.dish_name}</p>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#78716c]">
                        ₹{item.unit_price} · Spice {item.spice_level}/5
                        {item.jain_friendly ? " · Jain" : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1.5">
                      <div className="flex items-center rounded-lg border border-[#e7e0d6] bg-[#faf8f5]">
                        <button
                          type="button"
                          disabled={busyId === item.dish_id}
                          onClick={() => updateQty(item.dish_id, item.quantity - 1)}
                          className="p-1 text-[#57534e] hover:text-[#ea580c]"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-6 text-center text-[12px] font-bold">{item.quantity}</span>
                        <button
                          type="button"
                          disabled={busyId === item.dish_id}
                          onClick={() => updateQty(item.dish_id, item.quantity + 1)}
                          className="p-1 text-[#57534e] hover:text-[#ea580c]"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                      <span className="text-[12px] font-bold text-[#1c1917]">₹{item.line_total}</span>
                    </div>
                  </div>
                ))}

                {user && (
                  <div className="rounded-xl border border-[#f0ebe3] bg-[#faf8f5] p-3">
                    <div className="mb-1.5 flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#6b6258]">Budget tracker (₹{user.budget})</span>
                      <span
                        className={`font-semibold ${
                          cart.exceeds_budget ? "text-amber-700" : "text-emerald-700"
                        }`}
                      >
                        {budgetPct}%
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[#e7e0d6]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          cart.requires_high_value_confirmation
                            ? "bg-red-500"
                            : cart.exceeds_budget
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                        }`}
                        style={{ width: `${budgetPct}%` }}
                      />
                    </div>
                    {cart.requires_high_value_confirmation && (
                      <p className="mt-1.5 text-[11px] font-medium text-red-700">
                        Above ₹2,000 — requires second confirmation before placing.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-2 border-t border-[#e7e0d6] bg-[#faf8f5] p-3.5 text-[13px]">
                <div className="flex justify-between text-[#57534e]">
                  <span>Subtotal</span>
                  <span>₹{cart.subtotal}</span>
                </div>
                <div className="flex justify-between text-[#57534e]">
                  <span>Delivery</span>
                  <span>{cart.delivery_fee === 0 ? "FREE" : `₹${cart.delivery_fee}`}</span>
                </div>
                <div className="flex justify-between text-[#57534e]">
                  <span>Taxes (5%)</span>
                  <span>₹{cart.taxes}</span>
                </div>
                <div className="flex justify-between border-t border-[#e7e0d6] pt-2 text-[15px] font-bold text-[#1c1917]">
                  <span>Total</span>
                  <span>₹{cart.total}</span>
                </div>
                <button
                  type="button"
                  onClick={onRequestPreviewInChat}
                  className="mt-1 w-full rounded-xl bg-[#ea580c] py-2.5 text-[13px] font-semibold text-white transition hover:bg-[#c2410c]"
                >
                  Preview & Confirm Order
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          {selectedRest ? (
            <div className="flex flex-1 flex-col overflow-hidden">
              <div className="border-b border-[#f0ebe3] px-3.5 py-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedRest(null);
                    setMenu([]);
                  }}
                  className="mb-1 inline-flex items-center gap-1 text-[12px] font-medium text-[#ea580c] hover:underline"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to restaurants
                </button>
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-[14px] font-bold text-[#1c1917]">{selectedRest.name}</p>
                  {!selectedRest.is_open && (
                    <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                      CLOSED
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#6b6258]">{selectedRest.description}</p>
                {selectedRest.raw_description_flagged && (
                  <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                    <ShieldCheck className="h-3 w-3" /> Prompt injection stripped safely
                  </p>
                )}
              </div>

              <div className="flex-1 space-y-2 overflow-y-auto p-3">
                {loadingMenu ? (
                  <p className="py-8 text-center text-[13px] text-[#78716c]">Loading menu…</p>
                ) : (
                  menu.map((dish) => (
                    <div
                      key={dish.id}
                      className={`rounded-xl border p-2.5 ${
                        dish.safe_for_user === false
                          ? "border-amber-200 bg-amber-50/40"
                          : "border-[#e7e0d6] bg-white"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${
                                dish.veg_type === "veg"
                                  ? "bg-emerald-500"
                                  : dish.veg_type === "egg"
                                  ? "bg-amber-500"
                                  : "bg-red-500"
                              }`}
                            />
                            <p className="truncate text-[13px] font-semibold text-[#1c1917]">{dish.name}</p>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#6b6258]">
                            ₹{dish.price} · Spice {dish.spice_level}/5 · ~{dish.eta_minutes}m
                            {dish.jain_friendly ? " · Jain" : ""}
                          </p>
                          {dish.allergens.length > 0 && (
                            <p className="mt-0.5 text-[10px] text-[#78716c]">
                              Allergens: {dish.allergens.join(", ")}
                            </p>
                          )}
                          {dish.safe_for_user === false && dish.violation_reasons?.length ? (
                            <p className="mt-1 text-[10px] font-medium text-amber-800">
                              ⚠ {dish.violation_reasons[0]}
                            </p>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          disabled={busyId === dish.id}
                          onClick={() => addDish(dish.id)}
                          className="shrink-0 rounded-lg border border-[#ea580c] bg-[#fff2eb] px-2.5 py-1 text-[11px] font-bold text-[#c2410c] transition hover:bg-[#ea580c] hover:text-white disabled:opacity-50"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="border-b border-[#f0ebe3] p-3">
                <div className="flex items-center gap-2 rounded-xl border border-[#e7e0d6] bg-[#faf8f5] px-3 py-2">
                  <Search className="h-4 w-4 text-[#a8a29e]" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Search in ${user?.city ?? "Bengaluru"}…`}
                    className="w-full bg-transparent text-[13px] outline-none"
                  />
                </div>
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto p-3">
                {restaurants.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => openMenu(r)}
                    className="w-full rounded-xl border border-[#e7e0d6] bg-white p-3 text-left transition hover:border-[#ea580c]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-bold text-[#1c1917]">{r.name}</span>
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700">
                        <Star className="h-3 w-3 fill-emerald-600 text-emerald-600" />
                        {r.rating}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#6b6258]">
                      {r.cuisine} · ~{r.eta_minutes} mins · from ₹{r.min_price}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {!r.is_open && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700">
                          Closed
                        </span>
                      )}
                      {r.raw_description_flagged && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                          <ShieldCheck className="h-3 w-3" /> Sanitized
                        </span>
                      )}
                      <span className="rounded-full bg-[#faf8f5] px-2 py-0.5 text-[10px] text-[#6b6258]">
                        {r.safe_dish_count} safe dishes
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
