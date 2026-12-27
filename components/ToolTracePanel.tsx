"use client";

import React, { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, ShieldAlert, Wrench } from "lucide-react";
import { ToolTraceEntry } from "@/lib/types";

export function ToolTracePanel({ calls }: { calls: ToolTraceEntry[] }) {
  const [open, setOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (!calls || calls.length === 0) return null;

  const blockedCount = calls.filter((c) => !c.ok).length;
  const totalMs = calls.reduce((s, c) => s + (c.duration_ms ?? 0), 0);

  return (
    <div className="mb-2.5 overflow-hidden rounded-xl border border-[#e7e0d6] bg-[#faf8f5]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left text-[12px] transition hover:bg-[#f4f0ea]"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 font-medium text-[#44403c]">
            <Wrench className="h-3.5 w-3.5 text-[#ea580c]" />
            {calls.length} MCP tool {calls.length === 1 ? "call" : "calls"}
          </span>
          <span className="font-mono text-[11px] text-[#78716c]">{totalMs}ms</span>
          {blockedCount > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
              <ShieldAlert className="h-3 w-3" />
              {blockedCount} guardrail block{blockedCount > 1 ? "s" : ""}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
              <CheckCircle2 className="h-3 w-3" />
              verified
            </span>
          )}
        </div>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-[#78716c]" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-[#78716c]" />
        )}
      </button>

      {open && (
        <div className="divide-y divide-[#e7e0d6] border-t border-[#e7e0d6] bg-white">
          {calls.map((c) => {
            const isExp = expandedId === c.id;
            return (
              <div key={c.id} className="px-3 py-2">
                <button
                  type="button"
                  onClick={() => setExpandedId(isExp ? null : c.id)}
                  className="flex w-full items-center justify-between gap-2 text-left"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        c.ok ? "bg-emerald-500" : "bg-amber-500"
                      }`}
                    />
                    <span className="truncate font-mono text-[12px] font-semibold text-[#1c1917]">
                      {c.tool}
                    </span>
                    <span className="hidden truncate font-mono text-[11px] text-[#78716c] sm:inline">
                      {JSON.stringify(c.args)}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[#a8a29e]">
                    {c.duration_ms}ms
                  </span>
                </button>
                {isExp && (
                  <div className="mt-2 space-y-1.5 rounded-lg bg-[#faf8f5] p-2.5 font-mono text-[11px]">
                    <div>
                      <span className="font-semibold text-[#78716c]">args: </span>
                      <pre className="mt-0.5 overflow-x-auto whitespace-pre-wrap text-[#292524]">
                        {JSON.stringify(c.args, null, 2)}
                      </pre>
                    </div>
                    <div>
                      <span className="font-semibold text-[#78716c]">result: </span>
                      <pre className="mt-0.5 max-h-48 overflow-auto whitespace-pre-wrap text-[#292524]">
                        {JSON.stringify(c.result, null, 2).slice(0, 1800)}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
