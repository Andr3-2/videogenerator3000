"use client";

import { Square } from "lucide-react";
import { useState } from "react";
import { refreshStatus } from "@/components/shell/status";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";

/**
 * Stop transcribing or analysing a song (POST /api/songs/[id]/stop). There's no pause: the models can't carry on
 * halfway, so a stopped job starts from the beginning next time.
 */
export function StopAnalysis({ songId, status, hasWords, onStopped }: { songId: string; status: "transcribing" | "analysing"; hasWords: boolean; onStopped: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [sending, setSending] = useState(false);
  const what = status === "transcribing" ? "transcribing" : "analysing";

  async function stop() {
    setSending(true);
    const res = await fetch(`/api/songs/${songId}/stop`, { method: "POST" });
    setSending(false);
    setConfirm(false);
    if (res.ok) toast(status === "transcribing" ? "Transcribing stopped" : "Analysis stopped");
    else toast({ title: (await res.json().catch(() => null))?.error ?? "That didn't work.", variant: "error" });
    refreshStatus();
    onStopped();
  }

  return (
    <>
      <Button variant="outline" size="sm" disabled={sending} onClick={() => setConfirm(true)}>
        <Square aria-hidden /> Stop
      </Button>
      {confirm && (
        <Dialog open onClose={() => setConfirm(false)} title={`Stop ${what}?`}>
          <p className="text-sm">
            What it has done so far is thrown away, and it starts from the beginning next time.{" "}
            {status === "analysing" && hasWords
              ? "The song keeps the word timings it had before."
              : status === "analysing"
                ? "The song goes back to waiting for its analysis."
                : "The song keeps the lyrics it had, if any."}
          </p>
          <div className="flex justify-end gap-2 border-t pt-4">
            <Button variant="outline" onClick={() => setConfirm(false)}>
              Keep going
            </Button>
            <Button variant="destructive" disabled={sending} onClick={stop}>
              <Square aria-hidden /> Stop {what}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
