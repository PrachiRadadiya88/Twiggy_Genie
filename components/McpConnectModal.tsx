"use client";

import React, { useState } from "react";
import { Check, Copy, Plug, X } from "lucide-react";

export function McpConnectModal({
  token,
  onClose,
}: {
  token: string | null;
  onClose: () => void;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const origin = typeof window !== "undefined" ? window.location.origin : "https://your-app.vercel.app";
  const mcpUrl = `${origin}/mcp`;

  const clientConfig = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          type: "streamable-http",
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token || "<TOKEN_FROM_POST_/api/eval/token>"}`,
          },
        },
      },
    },
    null,
    2
  );

  const curlSnippet = `curl -X POST ${mcpUrl} \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${token || "<TOKEN>"}" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;

  const copy = async (key: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-[#e7e0d6] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#f0ebe3] px-5 py-4">
          <div className="flex items-center gap-2">
            <Plug className="h-5 w-5 text-[#ea580c]" />
            <h2 className="text-[16px] font-bold text-[#1c1917]">Connect Any AI Assistant via MCP</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-[#78716c] hover:bg-[#f4f0ea]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[78vh] space-y-4 overflow-y-auto px-5 py-4 text-[13px]">
          <p className="text-[#57534e]">
            Twiggy exposes a remote <strong>Streamable HTTP MCP</strong> endpoint with per-user Bearer authentication and code-level guardrails. Connect Claude Desktop, Cursor, or MCP Inspector directly:
          </p>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="font-semibold text-[#1c1917]">MCP Endpoint URL</span>
              <button
                type="button"
                onClick={() => copy("url", mcpUrl)}
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[#ea580c] hover:underline"
              >
                {copiedKey === "url" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKey === "url" ? "Copied" : "Copy"}
              </button>
            </div>
            <div className="rounded-xl border border-[#e7e0d6] bg-[#faf8f5] px-3 py-2 font-mono text-[12px] text-[#1c1917]">
              {mcpUrl}
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="font-semibold text-[#1c1917]">MCP Client JSON (Cursor / Claude / Inspector)</span>
              <button
                type="button"
                onClick={() => copy("cfg", clientConfig)}
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[#ea580c] hover:underline"
              >
                {copiedKey === "cfg" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKey === "cfg" ? "Copied" : "Copy JSON"}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-xl border border-[#e7e0d6] bg-[#1c1917] p-3 font-mono text-[11px] leading-relaxed text-[#faf8f5]">
              {clientConfig}
            </pre>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="font-semibold text-[#1c1917]">Test with cURL</span>
              <button
                type="button"
                onClick={() => copy("curl", curlSnippet)}
                className="inline-flex items-center gap-1 text-[12px] font-medium text-[#ea580c] hover:underline"
              >
                {copiedKey === "curl" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKey === "curl" ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="overflow-x-auto rounded-xl border border-[#e7e0d6] bg-[#faf8f5] p-3 font-mono text-[11px] text-[#292524]">
              {curlSnippet}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
