"use client";

import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmChoice, ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ActionMenu } from "@/components/ui/menu";

type Attachments = { videos: number; rendering: number; scheduledPosts: number; sentPosts: number };

/** The song page's "⋯" menu: archive or restore, and delete with a choice about its videos. */
export function SongActions({ songId, title, archived, onChanged }: { songId: string; title: string; archived: boolean; onChanged: () => void }) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const [attached, setAttached] = useState<Attachments | null>(null);
  const [keepVideos, setKeepVideos] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function setArchived(value: boolean) {
    await fetch(`/api/songs/${songId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived: value }),
    });
    onChanged();
  }

  async function openDelete() {
    setError(null);
    setKeepVideos(true);
    setAttached(null);
    setDeleting(true);
    const res = await fetch(`/api/songs/${songId}/attachments`);
    if (res.ok) setAttached(await res.json());
  }

  async function confirmDelete() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/songs/${songId}?videos=${keepVideos ? "keep" : "delete"}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Could not delete the song.");
    setDeleting(false);
    router.push("/");
  }

  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  return (
    <>
      <ActionMenu
        outline
        items={[
          archived
            ? { label: "Restore song", icon: ArchiveRestore, onSelect: () => setArchived(false) }
            : { label: "Archive song", icon: Archive, onSelect: () => setArchived(true) },
          { label: "Delete song…", icon: Trash2, destructive: true, onSelect: openDelete },
        ]}
      />

      <ConfirmDialog
        open={deleting}
        title={`Delete “${title}”?`}
        onClose={() => setDeleting(false)}
        facts={
          !attached
            ? ["Checking what uses this song…"]
            : [
                attached.videos === 0
                  ? "It has no videos."
                  : `It has ${plural(attached.videos, "video")}${attached.scheduledPosts > 0 ? `, with ${plural(attached.scheduledPosts, "post")} not sent yet` : ""}${attached.sentPosts > 0 ? ` and ${plural(attached.sentPosts, "post")} already sent` : ""}.`,
                "The song, its lyrics timing and its audio files are deleted. This can't be undone.",
                attached.rendering > 0 && "Wait until this song's videos have finished rendering.",
              ]
        }
        safer={
          archived
            ? undefined
            : {
                label: "Archive instead",
                icon: Archive,
                onClick: () => {
                  setDeleting(false);
                  setArchived(true);
                },
              }
        }
        action={{ label: "Delete song", icon: Trash2, onClick: confirmDelete, disabled: !attached || attached.rendering > 0 }}
        busy={busy}
        error={error}
      >
        {attached && attached.videos > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 font-medium">What should happen to the videos?</legend>
            <ConfirmChoice name="song-videos" checked={keepVideos} onSelect={() => setKeepVideos(true)} title="Keep the videos">
              The MP4s stay playable, downloadable and postable. They just can&apos;t be re-rendered.
            </ConfirmChoice>
            <ConfirmChoice name="song-videos" checked={!keepVideos} onSelect={() => setKeepVideos(false)} title="Delete the videos too">
              Their MP4s are deleted
              {attached.scheduledPosts > 0 ? " and posts not sent yet are cancelled" : ""}.
              {attached.sentPosts > 0 ? " Sent posts keep their numbers on the dashboard." : ""}
            </ConfirmChoice>
          </fieldset>
        )}
      </ConfirmDialog>
    </>
  );
}

