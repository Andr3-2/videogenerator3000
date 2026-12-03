"use client";

import { ArrowLeft, ArrowRight, Bell, Check, Clapperboard, CloudUpload, Film, KeyRound, Music, Rocket, Send, Type, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { BufferSettings } from "@/components/settings/buffer-settings";
import { HostingSettings } from "@/components/settings/hosting-settings";
import { PostingChoice } from "@/components/settings/posting-choice";
import { NotificationsToggle } from "@/components/settings/preferences";
import { StockKeys } from "@/components/settings/settings-view";
import { ClipsStep } from "@/components/setup/clips-step";
import { StyleStep } from "@/components/setup/style-step";
import { refreshStatus, setupProgress, useAppStatus, type AppStatus } from "@/components/shell/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { backward, clampStep, FLOW_START, forward, suggestedArtistName, type Flow } from "@/lib/setup-flow";
import { cn } from "@/lib/utils";

// The setup guide: an intro page (what the app does, how it works, the workflow), then everything the app needs before the
// first video, one step at a time in the workflow's order. Steps are followed in order with Next and Back (the list on
// the side only shows where you are; a step's number turns into a check once Next is pressed on it, src/lib/setup-flow.ts).
// The app's menu is hidden here (isFocusPage). It opens by itself on the very first run; afterwards "Finish setup" in the
// menu (until it's done or skipped), Settings and the quick search bring it back. Each step uses the same pieces as
// Settings, so nothing is set twice. The first step asks whether the band posts its videos or only makes them; only
// making them skips Buffer and video hosting.

type Setup = AppStatus["setup"];
/** `posting`: only for a band that posts its videos. */
type Step = { id: string; title: string; short: string; Icon: typeof Rocket; optional?: boolean; posting?: true; done: (s: Setup) => boolean };

const STEPS: Step[] = [
  { id: "use", title: "How will you use it?", short: "Make or post", Icon: Clapperboard, done: () => true },
  { id: "stock", title: "Stock footage keys", short: "Stock keys", Icon: KeyRound, optional: true, done: (s) => s.stock },
  { id: "clips", title: "Add some clips", short: "Clips", Icon: Film, done: (s) => s.clips > 0 },
  { id: "style", title: "Pick a caption style", short: "Caption style", Icon: Type, done: (s) => s.styles > 0 },
  { id: "song", title: "Upload your first song", short: "First song", Icon: Music, done: (s) => s.songs > 0 },
  { id: "buffer", title: "Connect Buffer to post", short: "Buffer", Icon: Send, posting: true, done: (s) => s.buffer },
  { id: "hosting", title: "Video hosting for Buffer", short: "Video hosting", Icon: CloudUpload, posting: true, done: (s) => s.hosting },
  { id: "finish", title: "Last touches", short: "Finish", Icon: Bell, done: (s) => s.done },
];

/** The workflow on the intro page, in the order the app is used. */
const WORKFLOW = [
  { Icon: Film, title: "Select clips", text: "Upload your own footage or find free stock, and tag it with moods." },
  { Icon: Type, title: "Make captions", text: "Design how the lyrics look: font, colours, emphasis and motion." },
  { Icon: Music, title: "Sync lyrics", text: "Upload a song: every word is timed for you; fix any line by tapping along." },
  { Icon: Clapperboard, title: "Make videos", text: "Render one video or a batch, cut to the beat. Star the best ones." },
  { Icon: Send, title: "Post them", text: "Schedule them to Instagram, YouTube and TikTok through Buffer, or download them." },
];

export function SetupWizard() {
  const status = useAppStatus();
  const router = useRouter();
  const [flow, setFlow] = useState<Flow>(FLOW_START);
  const setup = status?.setup;
  const steps = STEPS.filter((s) => setup?.posting !== false || !s.posting);
  const ids = steps.map((s) => s.id);
  const at = clampStep(flow.at, ids);
  const step = at >= 0 ? steps[at] : null;
  const progress = setup ? setupProgress(setup) : null;

  function move(next: Flow) {
    setFlow(next);
    refreshStatus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function finish(skipped: boolean) {
    await fetch("/api/status", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ done: true }) });
    refreshStatus();
    toast(
      skipped
        ? { title: "Setup skipped", description: "Open it again from Settings whenever you like.", variant: "info" }
        : { title: "All set", description: "Open a song to make your first videos." },
    );
    router.push("/");
  }

  const skip = !setup?.done && (
    <Button variant="ghost" onClick={() => finish(true)}>
      Skip for now
    </Button>
  );

  if (!step)
    return (
      <Intro
        onStart={() => move(forward(flow, ids))}
        skip={skip}
        shared={(status?.bands.length ?? 0) > 1}
        band={status ? { id: status.band.id, name: status.band.name } : null}
      />
    );

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 py-2 md:py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight">
            {status && status.bands.length > 1 ? `Set up ${status.band.name}` : "Set up VIDEO GENERATOR 3000"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {progress ? `${progress.done} of ${progress.total} things ready.` : "Checking what's ready…"} Everything here can be changed later in Settings.
          </p>
        </div>
        {skip}
      </div>

      <div className="grid gap-6 md:grid-cols-[13rem_1fr]">
        {/* Where you are: not links, the steps are followed in order. */}
        <ol className="flex gap-1 overflow-x-auto pb-1 md:flex-col md:overflow-visible" aria-label="Setup steps">
          {steps.map((s, i) => {
            const checked = flow.passed.includes(s.id);
            const current = i === at;
            return (
              <li
                key={s.id}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-2.5 rounded-md px-3 py-2 text-sm",
                  current ? "bg-secondary font-semibold text-foreground" : "text-muted-foreground",
                )}
              >
                <span
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-full border text-xs tabular-nums transition-colors",
                    checked ? "border-transparent bg-emerald-600 text-white" : current ? "border-foreground" : "",
                  )}
                  aria-hidden
                >
                  {checked ? <Check className="size-3.5 animate-pop-in" /> : i + 1}
                </span>
                <span className="whitespace-nowrap">{s.short}</span>
                {s.optional && <span className="ml-auto hidden text-[11px] font-normal text-muted-foreground md:inline">optional</span>}
                <span className="sr-only">{checked ? "(done)" : ""}</span>
              </li>
            );
          })}
        </ol>

        {/* The step */}
        <div key={step.id} className="flex animate-rise-in flex-col gap-5">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-lg bg-secondary">
              <step.Icon className="size-5" aria-hidden />
            </span>
            <h2 className="text-xl font-semibold">{step.title}</h2>
            {setup && step.id !== "use" && step.done(setup) && (
              <span className="inline-flex animate-pop-in items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-900">
                <Check className="size-3.5" aria-hidden /> Done
              </span>
            )}
          </div>

          <StepBody id={step.id} setup={setup} bandName={status?.band.name} />

          <div className="flex items-center justify-between gap-3 border-t pt-4">
            <Button variant="ghost" onClick={() => move(backward(flow, ids))}>
              <ArrowLeft aria-hidden /> Back
            </Button>
            {at < steps.length - 1 ? (
              <Button onClick={() => move(forward(flow, ids))}>
                {setup && !step.done(setup) && step.optional ? "Skip this step" : "Next"} <ArrowRight aria-hidden />
              </Button>
            ) : (
              <Button onClick={() => finish(false)}>
                <Check aria-hidden /> Finish
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The first page: what the app does, how it works, the workflow the steps follow, and naming the artist. */
function Intro({ onStart, skip, shared, band }: { onStart: () => void; skip: React.ReactNode; shared: boolean; band: { id: string; name: string } | null }) {
  // What was typed; until then, the artist's name (empty while it's still the made-up "My band").
  const [typed, setTyped] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = typed ?? (band ? suggestedArtistName(band.name) : "");

  async function start(e: React.FormEvent) {
    e.preventDefault();
    if (!band || !name.trim()) return;
    if (name.trim() !== band.name) {
      setSaving(true);
      setError(null);
      const res = await fetch(`/api/bands/${band.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      setSaving(false);
      if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Couldn't save the name.");
      refreshStatus();
    }
    onStart();
  }

  return (
    <div className="mx-auto flex max-w-5xl animate-rise-in flex-col gap-10 py-4 md:py-12">
      <div className="flex justify-end">{skip}</div>
      <div className="flex flex-col items-center gap-4 text-center">
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">VIDEO GENERATOR 3000</h1>
        <p className="max-w-2xl text-lg text-muted-foreground">
          Turns your songs into captioned vertical music videos for Instagram Reels, YouTube Shorts and TikTok, and can post them for you.
        </p>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Give it a song and a library of clips. It separates the vocals, times every word of the lyrics and finds the beats, then cuts your clips to the music
          and draws the lyrics on top in your caption style. Make one video or a batch of variations, keep the best, and download or schedule them. Everything
          runs on your PC.
        </p>
      </div>

      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" aria-label="How it works">
        {WORKFLOW.map((w, i) => (
          <li key={w.title} className="relative flex flex-col gap-2 rounded-xl border bg-card p-4 text-sm">
            <span className="flex items-center gap-2">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold tabular-nums text-primary-foreground">
                {i + 1}
              </span>
              <w.Icon className="size-4 text-muted-foreground" aria-hidden />
            </span>
            <span className="font-semibold">{w.title}</span>
            <span className="text-muted-foreground">{w.text}</span>
            {i < WORKFLOW.length - 1 && (
              <ArrowRight
                className="absolute -right-3 top-1/2 z-10 hidden size-5 -translate-y-1/2 rounded-full bg-background text-muted-foreground lg:block"
                aria-hidden
              />
            )}
          </li>
        ))}
      </ol>

      <form onSubmit={start} className="mx-auto flex w-full max-w-xl flex-col gap-3 rounded-xl border bg-card p-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">{shared ? `Set up ${band?.name ?? "this artist"}` : "Create your artist"}</h2>
          <p className="text-sm text-muted-foreground">
            Songs, videos, posts and the Buffer account belong to an artist. You can add more artists later (a band, a side project, someone you work for) and
            switch between them from the picker at the top of the menu; the clip library, stock keys, video hosting and caption styles are shared by all of them
            {shared ? ", so those steps are probably done already" : ""}.
          </p>
        </div>
        <label htmlFor="artist-name" className="text-sm font-medium">
          Artist or band name
        </label>
        <div className="flex flex-wrap gap-2">
          <Input
            id="artist-name"
            value={name}
            onChange={(e) => setTyped(e.target.value)}
            maxLength={60}
            placeholder="e.g. The Midnight Owls"
            autoComplete="off"
            className="min-w-48 flex-1"
            aria-invalid={!!error}
          />
          <Button type="submit" disabled={!band || !name.trim() || saving}>
            {saving && <Spinner aria-hidden />} Get started <ArrowRight aria-hidden />
          </Button>
        </div>
        {error && <p className="text-sm text-red-800">{error}</p>}
      </form>
    </div>
  );
}

function StepBody({ id, setup, bandName }: { id: string; setup: Setup | undefined; bandName?: string }) {
  switch (id) {
    case "use":
      return (
        <div className="flex flex-col gap-4 text-sm">
          <p>
            Do you want the app to post {bandName ? `${bandName}'s` : "your"} videos, or only make them? Only making them hides everything about posting and
            skips the Buffer and video hosting steps. You can change it later in Settings.
          </p>
          <PostingChoice bandName={bandName} inSetup />
        </div>
      );
    case "buffer":
      return (
        <>
          <p className="text-sm text-muted-foreground">
            Buffer posts the videos for you, with one Buffer account per band. Create a free account at buffer.com for {bandName ?? "the band"}, connect its
            Instagram, YouTube and TikTok there, then paste a personal API key below. Its channel pictures can then become the band&apos;s logo in Settings. The
            app also checks the public link Buffer downloads each video from.
          </p>
          <BufferSettings />
        </>
      );
    case "hosting":
      return (
        <>
          <p className="text-sm text-muted-foreground">
            Buffer can&apos;t take an upload: it downloads each video from a public link. So that nothing on your PC has to be reachable from the internet, the
            app puts each video in your own storage just before it&apos;s posted and deletes it once it&apos;s live. Cloudflare R2&apos;s free tier is plenty:
            create a bucket, turn on its Public Development URL, make an API token with Object Read &amp; Write, and paste the details below.
          </p>
          <HostingSettings />
        </>
      );
    case "stock":
      return (
        <>
          <p className="text-sm text-muted-foreground">
            Optional: with a key, the Library can search free stock footage. One is enough, and you can add them later.
          </p>
          <StockKeys />
        </>
      );
    case "clips":
      return <ClipsStep ready={setup?.clips ?? 0} />;
    case "style":
      return <StyleStep />;
    case "song":
      return <FirstSong setup={setup} />;
    case "finish":
      return (
        <div className="flex flex-col gap-5">
          <NotificationsToggle />
          <p className="text-sm text-muted-foreground">
            Tip: press <kbd className="rounded border px-1 text-xs">Ctrl</kbd> <kbd className="rounded border px-1 text-xs">K</kbd> anywhere to jump to a song,
            batch or page, and <kbd className="rounded border px-1 text-xs">?</kbd> for every shortcut.
          </p>
        </div>
      );
  }
  return null;
}

function FirstSong({ setup }: { setup: Setup | undefined }) {
  const file = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [song, setSong] = useState<{ id: string; title: string } | null>(null);

  async function upload(f: File) {
    setUploading(true);
    const body = new FormData();
    body.append("file", f);
    const res = await fetch("/api/songs", { method: "POST", body });
    setUploading(false);
    if (!res.ok) {
      toast({ title: "Upload failed", description: (await res.json().catch(() => null))?.error, variant: "error" });
      return;
    }
    const s = await res.json();
    setSong(s);
    refreshStatus();
    toast({ title: "Song uploaded", description: "It's being analysed now; that takes a few minutes. You can carry on meanwhile." });
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        Upload an MP3, WAV, FLAC or M4A. The app separates the vocals, times every word and finds the beats. After the setup, you can paste the lyrics on the
        song&apos;s page to make that more accurate.
      </p>
      {song ? (
        <p>
          <strong>{song.title}</strong> is uploaded and being analysed in the background. Once the setup is done, open it from Songs to check the timing and
          make videos.
        </p>
      ) : setup?.songs ? (
        <p>
          You have {setup.songs} song{setup.songs === 1 ? "" : "s"} already; they&apos;re under Songs once the setup is done.
        </p>
      ) : null}
      <input
        ref={file}
        type="file"
        accept=".mp3,.wav,.flac,.m4a,audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload(f);
        }}
      />
      <Button onClick={() => file.current?.click()} disabled={uploading} className="self-start">
        {uploading ? <Spinner aria-hidden /> : <Upload aria-hidden />} {uploading ? "Uploading…" : setup?.songs ? "Upload another song" : "Upload a song"}
      </Button>
    </div>
  );
}
