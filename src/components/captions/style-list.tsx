"use client";

import { Copy, FolderOpen, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { DEFAULT_CAPTION_SETTINGS, type CaptionSettings } from "@/lib/caption-settings";
import { FALLBACK_FONT, type FontInfo } from "@/lib/fonts";
import { sampleWords } from "@/remotion/timeline";
import { StyleThumbnail } from "./style-thumbnail";
import { PageSkeleton } from "@/components/ui/skeleton";
import { AssetCard, CARD_GRID } from "@/components/ui/asset-card";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";

type Style = { id: string; name: string; fontId: string | null; settings: CaptionSettings };

const APPEAR = { one: "One word", building: "Building up", whole: "Whole line" } as const;

export function StyleList() {
  const router = useRouter();
  const [styles, setStyles] = useState<Style[] | null>(null);
  const [fonts, setFonts] = useState<FontInfo[]>([]);
  const [deleting, setDeleting] = useState<Style | null>(null);
  const words = useMemo(() => sampleWords(), []);

  const load = async () => {
    const [s, f] = await Promise.all([fetch("/api/caption-styles"), fetch("/api/fonts")]);
    if (f.ok) setFonts(await f.json());
    setStyles(s.ok ? await s.json() : []);
  };
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, []);

  async function create(from?: Style) {
    const res = await fetch("/api/caption-styles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        from
          ? { name: `${from.name} copy`, fontId: from.fontId, settings: from.settings }
          : { name: "New style", fontId: fonts[0]?.id ?? null, settings: DEFAULT_CAPTION_SETTINGS },
      ),
    });
    if (res.ok) router.push(`/captions/${(await res.json()).id}`);
    else toast({ title: (await res.json().catch(() => null))?.error ?? "Couldn't make the style.", variant: "error" });
  }

  async function remove(st: Style) {
    setDeleting(null);
    const res = await fetch(`/api/caption-styles/${st.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast({ title: (await res.json().catch(() => null))?.error ?? "Couldn't delete the style.", variant: "error" });
      return;
    }
    toast({ title: `"${st.name}" deleted` });
    load();
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Caption styles</h1>
          <p className="text-sm text-muted-foreground">Each style sets the font, the emphasis words and how captions move.</p>
        </div>
        <Button onClick={() => create()}>
          <Plus aria-hidden /> New style
        </Button>
      </div>
      {styles === null ? (
        <PageSkeleton cards={4} />
      ) : styles.length === 0 ? (
        <p className="text-sm text-muted-foreground">No caption styles yet. Make one to get started.</p>
      ) : (
        <ul className={CARD_GRID}>
          {styles.map((st, i) => {
            const font = fonts.find((f) => f.id === st.fontId) ?? FALLBACK_FONT;
            const fontName = fonts.find((f) => f.id === st.fontId)?.name ?? "TikTok Sans";
            return (
              <li key={st.id}>
                <AssetCard
                  href={`/captions/${st.id}`}
                  openLabel={`Open caption style ${st.name}`}
                  style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
                  media={<StyleThumbnail words={words} style={st.settings} font={font} />}
                  title={st.name}
                  status={`${fontName} · ${APPEAR[st.settings.motion.appear]}`}
                  menu={[
                    { label: "Open", icon: FolderOpen, href: `/captions/${st.id}` },
                    { label: "Duplicate", icon: Copy, onSelect: () => create(st) },
                    { label: "Delete…", icon: Trash2, destructive: true, onSelect: () => setDeleting(st) },
                  ]}
                />
              </li>
            );
          })}
        </ul>
      )}
      {deleting && (
        <Dialog open onClose={() => setDeleting(null)} title={`Delete "${deleting.name}"?`}>
          <p className="text-sm text-muted-foreground">
            Videos already made keep their captions. Recipes and new videos can&apos;t use it any more. To try changes without losing it, duplicate it
            instead.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Keep it
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                const st = deleting;
                setDeleting(null);
                create(st);
              }}
            >
              <Copy aria-hidden /> Duplicate instead
            </Button>
            <Button variant="destructive" onClick={() => remove(deleting)}>
              Delete
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
