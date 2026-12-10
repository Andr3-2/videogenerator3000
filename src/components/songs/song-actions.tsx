"use client";

import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ActionMenu } from "@/components/ui/menu";

type Attachments = { videos: number; rendering: number; scheduledPosts: number; sentPosts: number };

/** The song page's "⋯" menu: archive or restore, and delete with a choice about its videos. */
export function SongActions({ songId, title, archived, onChanged }: { songId: string; title: string; archived: boolean; onChanged: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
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
    dialog.current?.showModal();
    const res = await fetch(`/api/songs/${songId}/attachments`);
    if (res.ok) setAttached(await res.json());
  }

  async function confirmDelete() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/songs/${songId}?videos=${keepVideos ? "keep" : "delete"}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Could not delete the song.");
    dialog.current?.close();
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

      <dialog
        ref={dialog}
        aria-labelledby="delete-title"
        className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border bg-card p-0 text-foreground shadow-xl"
      >
        <div className="flex flex-col gap-4 p-5">
          <h2 id="delete-title" className="text-lg font-semibold">
            Delete &ldquo;{title}&rdquo;?
          </h2>
          {!attached ? (
            <p className="text-sm text-muted-foreground">Checking what uses this song…</p>
          ) : attached.videos === 0 ? (
            <p className="text-sm">The song, its lyrics timing and its audio files will be deleted. It has no videos. This can&apos;t be undone.</p>
          ) : (
            <>
              <p className="text-sm">
                This song has {plural(attached.videos, "video")}
                {attached.scheduledPosts > 0 && <>, with {plural(attached.scheduledPosts, "post")} not sent yet</>}
                {attached.sentPosts > 0 && <> and {plural(attached.sentPosts, "post")} already sent</>}. What should happen to the videos?
              </p>
              <fieldset className="flex flex-col gap-2">
                <legend className="sr-only">The song&apos;s videos</legend>
                <Choice checked={keepVideos} onSelect={() => setKeepVideos(true)} title="Keep the videos">
                  The MP4s stay playable, downloadable and postable. They just can&apos;t be re-rendered.
                </Choice>
                <Choice checked={!keepVideos} onSelect={() => setKeepVideos(false)} title="Delete the videos too">
                  Their MP4s are deleted
                  {attached.scheduledPosts > 0 ? " and posts not sent yet are cancelled" : ""}.
                  {attached.sentPosts > 0 ? " Sent posts keep their numbers on the dashboard." : ""}
                </Choice>
              </fieldset>
              <p className="text-sm text-muted-foreground">
                The song, its lyrics timing and its audio files are deleted either way. This can&apos;t be undone.
              </p>
            </>
          )}
          {attached && attached.rendering > 0 && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">Wait until this song&apos;s videos have finished rendering.</p>
          )}
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => dialog.current?.close()}>
              Cancel
            </Button>
            {!archived && (
              <Button
                variant="outline"
                onClick={() => {
                  dialog.current?.close();
                  setArchived(true);
                }}
              >
                <Archive aria-hidden /> Archive instead
              </Button>
            )}
            <Button variant="destructive" onClick={confirmDelete} disabled={busy || !attached || attached.rendering > 0}>
              <Trash2 aria-hidden /> {busy ? "Deleting…" : "Delete song"}
            </Button>
          </div>
        </div>
      </dialog>
    </>
  );
}

function Choice({ checked, onSelect, title, children }: { checked: boolean; onSelect: () => void; title: string; children: React.ReactNode }) {
  return (
    <label className={cn("flex cursor-pointer gap-3 rounded-lg border p-3", checked && "border-primary bg-primary/5")}>
      <input type="radio" name="song-videos" checked={checked} onChange={onSelect} className="mt-1 accent-primary" />
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-sm text-muted-foreground">{children}</span>
      </span>
    </label>
  );
}
