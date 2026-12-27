"use client";

import React, { useState } from "react";
import { ShieldCheck, X } from "lucide-react";
import { Diet, KNOWN_ALLERGENS, PublicUser, SUPPORTED_CITIES } from "@/lib/types";

export function AuthProfileModal({
  mode: initialMode,
  user,
  token,
  onClose,
  onAuthenticated,
  onLogout,
}: {
  mode: "auth" | "profile";
  user: PublicUser | null;
  token: string | null;
  onClose: () => void;
  onAuthenticated: (user: PublicUser, token: string) => void;
  onLogout: () => void;
}) {
  const [tab, setTab] = useState<"login" | "signup">(initialMode === "auth" ? "login" : "login");
  const [email, setEmail] = useState("demo@twiggy.app");
  const [password, setPassword] = useState("twiggy123");
  const [name, setName] = useState(user?.name ?? "");
  const [city, setCity] = useState(user?.city ?? "Bengaluru");
  const [address, setAddress] = useState(user?.address ?? "");
  const [diet, setDiet] = useState<Diet>(user?.diet ?? "veg");
  const [allergens, setAllergens] = useState<string[]>(user?.allergens ?? []);
  const [budget, setBudget] = useState<number>(user?.budget ?? 500);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message || "Sign in failed");
        return;
      }
      onAuthenticated(json.user, json.token);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, name, city, address: address || undefined, diet, allergens, budget }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message || "Sign up failed");
        return;
      }
      onAuthenticated(json.user, json.token);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name, city, address, diet, allergens, budget }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message || "Could not save profile");
        return;
      }
      onAuthenticated(json.user, json.token);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const isProfile = initialMode === "profile" && user;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#e7e0d6] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#f0ebe3] px-5 py-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#ea580c]" />
            <h2 className="text-[16px] font-bold text-[#1c1917]">
              {isProfile ? "Taste & Safety Profile" : tab === "login" ? "Sign in to Twiggy" : "Create Twiggy Account"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#78716c] hover:bg-[#f4f0ea]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[80vh] overflow-y-auto px-5 py-4">
          {!isProfile && (
            <div className="mb-4 grid grid-cols-2 rounded-xl bg-[#f4f0ea] p-1">
              <button
                type="button"
                onClick={() => {
                  setTab("login");
                  setError("");
                }}
                className={`rounded-lg py-1.5 text-[13px] font-semibold transition ${
                  tab === "login" ? "bg-white text-[#1c1917] shadow-sm" : "text-[#6b6258]"
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab("signup");
                  setEmail("");
                  setPassword("");
                  setError("");
                }}
                className={`rounded-lg py-1.5 text-[13px] font-semibold transition ${
                  tab === "signup" ? "bg-white text-[#1c1917] shadow-sm" : "text-[#6b6258]"
                }`}
              >
                Sign Up
              </button>
            </div>
          )}

          {error && (
            <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
              {error}
            </div>
          )}

          {!isProfile && tab === "login" && (
            <form onSubmit={handleLogin} className="space-y-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#57534e]">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-xl border border-[#e7e0d6] px-3 py-2 text-[14px] outline-none focus:border-[#ea580c]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#57534e]">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-[#e7e0d6] px-3 py-2 text-[14px] outline-none focus:border-[#ea580c]"
                />
              </div>
              <p className="rounded-lg bg-[#faf8f5] px-3 py-2 text-[12px] text-[#6b6258]">
                Demo account pre-filled: <span className="font-mono font-medium">demo@twiggy.app</span> /{" "}
                <span className="font-mono font-medium">twiggy123</span> (Veg, Peanut allergy, Bengaluru)
              </p>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-[#ea580c] py-2.5 text-[14px] font-semibold text-white transition hover:bg-[#c2410c] disabled:opacity-60"
              >
                {busy ? "Signing in…" : "Sign In"}
              </button>
            </form>
          )}

          {(isProfile || tab === "signup") && (
            <form onSubmit={isProfile ? handleSaveProfile : handleSignup} className="space-y-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#57534e]">Full name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Priya Nair"
                  className="w-full rounded-xl border border-[#e7e0d6] px-3 py-2 text-[14px] outline-none focus:border-[#ea580c]"
                />
              </div>

              {!isProfile && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[#57534e]">Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full rounded-xl border border-[#e7e0d6] px-3 py-2 text-[14px] outline-none focus:border-[#ea580c]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-medium text-[#57534e]">Password</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-xl border border-[#e7e0d6] px-3 py-2 text-[14px] outline-none focus:border-[#ea580c]"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[#57534e]">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-xl border border-[#e7e0d6] bg-white px-3 py-2 text-[14px] outline-none focus:border-[#ea580c]"
                  >
                    {SUPPORTED_CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[#57534e]">Default budget (₹)</label>
                  <input
                    type="number"
                    min={100}
                    max={50000}
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value))}
                    className="w-full rounded-xl border border-[#e7e0d6] px-3 py-2 text-[14px] outline-none focus:border-[#ea580c]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[12px] font-medium text-[#57534e]">Delivery address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Leave blank for city center default"
                  className="w-full rounded-xl border border-[#e7e0d6] px-3 py-2 text-[14px] outline-none focus:border-[#ea580c]"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[#57534e]">
                  Diet guardrail (enforced in code)
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(["veg", "jain", "eggetarian", "nonveg"] as Diet[]).map((d) => (
                    <button
                      type="button"
                      key={d}
                      onClick={() => setDiet(d)}
                      className={`rounded-xl border py-1.5 text-[12px] font-semibold capitalize transition ${
                        diet === d
                          ? "border-[#059669] bg-emerald-50 text-emerald-800"
                          : "border-[#e7e0d6] text-[#6b6258] hover:bg-[#faf8f5]"
                      }`}
                    >
                      {d === "eggetarian" ? "Egg" : d === "nonveg" ? "Non-veg" : d}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[#57534e]">
                  Blocked allergens (never added to cart)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {KNOWN_ALLERGENS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        type="button"
                        key={a}
                        onClick={() => toggleAllergen(a)}
                        className={`rounded-full border px-2.5 py-1 text-[12px] font-medium transition ${
                          active
                            ? "border-red-300 bg-red-50 text-red-700"
                            : "border-[#e7e0d6] text-[#6b6258] hover:bg-[#faf8f5]"
                        }`}
                      >
                        {a.replace("_", " ")}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 rounded-xl bg-[#ea580c] py-2.5 text-[14px] font-semibold text-white transition hover:bg-[#c2410c] disabled:opacity-60"
                >
                  {busy ? "Saving…" : isProfile ? "Save Safety Profile" : "Create Account"}
                </button>
                {isProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      onLogout();
                      onClose();
                    }}
                    className="rounded-xl border border-[#e7e0d6] px-4 py-2.5 text-[13px] font-medium text-[#57534e] hover:bg-[#faf8f5]"
                  >
                    Sign Out
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
