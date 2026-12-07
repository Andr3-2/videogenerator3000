"use client";

import { ArrowRight, Clapperboard, CornerDownLeft, Film, Keyboard, Monitor, Moon, PanelLeft, RefreshCw, Rocket, Search, Sun, Type, Music } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { openShortcuts, toggleRail } from "@/components/shell/events";
import { isFocusPage, navFor } from "@/components/shell/nav";
import { useAppStatus } from "@/components/shell/status";
import { toast } from "@/components/ui/toast";
import { setTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

// Quick search: Ctrl+K (⌘K on a Mac), the Search button in the sidebar, or the search icon on small windows.
// Type to filter pages, songs, batches and videos, caption styles, library sources and a few actions;
// ↑/↓ to move, Enter to open, Esc to close.

type Entry = { id: string; group: string; label: string; hint?: string; Icon: typeof Search; run: () => void; keywords?: string };
type Index = {
  songs: { id: string; title: string; archived: boolean }[];
  styles: { id: string; name: string }[];
  builds: { href: string; title: string; kind: string; at: string }[];
  sources: { id: string; name: string | null; source: string }[];
};

const GROUPS = ["Pages", "Songs", "Batches and videos", "Caption styles", "Library", "Actions"];

/** Every word typed must appear somewhere in the entry (any order), so "home 2" finds "Home · Chorus #2". */
function matches(e: Entry, q: string) {
  const hay = `${e.label} ${e.hint ?? ""} ${e.keywords ?? ""} ${e.group}`.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}

export function CommandPalette() {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [index, setIndex] = useState<Index | null>(null);
  const posting = useAppStatus()?.setup.posting ?? true;
  const [active, setActive] = useState(0);

  function show() {
    setQ("");
    setActive(0);
    setOpen(true);
    ref.current?.showModal();
    input.current?.focus();
    fetch("/api/search-index")
      .then((r) => r.json())
      .then(setIndex)
      .catch(() => {});
  }
  function hide() {
    ref.current?.close();
    setOpen(false);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        // Not in the setup guide, which is followed to the end (or skipped) without jumping elsewhere.
        if (isFocusPage(window.location.pathname)) return;
        if (ref.current?.open) hide();
        else show();
      }
    };
    const onOpen = () => show();
    window.addEventListener("keydown", onKey);
    window.addEventListener("vg-palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("vg-palette", onOpen);
    };
  }, []);

  const go = (href: string) => () => router.push(href);
  const syncEntry: Entry = {
    id: "act-sync",
    group: "Actions",
    label: "Sync numbers from Buffer",
    Icon: RefreshCw,
    keywords: "dashboard metrics refresh",
    run: async () => {
      const r = await fetch("/api/dashboard/sync", { method: "POST" }).then((x) => x.json());
      if (r.error) toast({ title: "Sync failed", description: r.error, variant: "error" });
      else
        toast({
          title: r.skipped ? "Synced a few minutes ago" : "Numbers synced",
          description: `${r.withNumbers} of ${r.posts} posts have numbers`,
          action: { label: "Open Dashboard", href: "/dashboard" },
        });
    },
  };

  const entries: Entry[] = [
    ...navFor(posting).map((n) => ({ id: `page-${n.href}`, group: "Pages", label: n.label, Icon: n.Icon, run: go(n.href) })),
    {
      id: "page-lyric",
      group: "Pages",
      label: "Lyric video",
      hint: "A library video behind a whole song",
      Icon: Clapperboard,
      run: go("/lyric-video"),
      keywords: "make video lyrics full song background",
    },
    {
      id: "page-setup",
      group: "Pages",
      label: "Setup",
      hint: posting ? "Connect Buffer, keys, clips, first song" : "Keys, clips, first song; or turn on posting",
      Icon: Rocket,
      run: go("/setup"),
      keywords: "onboarding wizard start",
    },
    ...(index?.songs ?? []).map((s) => ({
      id: `song-${s.id}`,
      group: "Songs",
      label: s.title,
      hint: s.archived ? "Archived" : undefined,
      Icon: Music,
      run: go(`/songs/${s.id}`),
    })),
    ...(index?.builds ?? []).map((b, i) => ({
      id: `build-${i}`,
      group: "Batches and videos",
      label: b.title,
      hint: `${b.kind} · ${new Date(b.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`,
      Icon: Clapperboard,
      run: go(b.href),
    })),
    ...(index?.styles ?? []).map((s) => ({ id: `style-${s.id}`, group: "Caption styles", label: s.name, Icon: Type, run: go(`/captions/${s.id}`) })),
    ...(index?.sources ?? []).map((s) => ({
      id: `src-${s.id}`,
      group: "Library",
      label: s.name ?? "Untitled source",
      hint: s.source === "youtube" ? "YouTube" : s.source === "watched" ? "Watched folder" : s.source,
      Icon: Film,
      run: go(`/library/${s.id}`),
    })),
    { id: "act-light", group: "Actions", label: "Light theme", Icon: Sun, run: () => setTheme("light"), keywords: "mode appearance" },
    { id: "act-dark", group: "Actions", label: "Dark theme", Icon: Moon, run: () => setTheme("dark"), keywords: "mode appearance night" },
    { id: "act-system", group: "Actions", label: "Theme follows the system", Icon: Monitor, run: () => setTheme("system"), keywords: "mode appearance auto" },
    { id: "act-rail", group: "Actions", label: "Fold or unfold the menu", Icon: PanelLeft, run: toggleRail, keywords: "sidebar collapse expand" },
    ...(posting ? [syncEntry] : []),
    { id: "act-keys", group: "Actions", label: "Keyboard shortcuts", Icon: Keyboard, run: openShortcuts, keywords: "help keys" },
  ];

  // With nothing typed: pages, the 5 newest songs and batches, and actions. Typing searches everything (up to 8 per group).
  const shown = GROUPS.flatMap((g) => {
    const inGroup = entries.filter((e) => e.group === g && (!q.trim() || matches(e, q)));
    const cap = q.trim() ? 8 : g === "Pages" || g === "Actions" ? 99 : g === "Songs" || g === "Batches and videos" ? 5 : 0;
    return inGroup.slice(0, cap);
  });
  const current = Math.min(active, Math.max(shown.length - 1, 0));

  function run(e: Entry | undefined) {
    if (!e) return;
    hide();
    e.run();
  }

  useEffect(() => {
    list.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  return (
    <dialog
      ref={ref}
      aria-label="Search and jump to"
      onClose={() => setOpen(false)}
      onClick={(e) => {
        if (e.target === e.currentTarget) hide();
      }}
      className="mx-auto mt-[12vh] mb-auto w-[min(36rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border bg-card p-0 text-foreground shadow-2xl"
    >
      <div className="flex items-center gap-3 border-b px-4">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          ref={input}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((current + 1) % Math.max(shown.length, 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((current - 1 + shown.length) % Math.max(shown.length, 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              run(shown[current]);
            }
          }}
          role="combobox"
          aria-expanded={open}
          aria-controls="palette-list"
          aria-activedescendant={shown[current] ? `pal-${shown[current].id}` : undefined}
          placeholder="Search songs, batches, styles, pages…"
          className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none"
        />
        <kbd className="rounded border px-1.5 text-[11px] text-muted-foreground">Esc</kbd>
      </div>
      <ul ref={list} id="palette-list" role="listbox" aria-label="Results" className="max-h-[min(60vh,26rem)] overflow-y-auto p-2">
        {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted-foreground">Nothing matches &ldquo;{q}&rdquo;.</li>}
        {shown.map((e, i) => (
          <li key={e.id} role="presentation">
            {(i === 0 || shown[i - 1].group !== e.group) && (
              <div className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{e.group}</div>
            )}
            <div
              id={`pal-${e.id}`}
              role="option"
              aria-selected={i === current}
              data-index={i}
              onMouseMove={() => setActive(i)}
              onClick={() => run(e)}
              className={cn("flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm", i === current && "bg-secondary")}
            >
              <e.Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{e.label}</span>
              {e.hint && <span className="shrink-0 text-xs text-muted-foreground">{e.hint}</span>}
              {i === current &&
                (e.group === "Actions" ? (
                  <CornerDownLeft className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                ) : (
                  <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                ))}
            </div>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
