"use client";

import { Check, ChevronsUpDown, Plus, Settings2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { refreshStatus, useAppStatus } from "@/components/shell/status";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { BAND_COLORS } from "@/lib/band-colors";
import type { BandJson } from "@/lib/bands";
import { cn } from "@/lib/utils";

// The band picker under Search in the menu (.claude/docs/06-bands.md): the current band, the others, Add band… and
// Band settings. Switching reloads the app on the same list page (or Songs), so every page shows the new band.

const LIST_PAGES = ["/library", "/captions", "/posts", "/calendar", "/dashboard", "/settings"];

/** The band's logo, or a circle in its colour with its first letter. */
export function BandAvatar({ band, className }: { band: Pick<BandJson, "name" | "color" | "logo">; className?: string }) {
  return band.logo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={band.logo} alt="" className={cn("size-6 shrink-0 rounded-full object-cover ring-1 ring-border", className)} />
  ) : (
    <span
      aria-hidden
      className={cn("grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white", className)}
      style={{ background: band.color }}
    >
      {band.name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

export async function switchBand(id: string) {
  const res = await fetch("/api/bands/current", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
  if (!res.ok) return;
  const here = window.location.pathname;
  window.location.assign(LIST_PAGES.some((p) => here.startsWith(p)) ? here : "/");
}

/** `foldable`: in the sidebar, which shows only the logo when folded to icons (names need room). */
export function BandPicker({ foldable = false, onNavigate }: { foldable?: boolean; onNavigate?: () => void }) {
  const status = useAppStatus();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // Close on a click outside or Esc.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!status) return <div className={cn("h-10 rounded-md bg-secondary/60", foldable && "mx-auto w-10 sidebar-open:w-auto")} aria-hidden />;
  const { band, bands } = status;

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Band: ${band.name}. Switch band`}
        className={cn(
          "group relative flex h-10 w-full items-center gap-2.5 rounded-md px-2 text-sm font-semibold hover:bg-secondary",
          foldable && "justify-center px-0 sidebar-open:justify-start sidebar-open:px-2",
        )}
      >
        <BandAvatar band={band} />
        <span className={cn("min-w-0 flex-1 truncate text-left", foldable && "hidden sidebar-open:inline")}>{band.name}</span>
        <ChevronsUpDown className={cn("size-4 shrink-0 text-muted-foreground", foldable && "hidden sidebar-open:inline")} aria-hidden />
        {foldable && (
          <span
            aria-hidden
            className="pointer-events-none absolute left-full z-50 ml-3 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background opacity-0 shadow-md transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 sidebar-open:hidden"
          >
            {band.name}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Bands"
          className={cn(
            "absolute z-50 mt-1 w-60 animate-rise-in rounded-lg border bg-card p-1 text-sm shadow-xl",
            foldable
              ? "left-full top-0 ml-2 mt-0 sidebar-open:left-0 sidebar-open:top-full sidebar-open:ml-0 sidebar-open:mt-1 sidebar-open:w-full"
              : "left-0 top-full w-full",
          )}
        >
          {bands.map((b) => (
            <button
              key={b.id}
              type="button"
              role="menuitemradio"
              aria-checked={b.id === band.id}
              onClick={() => (b.id === band.id ? setOpen(false) : switchBand(b.id))}
              className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-secondary"
            >
              <BandAvatar band={b} className="size-5 text-[10px]" />
              <span className="min-w-0 flex-1 truncate">{b.name}</span>
              {b.id === band.id && <Check className="size-4 shrink-0" aria-hidden />}
            </button>
          ))}
          <div className="my-1 border-t" role="separator" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setAdding(true);
            }}
            className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-secondary"
          >
            <Plus className="size-4 text-muted-foreground" aria-hidden /> Add band…
          </button>
          <Link
            href="/settings#band"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onNavigate?.();
            }}
            className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-secondary"
          >
            <Settings2 className="size-4 text-muted-foreground" aria-hidden /> Band settings
          </Link>
        </div>
      )}
      <AddBandDialog open={adding} onClose={() => setAdding(false)} count={bands.length} />
    </div>
  );
}

/** Name and colour; then the app switches to the new band and opens its setup guide (Buffer, first song). */
export function AddBandDialog({ open, onClose, count }: { open: boolean; onClose: () => void; count: number }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(BAND_COLORS[count % BAND_COLORS.length]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/bands", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, color }) });
    if (!res.ok) {
      setBusy(false);
      return setError((await res.json().catch(() => null))?.error ?? "Couldn't add the band.");
    }
    refreshStatus();
    // A full load on purpose: pages stay mounted in the background, and every one must show the new band.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/setup");
  }

  return (
    <Dialog open={open} onClose={onClose} title="Add a band">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create();
        }}
      >
        <p className="text-sm text-muted-foreground">
          A band has its own songs, videos, posts, Buffer account and numbers. The clip library, moods and caption styles are shared. Next, the setup guide asks
          whether it posts its videos and, if so, connects its Buffer account, where its logo can come from.
        </p>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Name
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60} placeholder="Band name" />
        </label>
        <ColorPicker value={color} onChange={setColor} />
        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!name.trim() || busy}>
            <Plus aria-hidden /> {busy ? "Adding…" : "Add band"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Preset colours, or any colour with the system picker. */
export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">Colour</legend>
      <div className="flex flex-wrap items-center gap-2">
        {BAND_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-label={c}
            aria-pressed={value.toLowerCase() === c}
            className={cn(
              "size-7 rounded-full ring-offset-2 ring-offset-background transition-transform hover:scale-110",
              value.toLowerCase() === c && "ring-2 ring-foreground",
            )}
            style={{ background: c }}
          />
        ))}
        <label className="relative flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs text-muted-foreground hover:text-foreground">
          <span className="size-3.5 rounded-full border" style={{ background: value }} aria-hidden />
          Other…
          <input
            type="color"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="absolute inset-0 cursor-pointer opacity-0"
            aria-label="Any colour"
          />
        </label>
      </div>
    </fieldset>
  );
}
