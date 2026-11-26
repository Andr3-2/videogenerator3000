"use client";

import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

// Small pop-up messages ("Saved", "Posted to TikTok", "Render failed") in the bottom-right corner.
// Call toast() from anywhere; <Toaster /> in the app shell shows them.

type Variant = "success" | "error" | "info";
export type ToastInput = { title: string; description?: string; variant?: Variant; action?: { label: string; href?: string; onClick?: () => void } };
type Item = ToastInput & { id: number; leaving?: boolean };

let items: Item[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function toast(t: ToastInput | string) {
  const item: Item = { ...(typeof t === "string" ? { title: t } : t), id: nextId++ };
  items = [...items, item].slice(-4); // at most 4 at once
  emit();
  return item.id;
}

export function dismissToast(id: number) {
  // Play the exit animation, then remove.
  items = items.map((i) => (i.id === id ? { ...i, leaving: true } : i));
  emit();
  setTimeout(() => {
    items = items.filter((i) => i.id !== id);
    emit();
  }, 180);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const EMPTY: Item[] = [];

export function Toaster() {
  const list = useSyncExternalStore(
    subscribe,
    () => items,
    () => EMPTY,
  );
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 bottom-3 z-[60] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-4 sm:bottom-4"
    >
      {list.map((t) => (
        <ToastCard key={t.id} item={t} />
      ))}
    </div>
  );
}

const ICON = { success: CircleCheck, error: CircleAlert, info: Info };

function ToastCard({ item }: { item: Item }) {
  const variant = item.variant ?? "success";
  const Icon = ICON[variant];
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ms = variant === "error" ? 9000 : 5000;
  const start = () => {
    timer.current = setTimeout(() => dismissToast(item.id), ms);
  };
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
  };
  useEffect(() => {
    timer.current = setTimeout(() => dismissToast(item.id), ms);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [item.id, ms]);

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      onMouseEnter={stop}
      onMouseLeave={start}
      onFocus={stop}
      onBlur={start}
      className={cn(
        "pointer-events-auto flex w-full items-start gap-3 rounded-lg border bg-card px-3.5 py-3 text-sm text-card-foreground shadow-lg sm:w-96",
        item.leaving ? "animate-toast-out" : "animate-toast-in",
      )}
    >
      <Icon
        className={cn(
          "mt-0.5 size-4 shrink-0",
          variant === "success" && "text-emerald-600 dark:text-emerald-400",
          variant === "error" && "text-destructive",
          variant === "info" && "text-muted-foreground",
        )}
        aria-hidden
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="font-medium">{item.title}</p>
        {item.description && <p className="text-muted-foreground">{item.description}</p>}
        {item.action &&
          (item.action.href ? (
            <Link href={item.action.href} onClick={() => dismissToast(item.id)} className="mt-1 self-start font-medium underline underline-offset-2">
              {item.action.label}
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                item.action!.onClick?.();
                dismissToast(item.id);
              }}
              className="mt-1 self-start font-medium underline underline-offset-2"
            >
              {item.action.label}
            </button>
          ))}
      </div>
      <button
        type="button"
        onClick={() => dismissToast(item.id)}
        aria-label="Dismiss"
        className="-mr-1 -mt-0.5 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}
