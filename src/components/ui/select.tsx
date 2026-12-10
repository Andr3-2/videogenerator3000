"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { findTyped, moveActive, placeMenu } from "@/lib/listbox";
import { useStable } from "@/lib/use-stable";
import { cn } from "@/lib/utils";

export type SelectOption<T> = { value: T; label: string; hint?: string; disabled?: boolean };

/**
 * The app's dropdown, for a setting with more than four options (four or fewer: `Segmented`). Same height and look as
 * the other fields. The list opens in the browser's top layer (Popover API), so a dialog or a scrolling panel can't
 * clip it; Esc or a click outside closes it. Keys: ↓ / ↑ / Enter / Space open it, ↓ / ↑ / Home / End move, Enter
 * or Space picks, letters jump to an option (also while closed, like the browser's own dropdown).
 */
export function Select<T extends string | number>({
  value,
  onChange,
  options,
  placeholder = "Choose…",
  disabled,
  id,
  className,
  "aria-label": ariaLabel,
}: {
  value: T | null | undefined;
  onChange: (v: T) => void;
  options: SelectOption<T>[];
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  "aria-label"?: string;
}) {
  const listId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const selected = options.findIndex((o) => o.value === value);
  const off = options.map((o) => !!o.disabled);
  const current = selected >= 0 ? options[selected] : null;

  const place = useStable(() => {
    const t = trigger.current;
    const l = list.current;
    if (!t || !l) return;
    l.style.maxHeight = "none";
    const p = placeMenu(t.getBoundingClientRect(), window.innerWidth, window.innerHeight, Math.min(l.scrollHeight, 320));
    Object.assign(l.style, { top: `${p.top}px`, left: `${p.left}px`, width: `${p.width}px`, maxHeight: `${p.maxHeight}px` });
  });

  const show = (at: number) => {
    if (disabled || !list.current) return;
    setActive(at);
    if (!list.current.matches(":popover-open")) list.current.showPopover();
  };
  const hide = () => {
    if (list.current?.matches(":popover-open")) list.current.hidePopover();
  };
  const pick = (i: number) => {
    const o = options[i];
    if (!o || o.disabled) return;
    hide();
    if (o.value !== value) onChange(o.value);
  };

  // Follow the popover's own opening and closing (the trigger's click, Esc, a click outside).
  useEffect(() => {
    const l = list.current;
    if (!l) return;
    const onToggle = (e: Event) => {
      const isOpen = (e as ToggleEvent).newState === "open";
      setOpen(isOpen);
      if (isOpen) place();
    };
    l.addEventListener("toggle", onToggle);
    return () => l.removeEventListener("toggle", onToggle);
  }, [place]);

  // While open: stay next to the trigger when the page scrolls or the window changes size.
  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => {
      if (e.target !== list.current) place();
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  // Opening by click starts on the chosen option; keep the active option in view.
  useEffect(() => {
    if (!open) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, listId]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        show(selected >= 0 ? selected : (moveActive("ArrowDown", -1, off) ?? -1));
        return;
      }
    } else {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        pick(active);
        return;
      }
      if (e.key === "Tab") hide();
      const next = moveActive(e.key, active, off);
      if (next !== null) {
        e.preventDefault();
        setActive(next);
        return;
      }
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = e.timeStamp;
      const t = typed.current;
      t.text = now - t.at < 700 ? t.text + e.key : e.key;
      t.at = now;
      const from = open ? active : selected;
      const hit = findTyped(t.text, options.map((o) => o.label), from, off);
      if (hit !== null) {
        e.preventDefault();
        if (open) setActive(hit);
        else if (options[hit].value !== value) onChange(options[hit].value);
      }
    }
  };

  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        popoverTarget={listId}
        disabled={disabled}
        onKeyDown={onKeyDown}
        onClick={() => setActive(selected >= 0 ? selected : (moveActive("ArrowDown", -1, off) ?? -1))}
        onBlur={hide}
        className={cn(
          "inline-flex h-9 min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-card px-3 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
          className,
        )}
      >
        <span className={cn("truncate", !current && "text-muted-foreground")}>
          {current ? current.label : placeholder}
          {current?.hint && <span className="text-muted-foreground"> {current.hint}</span>}
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <div
        ref={list}
        id={listId}
        popover="auto"
        role="listbox"
        aria-label={ariaLabel}
        // Keep the focus on the trigger when an option is pressed.
        onMouseDown={(e) => e.preventDefault()}
        className="fixed m-0 overflow-y-auto rounded-md border bg-card p-1 text-sm text-foreground shadow-lg [inset:auto]"
      >
        {options.map((o, i) => (
          <div
            key={String(o.value)}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === selected}
            aria-disabled={o.disabled || undefined}
            onMouseMove={() => !o.disabled && active !== i && setActive(i)}
            onClick={() => pick(i)}
            className={cn(
              "flex cursor-default items-center gap-2 rounded px-2 py-1.5",
              i === active && "bg-accent",
              o.disabled && "opacity-50",
            )}
          >
            <Check className={cn("size-4 shrink-0", i === selected ? "text-primary" : "invisible")} aria-hidden />
            <span className="truncate">
              {o.label}
              {o.hint && <span className="text-muted-foreground"> {o.hint}</span>}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}
