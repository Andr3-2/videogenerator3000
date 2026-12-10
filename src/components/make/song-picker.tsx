"use client";

import { Music } from "lucide-react";
import Link from "next/link";
import { AssetPicker } from "@/components/asset-picker";
import { formatMs } from "@/lib/utils";
import { SongPickPreview } from "./pick-previews";

export type PickableSong = { id: string; title: string; durationMs: number | null; analysisStatus: string };

/**
 * The first choice of the Generate pages: one of the band's songs (the shared picker). Songs not analysed yet are
 * shown but can't be picked (their lyrics and beats aren't known). Space plays the picked (or focused) song.
 */
export function SongPicker({
  songs,
  value,
  onChange,
  action,
}: {
  songs: PickableSong[];
  value: string | null;
  onChange: (id: string) => void;
  /** The step's buttons, beside the search. */
  action?: React.ReactNode;
}) {
  return (
    <AssetPicker
      what="songs"
      items={songs.map((s) => ({
        id: s.id,
        name: s.title,
        meta: formatMs(s.durationMs ?? 0).split(".")[0],
        disabledReason: s.analysisStatus === "ready" ? undefined : "Not analysed yet",
      }))}
      value={value ? [value] : []}
      onPick={onChange}
      icon={<Music className="size-5" aria-hidden />}
      minCard={180}
      action={action}
      preview={(item) => <SongPickPreview songId={item.id} title={item.name} />}
      empty={
        <>
          No songs yet:{" "}
          <Link href="/" className="underline underline-offset-2">
            upload one under Songs
          </Link>
          .
        </>
      }
    />
  );
}
