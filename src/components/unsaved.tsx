"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

// Unsaved changes, the same everywhere (lyrics, lyric timing, sections, the timing editor, a caption style): a bar
// that says what isn't saved with Discard and Save, and a warning before leaving: the browser's own when closing or
// reloading the tab, and LeaveGuard's dialog for a link inside the app.

type Guard = { label: string; discard: () => void };
const guards = new Map<string, Guard>();
const listeners = new Set<() => void>();
let snapshot: Guard[] = [];
const changed = () => {
  snapshot = [...guards.values()];
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/**
 * While `dirty`, leaving asks first: closing or reloading the tab (the browser's question), or a link in the app
 * (LeaveGuard: stay, or discard `label` and go).
 */
export function useLeaveGuard(dirty: boolean, label: string, discard: () => void) {
  const id = useId();
  useEffect(() => {
    if (!dirty) return;
    guards.set(id, { label, discard });
    changed();
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      guards.delete(id);
      changed();
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [dirty, id, label, discard]);
}

/** In the app shell: a link clicked while something isn't saved opens this instead of leaving. */
export function LeaveGuard() {
  const open = useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
  const [href, setHref] = useState<string | null>(null);
  const router = useRouter();
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!guards.size || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setHref(url.pathname + url.search + url.hash);
    };
    document.addEventListener("click", onClick, true); // before Next's Link handles it
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  if (!href) return null;
  const close = () => setHref(null);
  return (
    <Dialog open onClose={close} title="Leave without saving?">
      <p className="text-sm text-muted-foreground">
        {open.length ? `Not saved yet: ${open.map((g) => g.label).join(", ")}. Leaving discards ${open.length === 1 ? "it" : "them"}.` : "Your changes aren't saved."}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={close}>
          Stay
        </Button>
        <Button
          onClick={() => {
            open.forEach((g) => g.discard());
            close();
            router.push(href);
          }}
        >
          Discard and leave
        </Button>
      </div>
    </Dialog>
  );
}

/**
 * Says what isn't saved, with Discard and the save action on the right; sticks to the bottom of the window while
 * the editor scrolls. `children` is the message.
 */
export function UnsavedBar({
  children,
  onDiscard,
  onSave,
  saveLabel = "Save",
  saving = false,
  canSave = true,
  discardLabel = "Discard",
  className,
}: {
  children: React.ReactNode;
  onDiscard: () => void;
  onSave: () => void;
  saveLabel?: React.ReactNode;
  saving?: boolean;
  canSave?: boolean;
  discardLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "sticky bottom-3 z-20 flex animate-rise-in flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 shadow-md",
        className,
      )}
    >
      <span className="min-w-0 flex-1">{children}</span>
      <Button size="sm" variant="ghost" onClick={onDiscard} disabled={saving}>
        {discardLabel}
      </Button>
      <Button size="sm" onClick={onSave} disabled={saving || !canSave}>
        {saving ? "Saving…" : saveLabel}
      </Button>
    </div>
  );
}
