"use client";

import { Pause, Play, Square } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

type Target = { id: string; status: string; hasOriginal: boolean };

/** POST to one of a clip's control routes and say how it went. */
export async function clipAction(id: string, action: "pause" | "stop" | "retry", done: string) {
  const res = await fetch(`/api/clips/${id}/${action}`, { method: "POST" });
  if (res.ok) toast(done);
  else toast({ title: (await res.json().catch(() => null))?.error ?? "That didn't work.", variant: "error" });
  return res.ok;
}

/**
 * Pause / Resume and Stop for a clip being downloaded or converted (a source's page, Library cards). Stop asks
 * first, and offers Pause instead. `percent` is how far the bar shows (the download alone, for a source).
 */
export function DownloadControls({ clip, percent, onChange, size = "sm" }: { clip: Target; percent: number; onChange: () => void; size?: "sm" | "xs" }) {
  const [sending, setSending] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const paused = clip.status === "paused";
  const downloading = !clip.hasOriginal;
  const act = async (action: "pause" | "stop" | "retry", done: string) => {
    setSending(true);
    setConfirmStop(false);
    await clipAction(clip.id, action, done);
    setSending(false);
    onChange();
  };
  const what = downloading ? "download" : "conversion";
  const btn = size === "xs" ? "h-7 px-2 text-xs" : undefined;

  return (
    <>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" className={btn} disabled={sending} onClick={() => setConfirmStop(true)}>
          <Square aria-hidden /> Stop
        </Button>
        {paused ? (
          <Button size="sm" className={btn} disabled={sending} onClick={() => act("retry", downloading ? "Download resumed" : "Conversion resumed")}>
            <Play aria-hidden /> Resume
          </Button>
        ) : (
          <Button variant="outline" size="sm" className={btn} disabled={sending} onClick={() => act("pause", downloading ? "Download paused" : "Conversion paused")}>
            <Pause aria-hidden /> Pause
          </Button>
        )}
      </div>
      {confirmStop && (
        <ConfirmDialog
          title={`Stop this ${what}?`}
          onClose={() => setConfirmStop(false)}
          facts={[
            downloading && percent >= 1
              ? `The ${Math.floor(percent)}% downloaded so far is deleted.`
              : downloading
                ? "The download is cancelled."
                : "The conversion is cancelled; the original video is kept.",
            "It stays in the Library, so you can start it again later with Try again.",
            !paused && (downloading ? "Pause instead keeps what's downloaded, so you can carry on later." : "Pause instead lets you carry on later."),
          ]}
          safer={paused ? undefined : { label: "Pause instead", icon: Pause, onClick: () => act("pause", downloading ? "Download paused" : "Conversion paused") }}
          action={{ label: `Stop ${what}`, icon: Square, onClick: () => act("stop", downloading ? "Download stopped" : "Conversion stopped") }}
          busy={sending}
        />
      )}
    </>
  );
}
