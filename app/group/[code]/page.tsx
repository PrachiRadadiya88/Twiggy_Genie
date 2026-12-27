"use client";

import React, { use, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Plus, ShieldCheck, Users } from "lucide-react";
import { DishWithSafety, GroupOrder, SanitizedRestaurant } from "@/lib/types";

export default function GroupOrderPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [hostName, setHostName] = useState("");
  const [hostDiet, setHostDiet] = useState("veg");
  const [hostAllergens, setHostAllergens] = useState<string[]>([]);
  const [subtotal, setSubtotal] = useState(0);
  const [participant, setParticipant] = useState("");
  const [restaurants, setRestaurants] = useState<SanitizedRestaurant[]>([]);
  const [selectedRestId, setSelectedRestId] = useState<string | null>(null);
  const [dishes, setDishes] = useState<DishWithSafety[]>([]);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const loadGroup = async () => {
    const res = await fetch(`/api/group/${encodeURIComponent(code)}`);
    if (!res.ok) return;
    const json = await res.json();
    setGroup(json.group);
    setHostName(json.host_name);
    setHostDiet(json.host_diet);
    setHostAllergens(json.host_allergens ?? []);
    setSubtotal(json.subtotal ?? 0);
    if (json.group?.restaurantId) {
      setSelectedRestId(json.group.restaurantId);
    }
    if (json.group?.city) {
      const rRes = await fetch(`/api/restaurants?city=${encodeURIComponent(json.group.city)}&open_only=true&limit=12`);
      const rJson = await rRes.json();
      setRestaurants(rJson.restaurants ?? []);
    }
  };

  useEffect(() => {
    loadGroup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  useEffect(() => {
    if (!selectedRestId) return;
    fetch(`/api/restaurants/${selectedRestId}/menu`)
      .then((r) => r.json())
      .then((j) => setDishes(j.dishes ?? []))
      .catch(() => {});
  }, [selectedRestId]);

  const addItem = async (dishId: string) => {
    if (!participant.trim()) {
      setMessage({ kind: "err", text: "Enter your name first so your friends know who ordered what!" });
      return;
    }
    setMessage(null);
    const res = await fetch(`/api/group/${encodeURIComponent(code)}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ participant_name: participant.trim(), dish_id: dishId, quantity: 1 }),
    });
    const json = await res.json();
    if (!res.ok) {
      setMessage({ kind: "err", text: json.message || "Blocked by host safety rules." });
      return;
    }
    setMessage({ kind: "ok", text: "Added to the group cart!" });
    loadGroup();
  };

  return (
    <div className="min-h-screen bg-[#faf8f5] px-4 py-6">
      <div className="mx-auto max-w-4xl">
        <Link
          href="/"
          className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#ea580c] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Twiggy Genie
        </Link>

        {!group ? (
          <div className="rounded-2xl border border-[#e7e0d6] bg-white p-8 text-center text-[#78716c]">
            Loading group order <span className="font-mono font-bold">{code}</span>…
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-3">
            <div className="space-y-4 md:col-span-2">
              <div className="rounded-2xl border border-[#e7e0d6] bg-white p-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Users className="h-5 w-5 text-[#ea580c]" />
                      <h1 className="text-[20px] font-extrabold text-[#1c1917]">{group.title}</h1>
                    </div>
                    <p className="mt-1 text-[13px] text-[#6b6258]">
                      Hosted by <strong>{hostName}</strong> · {group.city} · Code{" "}
                      <span className="font-mono font-bold">{group.code}</span>
                    </p>
                  </div>
                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700">
                    {group.status}
                  </span>
                </div>

                <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#faf8f5] px-3 py-1 text-[11px] font-medium text-[#57534e]">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  Host guardrails active: <span className="capitalize">{hostDiet}</span>
                  {hostAllergens.length ? ` · No ${hostAllergens.join(", ")}` : ""}
                </div>

                <div className="mt-4">
                  <label className="mb-1 block text-[12px] font-semibold text-[#57534e]">Your name</label>
                  <input
                    type="text"
                    value={participant}
                    onChange={(e) => setParticipant(e.target.value)}
                    placeholder="e.g. Rohan"
                    className="w-full rounded-xl border border-[#e7e0d6] px-3 py-2 text-[14px] outline-none focus:border-[#ea580c]"
                  />
                </div>

                {message && (
                  <div
                    className={`mt-3 rounded-xl border px-3 py-2 text-[12px] ${
                      message.kind === "err"
                        ? "border-amber-200 bg-amber-50 text-amber-900"
                        : "border-emerald-200 bg-emerald-50 text-emerald-800"
                    }`}
                  >
                    {message.text}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-[#e7e0d6] bg-white p-5">
                <h2 className="mb-3 text-[15px] font-bold text-[#1c1917]">
                  {group.restaurantId ? "Add dishes from the locked restaurant" : "Pick a restaurant to start"}
                </h2>
                {!group.restaurantId && (
                  <div className="mb-4 flex flex-wrap gap-2">
                    {restaurants.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setSelectedRestId(r.id)}
                        className={`rounded-xl border px-3 py-1.5 text-[12px] font-semibold transition ${
                          selectedRestId === r.id
                            ? "border-[#ea580c] bg-[#fff2eb] text-[#c2410c]"
                            : "border-[#e7e0d6] text-[#44403c] hover:bg-[#faf8f5]"
                        }`}
                      >
                        {r.name}
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid gap-2 sm:grid-cols-2">
                  {dishes.slice(0, 12).map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-2 rounded-xl border border-[#e7e0d6] p-3">
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold text-[#1c1917]">{d.name}</p>
                        <p className="text-[11px] text-[#6b6258]">
                          ₹{d.price} · {d.veg_type}
                          {d.allergens.length ? ` · ${d.allergens.join(", ")}` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => addItem(d.id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#ea580c] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#c2410c]"
                      >
                        <Plus className="h-3.5 w-3.5" /> Add
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#e7e0d6] bg-white p-5">
              <h2 className="mb-3 text-[15px] font-bold text-[#1c1917]">Group Basket ({group.items.length})</h2>
              {group.items.length === 0 ? (
                <p className="text-[13px] text-[#78716c]">No items added yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {group.items.map((item) => (
                    <div key={item.id} className="rounded-xl border border-[#f0ebe3] bg-[#faf8f5] p-2.5 text-[12px]">
                      <div className="flex justify-between font-semibold text-[#1c1917]">
                        <span>{item.dish_name}</span>
                        <span>₹{item.unit_price * item.quantity}</span>
                      </div>
                      <p className="text-[#6b6258]">Added by {item.participant_name}</p>
                    </div>
                  ))}
                  <div className="border-t border-[#e7e0d6] pt-2.5 text-[14px] font-bold text-[#1c1917]">
                    Subtotal: ₹{subtotal}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
