"use client";

import { Check, ExternalLink, KeyRound, Link2, Search, TriangleAlert } from "lucide-react";
import { MediaControls } from "@/components/media-controls";
import { PlayerSurface } from "@/components/player-surface";
import { usePauseWhenHidden } from "@/lib/use-pause-when-hidden";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Segmented } from "@/components/captions/controls";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import type { StockVideo, Shape } from "@/lib/stock";
import { useRouter } from "next/navigation";
import { CLIP_MAX_MS, DEFAULT_FRAMING } from "@/lib/clip-framing";
import { MAX_SOURCE_MS, pieces } from "@/lib/cut-pieces";
import { formatMs } from "@/lib/utils";
import { useHover } from "@/lib/use-hover";
import { FramingEditor, type Framing } from "./framing-editor";
import { MoodPicker, useMoodChoice, type Mood } from "./mood-picker";
import { TimeInput } from "@/components/time-input";

type SearchResult = { results: StockVideo[]; sources: { pexels?: boolean; pixabay?: boolean; youtube?: boolean }; errors: string[] };

const SITE: Record<StockVideo["source"], string> = { pexels: "Pexels", pixabay: "Pixabay", youtube: "YouTube" };
type SongOption = { id: string; title: string; analysisStatus: string };

/** `inSetup`: inside the setup guide, which can't be left: no links to Settings or to a new source's page. */
export function StockBrowser({ moods, initialQuery, onKept, inSetup = false }: { moods: Mood[]; initialQuery: string; onKept: () => void; inSetup?: boolean }) {
  const [q, setQ] = useState(initialQuery);
  const [term, setTerm] = useState(initialQuery);
  const [shape, setShape] = useState<Shape>("any");
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<StockVideo[]>([]);
  const [sources, setSources] = useState<SearchResult["sources"] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [kept, setKept] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<StockVideo | null>(null);
  const [keys, setKeys] = useState<{ pexels: string | null; pixabay: string | null; youtube: string | null } | null>(null);
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);

  async function openLink() {
    setLinkBusy(true);
    setLinkError(null);
    const res = await fetch(`/api/stock/youtube?${new URLSearchParams({ url: link })}`);
    setLinkBusy(false);
    const data = await res.json().catch(() => null);
    if (!res.ok) return setLinkError(data?.error ?? "Couldn't open that link.");
    const v = data as StockVideo;
    const inLib = await fetch(`/api/stock/in-library?ids=${encodeURIComponent(`youtube:${v.id}`)}`);
    if (inLib.ok && ((await inLib.json()) as string[]).length) setKept((prev) => new Set([...prev, `youtube:${v.id}`]));
    setOpen(v);
  }

  useEffect(() => {
    const t = setTimeout(async () => {
      const res = await fetch("/api/settings/stock");
      if (res.ok) setKeys(await res.json());
    }, 0);
    return () => clearTimeout(t);
  }, []);

  const run = useCallback(async (term: string, shape: Shape, page: number) => {
    if (!term.trim()) return;
    setLoading(true);
    const res = await fetch(`/api/stock/search?${new URLSearchParams({ q: term, shape, page: String(page) })}`);
    setLoading(false);
    if (!res.ok) return setErrors(["The search failed."]);
    const data: SearchResult = await res.json();
    setSources(data.sources);
    setErrors(data.errors);
    setResults((prev) => (page === 1 ? data.results : [...prev, ...data.results.filter((r) => !prev.some((p) => p.source === r.source && p.id === r.id))]));
    // Mark results already in the library.
    const ids = data.results.map((r) => `${r.source}:${r.id}`).join(",");
    if (ids) {
      const inLib = await fetch(`/api/stock/in-library?ids=${encodeURIComponent(ids)}`);
      if (inLib.ok) {
        const list: string[] = await inLib.json();
        setKept((prev) => new Set([...prev, ...list]));
      }
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => run(term, shape, page), 0);
    return () => clearTimeout(t);
  }, [term, shape, page, run]);

  const noKeys = keys && !keys.pexels && !keys.pixabay && !keys.youtube;

  const pasteLink = (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (link.trim()) openLink();
      }}
    >
      <div className="flex flex-wrap gap-2">
        <label className="flex h-10 min-w-64 flex-1 items-center gap-2 rounded-md border bg-card px-3">
          <Link2 className="size-4 text-muted-foreground" aria-hidden />
          <input
            type="url"
            aria-label="YouTube link"
            placeholder="Or paste a YouTube link"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
        </label>
        <Button type="submit" variant="outline" disabled={linkBusy || !link.trim()}>
          {linkBusy ? <Spinner aria-hidden /> : null} Open
        </Button>
      </div>
      {linkError && <p className="text-sm text-red-700">{linkError}</p>}
    </form>
  );

  const dialog = open && (
    <StockDialog
      video={open}
      moods={moods}
      alreadyKept={kept.has(`${open.source}:${open.id}`)}
      inSetup={inSetup}
      onClose={() => setOpen(null)}
      onKept={() => {
        setKept((prev) => new Set([...prev, `${open.source}:${open.id}`]));
        setOpen(null);
        onKept();
      }}
    />
  );

  if (noKeys) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col items-start gap-3 rounded-xl border bg-card p-6">
          <KeyRound className="size-6 text-muted-foreground" aria-hidden />
          <p className="font-medium">Add a key to search Pexels, Pixabay or YouTube</p>
          <p className="text-sm text-muted-foreground">
            {inSetup
              ? "All three are free: go Back to the Stock keys step to add one. Without a key you can still paste a YouTube link below."
              : "All three are free: copy an API key from the site and paste it in Settings. One is enough; with more, results are mixed."}
          </p>
          {!inSetup && (
            <Link href="/settings" className={buttonVariants()}>
              Open Settings
            </Link>
          )}
        </div>
        {pasteLink}
        {dialog}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setTerm(q.trim());
        }}
      >
        <label className="flex h-10 min-w-64 flex-1 items-center gap-2 rounded-md border bg-card px-3">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          <input
            type="search"
            aria-label="Search stock footage"
            placeholder="Search stock footage, e.g. city night rain"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
        </label>
        <Button type="submit">Search</Button>
        <div className="w-full sm:w-auto">
          <Segmented
            label="Shape"
            value={shape}
            onChange={(s) => {
              setPage(1);
              setShape(s);
            }}
            options={[
              { value: "any", label: "Any" },
              { value: "vertical", label: "Vertical" },
              { value: "square", label: "Square" },
              { value: "horizontal", label: "Horizontal" },
            ]}
          />
        </div>
      </form>

      {pasteLink}

      {errors.length > 0 && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {errors.join(" ")}{" "}
          {inSetup ? (
            "Check the keys in the Stock keys step."
          ) : (
            <Link href="/settings" className="underline">
              Check the keys in Settings
            </Link>
          )}
          .
        </p>
      )}
      {!term && <p className="text-sm text-muted-foreground">Search for a mood, place or subject. Hover to play a clip; click it to keep it in your library.</p>}
      {term && !loading && results.length === 0 && errors.length === 0 && <p className="text-sm text-muted-foreground">Nothing found for &ldquo;{term}&rdquo;. Try other words or another shape.</p>}

      <ul className="columns-[170px] gap-3">
        {results.map((v) => (
          <li key={`${v.source}:${v.id}`} className="mb-3 break-inside-avoid">
            <StockCard video={v} kept={kept.has(`${v.source}:${v.id}`)} onOpen={() => setOpen(v)} />
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm text-muted-foreground">
        <span>
          {sources?.pexels && (
            <a href="https://www.pexels.com" target="_blank" rel="noreferrer" className="font-medium text-foreground underline">
              Videos by Pexels
            </a>
          )}
          {sources?.pexels && sources?.pixabay && " · "}
          {sources?.pixabay && (
            <a href="https://pixabay.com" target="_blank" rel="noreferrer" className="font-medium text-foreground underline">
              Videos from Pixabay
            </a>
          )}
          {sources?.youtube && (sources?.pexels || sources?.pixabay) && " · "}
          {sources?.youtube && <span>YouTube videos belong to their creators</span>}
        </span>
        {results.length > 0 && (
          <Button variant="outline" onClick={() => setPage(page + 1)} disabled={loading || page >= 20}>
            {loading ? <Spinner aria-hidden /> : null} Load more
          </Button>
        )}
      </div>

      {dialog}
    </div>
  );
}

function StockCard({ video, kept, onOpen }: { video: StockVideo; kept: boolean; onOpen: () => void }) {
  const { hover, props: hoverProps } = useHover();
  return (
    <button
      type="button"
      onClick={onOpen}
      {...hoverProps}
      aria-label={`${video.tags || "Stock clip"} by ${video.author} on ${SITE[video.source]}`}
      className="group relative block w-full overflow-hidden rounded-lg border bg-zinc-900 focus-visible:outline-2"
      style={{ aspectRatio: `${video.width} / ${video.height}` }}
    >
      {video.thumbnail ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={video.thumbnail} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
      ) : (
        <video src={video.previewUrl} preload="metadata" muted className="absolute inset-0 size-full object-cover" />
      )}
      {hover && video.previewUrl && <video src={video.previewUrl} autoPlay muted loop playsInline className="absolute inset-0 size-full object-cover" />}
      <span className="absolute left-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[11px] text-white">{SITE[video.source]}</span>
      {video.source === "youtube" && <LicenceBadge licence={video.licence} className="absolute bottom-1.5 left-1.5" />}
      <span className="absolute bottom-1.5 right-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[11px] tabular-nums text-white">{formatMs(video.durationMs).split(".")[0]}</span>
      {kept && (
        <span className="absolute right-1.5 top-1.5 inline-flex items-center gap-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[11px] font-medium text-white">
          <Check className="size-3" aria-hidden /> In library
        </span>
      )}
    </button>
  );
}

function StockDialog({
  video,
  moods,
  alreadyKept,
  inSetup,
  onClose,
  onKept,
}: {
  video: StockVideo;
  moods: Mood[];
  alreadyKept: boolean;
  inSetup: boolean;
  onClose: () => void;
  onKept: () => void;
}) {
  const { selected, newNames, picker } = useMoodChoice();
  const [framing, setFraming] = useState<Framing>(DEFAULT_FRAMING);
  const [songs, setSongs] = useState<SongOption[]>([]);
  const [songId, setSongId] = useState("");
  const [part, setPart] = useState<{ startMs: number; endMs: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const youtube = video.source === "youtube";
  // YouTube: which stretch to keep (clips are at most 60 s).
  const router = useRouter();
  const durationS = video.durationMs ? Math.floor(video.durationMs / 1000) : null;
  const [startS, setStartS] = useState(0);
  const [endS, setEndS] = useState(() => Math.min(30, durationS ?? 30));
  // "one": a single clip of at most 60 s; otherwise the part is cut into clips of that many seconds.
  const [make, setMake] = useState<"one" | "5" | "10" | "15">("one");
  const from = Math.min(startS, endS);
  const to = Math.max(startS, endS);
  const partS = to - from;
  const tooLongForOne = partS * 1000 > CLIP_MAX_MS;
  const mode = make === "one" && tooLongForOne ? "10" : make;
  const partCount = mode === "one" ? 1 : pieces(from * 1000, to * 1000, Number(mode) * 1000).length;
  const tooLong = partS * 1000 > MAX_SOURCE_MS;
  const audio = useRef<HTMLAudioElement>(null);
  const clipVideo = useRef<HTMLVideoElement>(null);
  usePauseWhenHidden(audio);
  usePauseWhenHidden(clipVideo);

  useEffect(() => {
    const t = setTimeout(async () => {
      const res = await fetch("/api/songs");
      if (res.ok) setSongs(((await res.json()) as SongOption[]).filter((s) => s.analysisStatus === "ready"));
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // Play the chosen song's last part (or its start) over the clip, looping.
  useEffect(() => {
    let stop = false;
    const t = setTimeout(async () => {
      if (!songId) {
        audio.current?.pause();
        setPart(null);
        return;
      }
      const res = await fetch(`/api/songs/${songId}`);
      if (!res.ok || stop) return;
      const song = await res.json();
      const lastPart = song.parts?.find((p: { id: string }) => p.id === song.lastBuild?.partId) ?? song.parts?.[0];
      setPart(lastPart ? { startMs: lastPart.startMs, endMs: lastPart.endMs } : { startMs: 0, endMs: 30_000 });
    }, 0);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [songId]);

  useEffect(() => {
    const a = audio.current;
    if (!a || !part) return;
    a.currentTime = part.startMs / 1000;
    a.play().catch(() => undefined);
    const loop = () => a.currentTime * 1000 >= part.endMs && (a.currentTime = part.startMs / 1000);
    a.addEventListener("timeupdate", loop);
    return () => a.removeEventListener("timeupdate", loop);
  }, [part]);

  // The song plays and pauses with the clip (the stock previews have no sound of their own).
  useEffect(() => {
    const v = clipVideo.current;
    if (!v) return;
    const play = () => {
      if (part) audio.current?.play().catch(() => undefined);
    };
    const pause = () => audio.current?.pause();
    v.addEventListener("play", play);
    v.addEventListener("pause", pause);
    return () => {
      v.removeEventListener("play", play);
      v.removeEventListener("pause", pause);
    };
  }, [part]);

  async function keep() {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/clips/stock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: video.source,
        id: video.id,
        pageUrl: video.pageUrl,
        author: video.author,
        authorUrl: video.authorUrl,
        width: video.width,
        height: video.height,
        downloadUrl: video.downloadUrl,
        tags: video.tags,
        moodIds: selected,
        moodNames: newNames,
        ...framing,
        ...(youtube
          ? { startMs: from * 1000, endMs: to * 1000, licence: video.licence ?? "unknown", ...(mode === "one" ? {} : { pieceMs: Number(mode) * 1000 }) }
          : {}),
      }),
    });
    setSaving(false);
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Could not keep the clip.");
    audio.current?.pause();
    onKept();
    // Cut into clips: open the new source, where the download and the clips show up (not in the setup guide, which lists it itself).
    const data = await res.json().catch(() => null);
    if (youtube && mode !== "one" && data?.id && !data.alreadyInLibrary && !inSetup) router.push(`/library/${data.id}`);
  }

  const hasMood = selected.length + newNames.length > 0;

  return (
    <Dialog
      open
      onClose={() => {
        audio.current?.pause();
        onClose();
      }}
      title={youtube ? video.tags : video.tags ? video.tags.split(",").slice(0, 4).join(", ") : "Stock clip"}
      className="w-[min(50rem,calc(100vw-2rem))]"
    >
      <div className="flex flex-wrap gap-5">
        <div className="flex w-full max-w-72 flex-col gap-2">
          {youtube ? (
            <YouTubePreview id={video.id} startS={from} endS={Math.max(to, from + 1)} width={video.width} height={video.height} />
          ) : (
            <>
              <PlayerSurface target={clipVideo} className="cursor-pointer overflow-hidden rounded-lg border bg-black">
                <video
                  ref={clipVideo}
                  src={video.previewUrl}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="block w-full"
                  style={{ aspectRatio: `${video.width} / ${video.height}` }}
                />
              </PlayerSurface>
              <MediaControls target={clipVideo} />
            </>
          )}
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted-foreground">Play over a song</span>
            <select value={songId} onChange={(e) => setSongId(e.target.value)} className="h-9 rounded-md border bg-card px-2">
              <option value="">No sound</option>
              {songs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </label>
          {songId && <audio ref={audio} src={`/api/songs/${songId}/audio`} preload="auto" />}
          <p className="text-xs text-muted-foreground">
            {youtube ? "" : `${video.width} × ${video.height} · `}
            {video.durationMs ? `${formatMs(video.durationMs).split(".")[0]} · ` : ""}by{" "}
            <a href={video.authorUrl} target="_blank" rel="noreferrer" className="underline">
              {video.author}
            </a>{" "}
            on{" "}
            <a href={video.pageUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline">
              {SITE[video.source]} <ExternalLink className="size-3" aria-hidden />
            </a>
          </p>
        </div>
        <div className="flex min-w-64 flex-1 flex-col gap-5">
          {youtube && <LicenceNote licence={video.licence} author={video.author} />}
          {alreadyKept &&
            (youtube ? (
              <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                Part of this video is already in your library. The same start adds these moods to that clip; another start makes a new clip.
              </p>
            ) : (
              <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Already in your library. Keeping it again adds these moods to it.</p>
            ))}
          {youtube && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Part to keep</span>
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="text-muted-foreground">Start</span>
                  <TimeInput label="Start (minutes:seconds)" seconds={startS} max={durationS ?? undefined} onChange={setStartS} />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="text-muted-foreground">End</span>
                  <TimeInput label="End (minutes:seconds)" seconds={endS} max={durationS ?? undefined} onChange={setEndS} />
                </label>
                {durationS && (
                  <Button
                    variant="outline"
                    className="h-9"
                    onClick={() => {
                      setStartS(0);
                      setEndS(durationS);
                      if (durationS > 60 && make === "one") setMake("10");
                    }}
                  >
                    Whole video ({formatMs(durationS * 1000).split(".")[0]})
                  </Button>
                )}
              </div>
              <Segmented
                label="Make"
                value={mode}
                onChange={setMake}
                options={[
                  ...(tooLongForOne ? [] : [{ value: "one" as const, label: "One clip" }]),
                  { value: "5", label: "5 s clips" },
                  { value: "10", label: "10 s clips" },
                  { value: "15", label: "15 s clips" },
                ]}
              />
              {tooLong ? (
                <p className="text-sm text-red-700">That&apos;s longer than 15 minutes. Choose a shorter part.</p>
              ) : mode === "one" ? (
                <p className="text-xs text-muted-foreground">One {partS} s clip. Only this part is downloaded; the preview loops it.</p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Downloads {formatMs(partS * 1000).split(".")[0]} and cuts it into <strong className="text-foreground">{partCount}</strong> clips, kept together as a
                  source in the Library. You can cut more from it later.
                </p>
              )}
            </div>
          )}
          <MoodPicker label="Moods (at least one)" moods={moods} {...picker} />
          {!alreadyKept && (
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Framing</span>
              <FramingEditor image={video.thumbnail} width={video.width} height={video.height} value={framing} onChange={setFraming} />
            </div>
          )}
        </div>
      </div>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
        {!hasMood && <span className="mr-auto text-sm text-muted-foreground">Pick a mood so builds can find this clip.</span>}
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={keep} disabled={saving || !hasMood || (youtube && (tooLong || partS < 1 || partCount === 0))}>
          <Check aria-hidden /> {saving ? "Keeping…" : youtube && mode !== "one" ? `Keep and cut into ${partCount} clips` : alreadyKept ? "Add moods" : "Keep in library"}
        </Button>
      </div>
    </Dialog>
  );
}

function LicenceBadge({ licence, className }: { licence: StockVideo["licence"]; className?: string }) {
  if (licence === "cc") return <span className={`rounded bg-emerald-600 px-1.5 py-0.5 text-[11px] font-medium text-white ${className ?? ""}`}>CC BY</span>;
  if (licence === "standard")
    return (
      <span className={`inline-flex items-center gap-1 rounded bg-amber-500 px-1.5 py-0.5 text-[11px] font-medium text-black ${className ?? ""}`}>
        <TriangleAlert className="size-3" aria-hidden /> Copyrighted
      </span>
    );
  return null;
}

function LicenceNote({ licence, author }: { licence: StockVideo["licence"]; author: string }) {
  if (licence === "cc")
    return (
      <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
        Creative Commons (CC BY): free to reuse, as long as you credit {author} in the post.
      </p>
    );
  return (
    <p className="flex gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        {licence === "standard" ? "All rights reserved by its creator." : "Licence unknown (add a YouTube key in Settings to see it)."} Posting it can get your
        video claimed, muted or taken down. Use it only if it&apos;s yours or you have permission.
      </span>
    </p>
  );
}

/** YouTube's own player, muted, looping the chosen part. */
function YouTubePreview({ id, startS, endS, width, height }: { id: string; startS: number; endS: number; width: number; height: number }) {
  const params = new URLSearchParams({
    autoplay: "1",
    mute: "1",
    controls: "0",
    loop: "1",
    playlist: id, // loop needs the playlist set to the video itself
    start: String(startS),
    end: String(endS),
    playsinline: "1",
    modestbranding: "1",
    rel: "0",
  });
  return (
    <iframe
      key={`${startS}-${endS}`}
      src={`https://www.youtube-nocookie.com/embed/${id}?${params}`}
      title="YouTube preview"
      allow="autoplay; encrypted-media; picture-in-picture"
      className="w-full rounded-lg border bg-black"
      style={{ aspectRatio: `${width} / ${height}`, maxHeight: "28rem" }}
    />
  );
}
