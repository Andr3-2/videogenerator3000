"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { placeMenu } from "@/lib/listbox";
import { useStable } from "@/lib/use-stable";
import { cn } from "@/lib/utils";

export type MenuItem = {
  label: string;
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /** A link (in the app, or a download) instead of an action. */
  href?: string;
  download?: boolean;
  onSelect?: () => void;
  destructive?: boolean;
  disabled?: boolean;
  /** Shown in place of the action when it can't be done, e.g. "Wait for the render to finish". */
  title?: string;
};

/**
 * The ⋯ menu for rare or destructive actions (cards, page headers). The list opens in the top layer like `Select`;
 * ↓ / ↑ move between items, Enter picks, Esc or a click outside closes it and puts the focus back on the button.
 */
export function ActionMenu({
  items,
  label = "More actions",
  className,
  size = "md",
  outline = false,
  children,
  note,
  disabled,
}: {
  items: (MenuItem | false | null | undefined)[];
  label?: string;
  className?: string;
  /** "sm": a smaller button, for a card's corner. */
  size?: "sm" | "md";
  /** A bordered button, like the outline buttons next to it in a page header. */
  outline?: boolean;
  /** A labelled button (icon and words, with a ▾) in place of ⋯, e.g. "Export lyrics". */
  children?: React.ReactNode;
  /** A line of small print under the items. */
  note?: React.ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const shown = items.filter((i): i is MenuItem => !!i);

  const place = useStable(() => {
    const t = trigger.current;
    const l = list.current;
    if (!t || !l) return;
    const r = t.getBoundingClientRect();
    const width = Math.max(l.offsetWidth, 180);
    // Lined up with the button's right edge.
    const p = placeMenu({ top: r.top, bottom: r.bottom, left: r.right - width, width }, window.innerWidth, window.innerHeight, l.scrollHeight, 180);
    Object.assign(l.style, { top: `${p.top}px`, left: `${p.left}px`, maxHeight: `${p.maxHeight}px` });
  });
  const items_ = () => [...(list.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not([aria-disabled])") ?? [])];
  const close = () => {
    if (list.current?.matches(":popover-open")) list.current.hidePopover();
    trigger.current?.focus();
  };

  useEffect(() => {
    const l = list.current;
    if (!l) return;
    const onToggle = (e: Event) => {
      const isOpen = (e as ToggleEvent).newState === "open";
      setOpen(isOpen);
      if (isOpen) {
        place();
        items_()[0]?.focus();
      }
    };
    l.addEventListener("toggle", onToggle);
    return () => l.removeEventListener("toggle", onToggle);
  }, [place]);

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

  const onKeyDown = (e: React.KeyboardEvent) => {
    const all = items_();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => {
      e.preventDefault();
      all[Math.max(0, Math.min(all.length - 1, i))]?.focus();
    };
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(all.length - 1);
    else if (e.key === "Tab") close();
  };

  if (!shown.length) return null;
  const itemClass = (i: MenuItem) =>
    cn(
      "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent [&_svg]:size-4 [&_svg]:shrink-0",
      i.destructive && "text-red-700",
      i.disabled && "cursor-not-allowed opacity-50 hover:bg-transparent",
    );

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={children ? undefined : label}
        title={children ? undefined : label}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        popoverTarget={id}
        // Inside a card that opens on click: the menu doesn't open the card.
        onClick={(e) => e.stopPropagation()}
        className={
          children
            ? cn(buttonVariants({ variant: "outline" }), open && "bg-accent", className)
            : cn(
                "inline-flex shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                size === "sm" ? "size-7" : "size-9",
                outline && "border border-input bg-background text-foreground",
                open && "bg-accent text-foreground",
                className,
              )
        }
      >
        {children ? (
          <>
            {children}
            <ChevronDown className="opacity-60" aria-hidden />
          </>
        ) : (
          <MoreHorizontal className="size-4" aria-hidden />
        )}
      </button>
      <div
        ref={list}
        id={id}
        popover="auto"
        role="menu"
        aria-label={label}
        onKeyDown={onKeyDown}
        className="fixed m-0 min-w-[180px] overflow-y-auto rounded-md border bg-card p-1 text-foreground shadow-lg [inset:auto]"
      >
        {shown.map((i) => {
          const Icon = i.icon;
          const body = (
            <>
              {Icon && <Icon aria-hidden />}
              {i.label}
            </>
          );
          return i.href && !i.disabled ? (
            i.download ? (
              <a key={i.label} role="menuitem" href={i.href} download className={itemClass(i)} title={i.title} onClick={close}>
                {body}
              </a>
            ) : (
              <Link key={i.label} role="menuitem" href={i.href} className={itemClass(i)} title={i.title} onClick={close}>
                {body}
              </Link>
            )
          ) : (
            <button
              key={i.label}
              type="button"
              role="menuitem"
              aria-disabled={i.disabled || undefined}
              title={i.title}
              className={itemClass(i)}
              onClick={() => {
                if (i.disabled) return;
                close();
                i.onSelect?.();
              }}
            >
              {body}
            </button>
          );
        })}
        {note && <p className="mt-1 border-t px-2 pb-1 pt-2 text-xs text-muted-foreground">{note}</p>}
      </div>
    </>
  );
}
