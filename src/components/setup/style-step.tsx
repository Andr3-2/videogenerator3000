"use client";

import { Check } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleThumbnail } from "@/components/captions/style-thumbnail";
import { refreshStatus } from "@/components/shell/status";
import { toast } from "@/components/ui/toast";
import type { CaptionSettings } from "@/lib/caption-settings";
import { FALLBACK_FONT, type FontInfo } from "@/lib/fonts";
import { cn } from "@/lib/utils";
import { sampleWords } from "@/remotion/timeline";

type Style = { id: string; name: string; fontId: string | null; settings: CaptionSettings; starter: boolean };

// The setup guide's caption style step, without leaving the guide: pick one of the styles (the starters, or any made
// before). Picking one keeps it as yours (it's saved as it is, so it's no longer an untouched starter). Fine-tuning
// font, colours and motion is in Caption styles, after the setup.
export function StyleStep() {
  const [styles, setStyles] = useState<Style[] | null>(null);
  const [fonts, setFonts] = useState<FontInfo[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const words = useMemo(() => sampleWords(), []);

  const load = useCallback(async () => {
    const [s, f] = await Promise.all([fetch("/api/caption-styles"), fetch("/api/fonts")]);
    if (f.ok) setFonts(await f.json());
    setStyles(s.ok ? await s.json() : []);
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function pick(st: Style) {
    if (!st.starter || busy) return;
    setBusy(st.id);
    const res = await fetch(`/api/caption-styles/${st.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: st.name }),
    });
    setBusy(null);
    if (!res.ok) return toast({ title: "Couldn't pick that style", variant: "error" });
    toast({ title: `"${st.name}" is yours` });
    await load();
    refreshStatus();
  }

  return (
    <div className="flex flex-col gap-4 text-sm">
      <p>
        A caption style sets how the lyrics look: font, colours, emphasis words and motion. Pick one to start with (you can pick more than one). You can change
        any of them, or make new ones, in Caption styles once the setup is done.
      </p>
      {styles === null ? (
        <div className="h-64 animate-pulse rounded-lg bg-secondary/60" aria-hidden />
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
          {styles.map((st) => {
            const mine = !st.starter;
            return (
              <li key={st.id}>
                <button
                  type="button"
                  onClick={() => pick(st)}
                  aria-pressed={mine}
                  disabled={busy !== null}
                  className={cn("group flex w-full flex-col gap-2 rounded-lg text-left focus-visible:outline-2", !mine && "cursor-pointer")}
                >
                  <span
                    className={cn(
                      "relative block overflow-hidden rounded-lg border bg-black shadow-sm transition",
                      mine ? "ring-2 ring-emerald-600 ring-offset-2 ring-offset-background" : "group-hover:shadow-md",
                    )}
                  >
                    <StyleThumbnail words={words} style={st.settings} font={fonts.find((f) => f.id === st.fontId) ?? FALLBACK_FONT} />
                    {mine && (
                      <span className="absolute right-2 top-2 grid size-6 animate-pop-in place-items-center rounded-full bg-emerald-600 text-white">
                        <Check className="size-4" aria-hidden />
                      </span>
                    )}
                  </span>
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium">{st.name}</span>
                    <span className="text-xs text-muted-foreground">{busy === st.id ? "Picking…" : mine ? "Yours" : "Pick"}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
