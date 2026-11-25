"use client";

import { useState } from "react";

/** m:ss text field that commits on blur or Enter. */
export function TimeInput({
  seconds,
  max,
  onChange,
  label = "Start at (minutes:seconds)",
}: {
  seconds: number;
  max?: number;
  onChange: (s: number) => void;
  label?: string;
}) {
  const show = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  // While typing, the field holds a draft; otherwise it shows the value, so outside changes appear.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? show(seconds);
  const commit = () => {
    const m = text.trim().match(/^(?:(\d+):)?(\d{1,2}(?:\.\d+)?)$/) ?? text.trim().match(/^(\d+)$/);
    let s = m ? (m.length === 3 ? Number(m[1] ?? 0) * 60 + Number(m[2]) : Number(m[1])) : seconds;
    s = Math.max(0, Math.floor(max != null ? Math.min(s, max) : s));
    setDraft(null);
    onChange(s);
  };
  return (
    <input
      aria-label={label}
      value={text}
      onFocus={() => setDraft(show(seconds))}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), commit())}
      inputMode="numeric"
      className="h-9 w-24 rounded-md border bg-card px-2 tabular-nums"
    />
  );
}
