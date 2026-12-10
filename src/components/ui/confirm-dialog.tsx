"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

type Choice = {
  label: string;
  onClick: () => void;
  icon?: React.ComponentType<{ "aria-hidden"?: boolean }>;
  disabled?: boolean;
};

/**
 * The one confirmation for destructive actions (delete, remove, stop, archive), laid out the same everywhere: what
 * depends on the thing (`facts`), any choice about it (`children`), then the buttons in one order: keep it, the
 * safer option (`safer`, e.g. Archive or Pause instead), and the action itself in red. "Keep" has the focus, so
 * Enter never destroys anything by accident.
 */
export function ConfirmDialog({
  open = true,
  title,
  onClose,
  facts,
  children,
  safer,
  action,
  busy = false,
  keepLabel = "Cancel",
  error,
  className,
}: {
  open?: boolean;
  title: string;
  onClose: () => void;
  /** What depends on it, one line each; false/null lines are left out. */
  facts?: React.ReactNode[];
  /** A lead sentence, or a choice (radio buttons, a tick box), under the facts. */
  children?: React.ReactNode;
  safer?: Choice;
  action: Choice;
  /** The action is running: its button shows a spinner and nothing can be pressed twice. */
  busy?: boolean;
  keepLabel?: string;
  /** An answer from the server, shown above the buttons. */
  error?: string | null;
  className?: string;
}) {
  const keep = useRef<HTMLButtonElement>(null);
  // The dialog takes the focus when it opens (its × button); move it to Keep, so Enter never destroys anything.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => keep.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [open]);
  const lines = (facts ?? []).filter((f) => f !== false && f !== null && f !== undefined && f !== "");
  const SaferIcon = safer?.icon;
  const ActionIcon = action.icon;
  return (
    <Dialog open={open} onClose={onClose} title={title} className={className}>
      {lines.length > 0 && (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
          {lines.map((f, i) => (
            <li key={i}>{f}</li>
          ))}
        </ul>
      )}
      {children && <div className="flex flex-col gap-2 text-sm">{children}</div>}
      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button ref={keep} variant="ghost" onClick={onClose}>
          {keepLabel}
        </Button>
        {safer && (
          <Button variant="outline" disabled={busy || safer.disabled} onClick={safer.onClick}>
            {SaferIcon && <SaferIcon aria-hidden />}
            {safer.label}
          </Button>
        )}
        <Button variant="destructive" disabled={busy || action.disabled} onClick={action.onClick}>
          {busy ? <Spinner className="size-4" aria-hidden /> : ActionIcon && <ActionIcon aria-hidden />}
          {action.label}
        </Button>
      </div>
    </Dialog>
  );
}

/** One option of a choice inside a `ConfirmDialog` (keep the videos / delete them too), as a card with a radio button. */
export function ConfirmChoice({
  name,
  checked,
  onSelect,
  title,
  children,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <label className={cn("flex cursor-pointer gap-3 rounded-lg border p-3", checked && "border-primary bg-primary/5")}>
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="mt-1 accent-primary" />
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        {children && <span className="text-sm text-muted-foreground">{children}</span>}
      </span>
    </label>
  );
}
