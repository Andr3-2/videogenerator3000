"use client";

import { Search, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { isTypingTarget } from "@/components/shell/events";
import { cn } from "@/lib/utils";

/**
 * The search box on every list: a magnifier, × to clear, Esc clears (a second Esc leaves the box), and / jumps into
 * the page's search from anywhere (not while typing). Lists in the app filter as you type; give `onSubmit` for a
 * search that asks the web (stock footage), where Enter runs it.
 */
export function SearchField({
  value,
  onChange,
  label,
  placeholder,
  onSubmit,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  /** What's searched, for screen readers: "Search songs". */
  label: string;
  placeholder?: string;
  onSubmit?: () => void;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);

  // "/" focuses the first search box that's on screen (Next keeps left pages mounted, hidden).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      const first = [...document.querySelectorAll<HTMLInputElement>("input[data-page-search]")].find((el) => el.checkVisibility?.() ?? el.offsetParent !== null);
      if (first !== input.current) return;
      e.preventDefault();
      first.focus();
      first.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={cn("relative w-full sm:w-64", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <input
        ref={input}
        data-page-search
        type="search"
        aria-label={label}
        placeholder={placeholder ?? label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            if (!value) return e.currentTarget.blur();
            e.preventDefault();
            e.stopPropagation(); // not the dialog around it
            onChange("");
          } else if (e.key === "Enter" && onSubmit) {
            e.preventDefault();
            onSubmit();
          }
        }}
        className="peer flex h-9 w-full rounded-md border border-input bg-background pr-8 pl-8 text-sm placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-search-cancel-button]:appearance-none"
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          title="Clear (Esc)"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
          className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      ) : (
        <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border px-1.5 text-[11px] text-muted-foreground peer-focus:hidden" aria-hidden>
          /
        </kbd>
      )}
    </div>
  );
}
