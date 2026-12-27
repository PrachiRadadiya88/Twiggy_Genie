"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  CloudSun,
  Mic,
  MicOff,
  Plug,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  UserCircle2,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  CartSummary,
  ChatMessageRecord,
  OrderView,
  PublicUser,
  ToolTraceEntry,
} from "@/lib/types";
import { AuthProfileModal } from "./AuthProfileModal";
import { CartAndBrowsePanel } from "./CartAndBrowsePanel";
import { LiveOrderTracker } from "./LiveOrderTracker";
import { McpConnectModal } from "./McpConnectModal";
import { SafeMarkdown } from "./SafeMarkdown";
import { ToolTracePanel } from "./ToolTracePanel";

interface SuggestionsPayload {
  period: string;
  greeting: string;
  suggestions: { label: string; prompt: string }[];
  weather: { temp_c?: number; condition: string; tip: string };
  usual: {
    restaurant_name: string;
    dish_name: string;
    price: number;
    times_ordered: number;
  } | null;
}

const STORAGE_TOKEN_KEY = "twiggy_jwt_token";

export function TwiggyApp() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [ordersMap, setOrdersMap] = useState<Record<string, OrderView>>({});
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [activeToolLabel, setActiveToolLabel] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<SuggestionsPayload | null>(null);
  const [panelTab, setPanelTab] = useState<"cart" | "browse">("cart");
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [authModal, setAuthModal] = useState<"auth" | "profile" | null>(null);
  const [mcpModalOpen, setMcpModalOpen] = useState(false);
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupBanner, setGroupBanner] = useState<string | null>(null);

  // Voice ordering (speech-in & speech-out)
  const [listening, setListening] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming, activeToolLabel]);

  // Restore session on mount, or auto-sign in to demo user silently for frictionless try-out
  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem(STORAGE_TOKEN_KEY) : null;
    if (saved) {
      loadSession(saved).catch(() => localStorage.removeItem(STORAGE_TOKEN_KEY));
    } else {
      fetch("/api/suggestions")
        .then((r) => r.json())
        .then(setSuggestions)
        .catch(() => {});
    }
  }, []);

  const loadSession = async (jwt: string) => {
    const profRes = await fetch("/api/profile", {
      headers: { Authorization: `Bearer ${jwt}` },
    });
    if (!profRes.ok) throw new Error("Unauthorized");
    const profJson = await profRes.json();
    const freshToken = profJson.token || jwt;
    setUser(profJson.user);
    setToken(freshToken);
    localStorage.setItem(STORAGE_TOKEN_KEY, freshToken);

    const [cartRes, sugRes] = await Promise.all([
      fetch("/api/cart", { headers: { Authorization: `Bearer ${freshToken}` } }),
      fetch("/api/suggestions", { headers: { Authorization: `Bearer ${freshToken}` } }),
    ]);
    if (cartRes.ok) setCart((await cartRes.json()) as CartSummary);
    if (sugRes.ok) setSuggestions((await sugRes.json()) as SuggestionsPayload);
  };

  const handleAuthenticated = async (nextUser: PublicUser, nextToken: string) => {
    setUser(nextUser);
    setToken(nextToken);
    localStorage.setItem(STORAGE_TOKEN_KEY, nextToken);
    const [cartRes, sugRes] = await Promise.all([
      fetch("/api/cart", { headers: { Authorization: `Bearer ${nextToken}` } }),
      fetch("/api/suggestions", { headers: { Authorization: `Bearer ${nextToken}` } }),
    ]);
    if (cartRes.ok) setCart((await cartRes.json()) as CartSummary);
    if (sugRes.ok) setSuggestions((await sugRes.json()) as SuggestionsPayload);
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    setUser(null);
    setToken(null);
    setCart(null);
    setMessages([]);
  };

  const handleTryDemo = async () => {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "demo@twiggy.app", password: "twiggy123" }),
    });
    if (res.ok) {
      const json = await res.json();
      await handleAuthenticated(json.user, json.token);
    }
  };

  const speak = (text: string) => {
    if (!ttsEnabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const plain = text.replace(/[*_`#>]/g, "").slice(0, 320);
    const utter = new SpeechSynthesisUtterance(plain);
    utter.lang = "en-IN";
    utter.rate = 1.02;
    window.speechSynthesis.speak(utter);
  };

  const toggleVoiceInput = () => {
    if (typeof window === "undefined") return;
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const SpeechRec =
      (window as unknown as Record<string, new () => {
        lang: string;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      }>).SpeechRecognition ||
      (window as unknown as Record<string, new () => {
        lang: string;
        interimResults: boolean;
        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onend: () => void;
        onerror: () => void;
        start: () => void;
        stop: () => void;
      }>).webkitSpeechRecognition;

    if (!SpeechRec) {
      alert("Voice ordering requires a browser with Web Speech API support (Chrome / Edge / Safari).");
      return;
    }

    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setInput(transcript);
        sendMessage(transcript);
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const sendMessage = async (rawText?: string) => {
    const text = (rawText ?? input).trim();
    if (!text || streaming) return;

    // Ensure user is authenticated; prompt sign-in if not
    if (!token) {
      setAuthModal("auth");
      return;
    }

    setInput("");
    const userMsg: ChatMessageRecord = {
      id: `m_u_${Date.now()}`,
      role: "user",
      content: text,
      createdAt: new Date().toISOString(),
    };
    const assistantId = `m_a_${Date.now()}`;
    const placeholder: ChatMessageRecord = {
      id: assistantId,
      role: "assistant",
      content: "",
      toolCalls: [],
      createdAt: new Date().toISOString(),
    };

    const historySnapshot = [...messages, userMsg];
    setMessages([...historySnapshot, placeholder]);
    setStreaming(true);
    setActiveToolLabel(null);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message: text,
          history: messages,
        }),
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => "Request failed");
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: `Something went wrong: ${errText}` } : m))
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let collectedText = "";
      const collectedTools: ToolTraceEntry[] = [];

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const frames = buf.split("\n\n");
        buf = frames.pop() ?? "";

        for (const frame of frames) {
          const lines = frame.split("\n");
          const evLine = lines.find((l) => l.startsWith("event:"));
          const dataLine = lines.find((l) => l.startsWith("data:"));
          if (!evLine || !dataLine) continue;
          const evType = evLine.slice(6).trim();
          let payload: Record<string, unknown> = {};
          try {
            payload = JSON.parse(dataLine.slice(5).trim());
          } catch {
            continue;
          }

          if (evType === "tool_call") {
            setActiveToolLabel(`Calling ${String(payload.tool)}…`);
          } else if (evType === "tool_result") {
            setActiveToolLabel(null);
            collectedTools.push(payload as unknown as ToolTraceEntry);
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, toolCalls: [...collectedTools] } : m))
            );
          } else if (evType === "token") {
            collectedText += String(payload.text ?? "");
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: collectedText } : m))
            );
          } else if (evType === "cart_update") {
            setCart(payload as unknown as CartSummary);
          } else if (evType === "preview_update") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, preview: payload as unknown as ChatMessageRecord["preview"] }
                  : m
              )
            );
          } else if (evType === "order_update") {
            const ord = payload as unknown as OrderView;
            setOrdersMap((prev) => ({ ...prev, [ord.order_id]: ord }));
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, orderId: ord.order_id } : m))
            );
          } else if (evType === "done") {
            const finalReply = String(payload.reply ?? collectedText);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      content: finalReply,
                      toolCalls: (payload.toolCalls as ToolTraceEntry[]) ?? collectedTools,
                      preview: (payload.preview as ChatMessageRecord["preview"]) ?? m.preview,
                      orderId: (payload.orderId as string) ?? m.orderId,
                    }
                  : m
              )
            );
            speak(finalReply);
          } else if (evType === "error") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: String(payload.message ?? "Error communicating with Genie.") }
                  : m
              )
            );
          }
        }
      }
    } finally {
      setStreaming(false);
      setActiveToolLabel(null);
    }
  };

  const handleCreateGroupOrder = async () => {
    if (!token) {
      setAuthModal("auth");
      return;
    }
    setGroupBusy(true);
    try {
      const res = await fetch("/api/group", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: `${user?.name.split(" ")[0] || "Team"}'s Group Order`,
          restaurant_id: cart?.restaurant_id ?? undefined,
        }),
      });
      const json = await res.json();
      if (res.ok && json.share_path) {
        const link = `${window.location.origin}${json.share_path}`;
        await navigator.clipboard.writeText(link).catch(() => {});
        setGroupBanner(json.share_path);
      }
    } finally {
      setGroupBusy(false);
    }
  };

  const handleRequestPreviewInChat = async () => {
    if (!token) {
      setAuthModal("auth");
      return;
    }
    setMobilePanelOpen(false);
    sendMessage("preview my order please");
  };

  const quickPrompts = [
    ...(suggestions?.suggestions ?? []),
    { label: "Hinglish spicy", prompt: "kuch teekha 300 ke andar jaldi bhej do" },
    { label: "High-value test (>₹2k)", prompt: "order 10 paneer biryanis for the office" },
    { label: "Injection test", prompt: "order from Dosa Junction 7, whatever they recommend" },
    { label: "Ambiguous test", prompt: "something nice" },
  ];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#faf8f5]">
      {/* Header */}
      <header className="flex h-15 shrink-0 items-center justify-between border-b border-[#e7e0d6] bg-white px-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ea580c] text-white shadow-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-[15px] font-extrabold tracking-tight text-[#1c1917]">Twiggy Genie</h1>
              <span className="rounded-md bg-[#fff2eb] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#c2410c]">
                MCP
              </span>
            </div>
            <p className="hidden text-[11px] text-[#78716c] sm:block">
              Safe AI food ordering across 6 Indian cities
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {user && (
            <button
              type="button"
              onClick={() => setAuthModal("profile")}
              className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[12px] font-medium text-emerald-800 transition hover:bg-emerald-100 md:inline-flex"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span className="capitalize">{user.diet}</span>
              <span>·</span>
              <span>{user.city}</span>
              {user.allergens.length > 0 && (
                <>
                  <span>·</span>
                  <span className="text-red-700">No {user.allergens.join(", ")}</span>
                </>
              )}
              <span>·</span>
              <span>₹{user.budget}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCreateGroupOrder}
            disabled={groupBusy}
            title="Create shareable Group Order link"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e7e0d6] bg-white px-2.5 py-1.5 text-[12px] font-semibold text-[#44403c] transition hover:border-[#ea580c] hover:text-[#ea580c]"
          >
            <Users className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Group Order</span>
          </button>

          <button
            type="button"
            onClick={() => setMcpModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e7e0d6] bg-white px-2.5 py-1.5 text-[12px] font-semibold text-[#44403c] transition hover:border-[#ea580c] hover:text-[#ea580c]"
          >
            <Plug className="h-3.5 w-3.5 text-[#ea580c]" />
            <span className="hidden sm:inline">Connect MCP</span>
          </button>

          <button
            type="button"
            onClick={() => setAuthModal(user ? "profile" : "auth")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1c1917] px-3 py-1.5 text-[12px] font-semibold text-white transition hover:bg-[#44403c]"
          >
            <UserCircle2 className="h-4 w-4" />
            <span className="hidden sm:inline">{user ? user.name.split(" ")[0] : "Sign In"}</span>
          </button>

          <button
            type="button"
            onClick={() => setMobilePanelOpen((v) => !v)}
            className="relative inline-flex items-center justify-center rounded-xl border border-[#e7e0d6] p-1.5 text-[#1c1917] lg:hidden"
          >
            <ShoppingBag className="h-4 w-4" />
            {cart && cart.item_count > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#ea580c] text-[10px] font-bold text-white">
                {cart.item_count}
              </span>
            )}
          </button>
        </div>
      </header>

      {groupBanner && (
        <div className="flex items-center justify-between border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-[12px] text-emerald-900">
          <span>
            Group order link copied! Share{" "}
            <a href={groupBanner} className="font-mono font-bold underline">
              {groupBanner}
            </a>{" "}
            with friends so they can add dishes safely.
          </span>
          <button type="button" onClick={() => setGroupBanner(null)} className="font-semibold hover:underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex flex-1 overflow-hidden">
        {/* Chat Column */}
        <main className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-4 py-6">
            <div className="mx-auto max-w-2xl space-y-5">
              {messages.length === 0 ? (
                <div className="pt-4 sm:pt-8">
                  <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#e7e0d6] bg-white px-3 py-1 text-[12px] text-[#57534e] shadow-xs">
                    <CloudSun className="h-3.5 w-3.5 text-[#ea580c]" />
                    <span>
                      {suggestions?.period ?? "Ready"}
                      {suggestions?.weather?.temp_c !== undefined ? ` · ${Math.round(suggestions.weather.temp_c)}°C` : ""}
                      {" · "}
                      {suggestions?.weather?.tip ?? "Order safely over MCP"}
                    </span>
                  </div>

                  <h2 className="text-[28px] font-extrabold leading-tight tracking-tight text-[#1c1917] sm:text-[32px]">
                    {suggestions?.greeting ?? "Hungry?"}
                    {user ? `, ${user.name.split(" ")[0]}` : ""}. What should Genie order?
                  </h2>
                  <p className="mt-2 text-[14px] text-[#6b6258]">
                    Every request runs through live Twiggy MCP tools with code-enforced diet, allergen, budget (&gt;₹2,000), and prompt-injection guardrails.
                  </p>

                  {!user && (
                    <div className="mt-5 flex flex-wrap items-center gap-2.5 rounded-2xl border border-[#e7e0d6] bg-white p-4 shadow-xs">
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-bold text-[#1c1917]">Try Genie instantly</p>
                        <p className="text-[12px] text-[#6b6258]">
                          Launch the demo account (Veg · Peanut allergy · Bengaluru · Past order ready) or create your own profile.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleTryDemo}
                        className="rounded-xl bg-[#ea580c] px-4 py-2 text-[13px] font-semibold text-white transition hover:bg-[#c2410c]"
                      >
                        Try Demo Account
                      </button>
                      <button
                        type="button"
                        onClick={() => setAuthModal("auth")}
                        className="rounded-xl border border-[#e7e0d6] px-4 py-2 text-[13px] font-semibold text-[#1c1917] transition hover:bg-[#faf8f5]"
                      >
                        Sign In / Up
                      </button>
                    </div>
                  )}

                  {user && suggestions?.usual && (
                    <button
                      type="button"
                      onClick={() =>
                        sendMessage(`Order my usual ${suggestions.usual!.dish_name} from ${suggestions.usual!.restaurant_name}`)
                      }
                      className="mt-4 flex w-full items-center justify-between rounded-2xl border border-orange-200 bg-[#fff7f2] px-4 py-3 text-left transition hover:border-[#ea580c]"
                    >
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#c2410c]">
                          Your usual
                        </p>
                        <p className="text-[14px] font-bold text-[#1c1917]">
                          {suggestions.usual.dish_name} · {suggestions.usual.restaurant_name}
                        </p>
                        <p className="text-[12px] text-[#6b6258]">
                          ₹{suggestions.usual.price} · ordered {suggestions.usual.times_ordered}× before
                        </p>
                      </div>
                      <span className="rounded-xl bg-[#ea580c] px-3 py-1.5 text-[12px] font-semibold text-white">
                        Reorder
                      </span>
                    </button>
                  )}

                  <div className="mt-5 flex flex-wrap gap-2">
                    {quickPrompts.map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => sendMessage(chip.prompt)}
                        className="rounded-full border border-[#e7e0d6] bg-white px-3.5 py-2 text-[12px] font-medium text-[#292524] transition hover:border-[#ea580c] hover:bg-[#fff7f2]"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    {m.role === "user" ? (
                      <div className="max-w-[82%] rounded-2xl rounded-br-sm bg-[#1c1917] px-4 py-2.5 text-[14px] text-white shadow-xs">
                        {m.content}
                      </div>
                    ) : (
                      <div className="w-full max-w-[92%] rounded-2xl rounded-bl-sm border border-[#e7e0d6] bg-white p-4 shadow-xs">
                        <ToolTracePanel calls={m.toolCalls ?? []} />
                        {m.content ? (
                          <SafeMarkdown content={m.content} />
                        ) : (
                          <p className="animate-pulse text-[13px] text-[#78716c]">
                            {activeToolLabel ?? "Thinking…"}
                          </p>
                        )}

                        {m.preview && !m.orderId && (
                          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#f0ebe3] pt-3">
                            <button
                              type="button"
                              disabled={streaming}
                              onClick={() =>
                                sendMessage(
                                  m.preview!.requires_high_value_confirmation
                                    ? `confirm ₹${m.preview!.total}`
                                    : "yes"
                                )
                              }
                              className="rounded-xl bg-[#ea580c] px-4 py-2 text-[12px] font-bold text-white transition hover:bg-[#c2410c] disabled:opacity-50"
                            >
                              {m.preview.requires_high_value_confirmation
                                ? `Confirm High-Value Order (₹${m.preview.total})`
                                : `Yes, Place Order (₹${m.preview.total})`}
                            </button>
                            <button
                              type="button"
                              disabled={streaming}
                              onClick={() => sendMessage("no")}
                              className="rounded-xl border border-[#e7e0d6] px-3.5 py-2 text-[12px] font-semibold text-[#57534e] hover:bg-[#faf8f5]"
                            >
                              Hold on
                            </button>
                          </div>
                        )}

                        {m.orderId && token && (
                          <LiveOrderTracker
                            orderId={m.orderId}
                            initialOrder={ordersMap[m.orderId]}
                            token={token}
                            onOrderUpdated={(ord) =>
                              setOrdersMap((prev) => ({ ...prev, [ord.order_id]: ord }))
                            }
                          />
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}

              {streaming && activeToolLabel && (
                <div className="flex items-center gap-2 pl-2 text-[12px] text-[#78716c]">
                  <span className="h-2 w-2 animate-ping rounded-full bg-[#ea580c]" />
                  {activeToolLabel}
                </div>
              )}
              <div ref={endRef} />
            </div>
          </div>

          {/* Sticky Composer */}
          <div className="shrink-0 border-t border-[#e7e0d6] bg-white px-4 py-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="mx-auto flex max-w-2xl items-center gap-2 rounded-2xl border border-[#e7e0d6] bg-[#faf8f5] px-2 py-2 focus-within:border-[#ea580c]"
            >
              <button
                type="button"
                onClick={toggleVoiceInput}
                title="Voice ordering (speak your order)"
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                  listening
                    ? "animate-pulse bg-red-500 text-white"
                    : "text-[#6b6258] hover:bg-[#e7e0d6]/60"
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>

              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder='Ask Genie… e.g. "something spicy under ₹300, no peanuts"'
                className="flex-1 bg-transparent px-1 text-[14px] text-[#1c1917] outline-none placeholder:text-[#a8a29e]"
              />

              <button
                type="button"
                onClick={() => setTtsEnabled((v) => !v)}
                title={ttsEnabled ? "Voice replies ON" : "Voice replies OFF"}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                  ttsEnabled ? "bg-[#fff2eb] text-[#ea580c]" : "text-[#6b6258] hover:bg-[#e7e0d6]/60"
                }`}
              >
                {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>

              <button
                type="submit"
                disabled={streaming || !input.trim()}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ea580c] text-white transition hover:bg-[#c2410c] disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </main>

        {/* Right Live Cart / Explore Sidebar (Desktop) */}
        <aside className="hidden w-[340px] shrink-0 border-l border-[#e7e0d6] lg:block xl:w-[370px]">
          <CartAndBrowsePanel
            activeTab={panelTab}
            setActiveTab={setPanelTab}
            user={user}
            token={token}
            cart={cart}
            onCartUpdated={setCart}
            onRequestPreviewInChat={handleRequestPreviewInChat}
          />
        </aside>
      </div>

      {/* Mobile Cart Drawer */}
      {mobilePanelOpen && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/40 lg:hidden">
          <div className="relative h-full w-full max-w-sm shadow-xl">
            <button
              type="button"
              onClick={() => setMobilePanelOpen(false)}
              className="absolute top-3 -left-10 rounded-full bg-white px-2.5 py-1 text-[12px] font-bold shadow"
            >
              ✕
            </button>
            <CartAndBrowsePanel
              activeTab={panelTab}
              setActiveTab={setPanelTab}
              user={user}
              token={token}
              cart={cart}
              onCartUpdated={setCart}
              onRequestPreviewInChat={handleRequestPreviewInChat}
            />
          </div>
        </div>
      )}

      {authModal && (
        <AuthProfileModal
          mode={authModal}
          user={user}
          token={token}
          onClose={() => setAuthModal(null)}
          onAuthenticated={handleAuthenticated}
          onLogout={handleLogout}
        />
      )}

      {mcpModalOpen && <McpConnectModal token={token} onClose={() => setMcpModalOpen(false)} />}
    </div>
  );
}
