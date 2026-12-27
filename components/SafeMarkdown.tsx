"use client";

import React from "react";

/**
 * Lightweight, safe Markdown renderer (no dangerouslySetInnerHTML).
 * Handles bold (**text**), italic (*text*), inline code (`code`), bullet lists, blockquotes, and line breaks.
 */
export function SafeMarkdown({ content }: { content: string }) {
  const lines = content.split("\n");

  const renderInline = (text: string, keyPrefix: string) => {
    const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g);
    return parts.map((part, idx) => {
      const k = `${keyPrefix}-${idx}`;
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        return (
          <strong key={k} className="font-semibold text-[#1c1917]">
            {part.slice(2, -2)}
          </strong>
        );
      }
      if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
        return (
          <em key={k} className="italic text-[#57534e]">
            {part.slice(1, -1)}
          </em>
        );
      }
      if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        return (
          <code
            key={k}
            className="rounded bg-[#f4f0ea] px-1.5 py-0.5 font-mono text-[12px] text-[#c2410c]"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={k}>{part}</React.Fragment>;
    });
  };

  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (idx: number) => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`ul-${idx}`} className="my-1.5 space-y-1 pl-4 text-[14px] leading-relaxed">
        {listItems.map((item, i) => (
          <li key={`li-${idx}-${i}`} className="list-disc marker:text-[#ea580c]">
            {renderInline(item, `li-${idx}-${i}`)}
          </li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (line.startsWith("- ") || line.startsWith("• ")) {
      listItems.push(line.slice(2));
      return;
    }
    flushList(idx);
    if (!line) {
      blocks.push(<div key={`sp-${idx}`} className="h-2" />);
      return;
    }
    if (line.startsWith("> ")) {
      blocks.push(
        <div
          key={`bq-${idx}`}
          className="my-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900"
        >
          {renderInline(line.slice(2), `bq-${idx}`)}
        </div>
      );
      return;
    }
    blocks.push(
      <p key={`p-${idx}`} className="text-[14px] leading-relaxed text-[#292524]">
        {renderInline(line, `p-${idx}`)}
      </p>
    );
  });
  flushList(lines.length);

  return <div className="space-y-0.5">{blocks}</div>;
}
