"use client";

import { Thumbnail } from "@remotion/player";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { DEFAULT_CAPTION_SETTINGS, type CaptionSettings } from "@/lib/caption-settings";
import { FALLBACK_FONT, type FontInfo } from "@/lib/fonts";
import { CaptionVideo } from "@/remotion/caption-video";
import { FRAME, sampleWords } from "@/remotion/timeline";
import { PageSkeleton } from "@/components/ui/skeleton";

type Style = { id: string; name: string; fontId: string | null; settings: CaptionSettings };

const APPEAR = { one: "One word", building: "Building up", whole: "Whole line" } as const;

export function StyleList() {
  const router = useRouter();
  const [styles, setStyles] = useState<Style[] | null>(null);
  const [fonts, setFonts] = useState<FontInfo[]>([]);
  const words = useMemo(() => sampleWords(), []);

  useEffect(() => {
    const t = setTimeout(async () => {
      const [s, f] = await Promise.all([fetch("/api/caption-styles"), fetch("/api/fonts")]);
      if (f.ok) setFonts(await f.json());
      setStyles(s.ok ? await s.json() : []);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  async function create() {
    const res = await fetch("/api/caption-styles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "New style", fontId: fonts[0]?.id ?? null, settings: DEFAULT_CAPTION_SETTINGS }),
    });
    if (res.ok) router.push(`/captions/${(await res.json()).id}`);
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Caption styles</h1>
          <p className="text-sm text-muted-foreground">Each style sets the font, the emphasis words and how captions move.</p>
        </div>
        <Button onClick={create}>
          <Plus aria-hidden /> New style
        </Button>
      </div>
      {styles === null ? (
        <PageSkeleton cards={4} />
      ) : styles.length === 0 ? (
        <p className="text-sm text-muted-foreground">No caption styles yet. Make one to get started.</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4">
          {styles.map((st) => {
            const font = fonts.find((f) => f.id === st.fontId) ?? FALLBACK_FONT;
            const fontName = fonts.find((f) => f.id === st.fontId)?.name ?? "TikTok Sans";
            return (
              <li key={st.id}>
                <Link href={`/captions/${st.id}`} className="group flex flex-col gap-2 rounded-lg focus-visible:outline-2">
                  <div className="overflow-hidden rounded-lg border bg-black shadow-sm transition group-hover:shadow-md">
                    <Thumbnail
                      component={CaptionVideo}
                      inputProps={{ words, style: st.settings, font, audioSrc: null, audioStartMs: 0, background: "dark" }}
                      compositionWidth={FRAME.width}
                      compositionHeight={FRAME.height}
                      frameToDisplay={72}
                      durationInFrames={300}
                      fps={FRAME.fps}
                      style={{ width: "100%", aspectRatio: "9 / 16" }}
                    />
                  </div>
                  <div>
                    <div className="font-medium">{st.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {fontName} · {APPEAR[st.settings.motion.appear]}
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
