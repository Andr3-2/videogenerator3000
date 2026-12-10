"use client";

import { ArrowLeft, Music } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { MakeVideo, MAKE_STEP_LABELS } from "./make-video";
import { SongPicker, type PickableSong } from "./song-picker";
import { StepPill } from "./step-pill";
import { StepNav } from "./step-nav";

/** Generate clips: pick a song (step 1), then the song's steps (MakeVideo) with the song as a finished first step. */
export function GenerateClips({ songId }: { songId: string | null }) {
  if (songId) return <MakeVideo songId={songId} />;
  return <PickSong />;
}

function PickSong() {
  const router = useRouter();
  const [songs, setSongs] = useState<PickableSong[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/songs")
      .then((r) => (r.ok ? r.json() : []))
      .then((s) => alive && setSongs(s))
      .catch(() => alive && setSongs([]));
    return () => {
      alive = false;
    };
  }, []);
  return (
    <div className="flex flex-col gap-6">
      <Link href="/videos" className="inline-flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Videos
      </Link>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Generate clips</h1>
        <ol className="mt-3 flex flex-wrap gap-2 text-sm" aria-label="Steps">
          <StepPill n={1} label="Song" state="current" />
          <StepPill n={2} label={MAKE_STEP_LABELS.cut} state="later" />
          <StepPill n={3} label={MAKE_STEP_LABELS.style} state="later" />
          <StepPill n={4} label={MAKE_STEP_LABELS.look} state="later" />
        </ol>
      </div>
      <section className="flex flex-col gap-3 animate-rise-in">
        <h2 className="flex items-center gap-2.5 text-lg font-semibold">
          <Music className="size-4 text-muted-foreground" aria-hidden /> Pick a song
        </h2>
        {songs === null ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : (
          <SongPicker
            songs={songs}
            value={picked}
            onChange={setPicked}
            action={<StepNav onNext={() => picked && router.push(`/make?song=${picked}`)} nextDisabled={!picked} hint={picked ? null : "Pick a song."} />}
          />
        )}
      </section>
    </div>
  );
}
