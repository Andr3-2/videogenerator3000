"use client";

import { ArrowLeft, ArrowRight, Check, Film, Music, Rocket, Send, Type, Upload, KeyRound, Bell } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { BufferSettings } from "@/components/settings/buffer-settings";
import { NotificationsToggle } from "@/components/settings/preferences";
import { StockKeys, WatchedFolder } from "@/components/settings/settings-view";
import { refreshStatus, setupProgress, useAppStatus, type AppStatus } from "@/components/shell/status";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

// The setup guide: everything the app needs before the first video, one step at a time.
// It opens by itself on the very first run; afterwards "Finish setup" in the menu (until it's done or skipped),
// Settings and the quick search bring it back. Each step uses the same pieces as Settings, so nothing is set twice.

type Setup = AppStatus["setup"];
type Step = { id: string; title: string; short: string; Icon: typeof Rocket; optional?: boolean; done: (s: Setup) => boolean };

const STEPS: Step[] = [
  { id: "welcome", title: "Welcome", short: "Welcome", Icon: Rocket, done: () => true },
  { id: "buffer", title: "Connect Buffer to post", short: "Buffer", Icon: Send, done: (s) => s.buffer },
  { id: "stock", title: "Stock footage keys", short: "Stock keys", Icon: KeyRound, optional: true, done: (s) => s.stock },
  { id: "clips", title: "Add some clips", short: "Clips", Icon: Film, done: (s) => s.clips > 0 },
  { id: "style", title: "Pick a caption style", short: "Caption style", Icon: Type, done: (s) => s.styles > 0 },
  { id: "song", title: "Upload your first song", short: "First song", Icon: Music, done: (s) => s.songs > 0 },
  { id: "finish", title: "Last touches", short: "Finish", Icon: Bell, done: (s) => s.done },
];

export function SetupWizard() {
  const status = useAppStatus();
  const router = useRouter();
  const [at, setAt] = useState(0);
  const setup = status?.setup;
  const step = STEPS[at];
  const progress = setup ? setupProgress(setup) : null;

  function goTo(i: number) {
    setAt(i);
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

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight">
            {status && status.bands.length > 1 ? `Set up ${status.band.name}` : "Set up VIDEO GENERATOR 3000"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {progress ? `${progress.done} of ${progress.total} things ready.` : "Checking what's ready…"} Everything here can be changed later in Settings.
          </p>
        </div>
        {!setup?.done && (
          <Button variant="ghost" onClick={() => finish(true)}>
            Skip for now
          </Button>
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-[13rem_1fr]">
        {/* Steps */}
        <ol className="flex gap-1 overflow-x-auto pb-1 md:flex-col md:overflow-visible" aria-label="Setup steps">
          {STEPS.map((s, i) => {
            const done = setup ? s.done(setup) && s.id !== "welcome" : false;
            return (
              <li key={s.id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => goTo(i)}
                  aria-current={i === at ? "step" : undefined}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm",
                    i === at ? "bg-secondary font-semibold text-foreground" : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-6 shrink-0 place-items-center rounded-full border text-xs tabular-nums transition-colors",
                      done ? "border-transparent bg-emerald-600 text-white" : i === at ? "border-foreground" : "",
                    )}
                    aria-hidden
                  >
                    {done ? <Check className="size-3.5 animate-pop-in" /> : i + 1}
                  </span>
                  <span className="whitespace-nowrap">{s.short}</span>
                  {s.optional && <span className="ml-auto hidden text-[11px] font-normal text-muted-foreground md:inline">optional</span>}
                  <span className="sr-only">{done ? "(done)" : ""}</span>
                </button>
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
            {setup && step.id !== "welcome" && step.done(setup) && (
              <span className="inline-flex animate-pop-in items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-900">
                <Check className="size-3.5" aria-hidden /> Done
              </span>
            )}
          </div>

          <StepBody id={step.id} setup={setup} bandName={status?.band.name} shared={(status?.bands.length ?? 0) > 1} />

          <div className="flex items-center justify-between gap-3 border-t pt-4">
            <Button variant="ghost" onClick={() => goTo(at - 1)} disabled={at === 0}>
              <ArrowLeft aria-hidden /> Back
            </Button>
            {at < STEPS.length - 1 ? (
              <Button onClick={() => goTo(at + 1)}>
                {step.id === "welcome" ? "Start" : setup && !step.done(setup) && step.optional ? "Skip this step" : "Next"} <ArrowRight aria-hidden />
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

function StepBody({ id, setup, bandName, shared }: { id: string; setup: Setup | undefined; bandName?: string; shared: boolean }) {
  switch (id) {
    case "welcome":
      return (
        <div className="flex flex-col gap-4 text-sm">
          {shared ? (
            <p>
              Setting up <strong>{bandName}</strong>: its own Buffer account and its first song. The clip library, stock keys and caption styles are shared with
              your other bands, so those steps are probably done already.
            </p>
          ) : (
            <p>
              This app turns your songs into captioned vertical videos and posts them to Instagram Reels, YouTube Shorts and TikTok. A few things to set up:
            </p>
          )}
          <ul className="flex flex-col gap-2">
            {[
              [Send, "Buffer, which posts to your three accounts (a free account and a personal API key)."],
              [KeyRound, "Optional keys to search free stock footage on Pexels, Pixabay and YouTube."],
              [Film, "Some clips for the videos' backgrounds: your own files, or stock footage."],
              [Type, "A caption style: font, colours and motion for the lyrics."],
              [Music, "Your first song, which gets transcribed and analysed."],
            ].map(([Icon, text], i) => {
              const I = Icon as typeof Send;
              return (
                <li key={i} className="flex items-start gap-2.5">
                  <I className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> {text as string}
                </li>
              );
            })}
          </ul>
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
      return (
        <>
          <p className="text-sm">
            {setup?.clips ? (
              <>
                You have <strong>{setup.clips}</strong> clip{setup.clips === 1 ? "" : "s"} ready. More variety makes batches look less repetitive: 20 or more is
                a good start.
              </>
            ) : (
              "Videos are cut from clips in your Library. Add some in any of these ways:"
            )}
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { href: "/library", title: "Upload files", text: "Drop video files in the Library." },
              { href: "/library?tab=stock", title: "Search stock", text: "Free footage from Pexels, Pixabay and YouTube." },
              { href: "/library?tab=stock", title: "Paste a YouTube link", text: "Cut a stretch of a video into clips." },
            ].map((c) => (
              <Link
                key={c.title}
                href={c.href}
                className="flex flex-col gap-1 rounded-xl border bg-card p-4 text-sm transition hover:-translate-y-0.5 hover:border-foreground hover:shadow-md"
              >
                <span className="font-semibold">{c.title}</span>
                <span className="text-muted-foreground">{c.text}</span>
              </Link>
            ))}
          </div>
          <WatchedFolder />
        </>
      );
    case "style":
      return (
        <div className="flex flex-col gap-3 text-sm">
          <p>
            {setup?.styles
              ? `There ${setup.styles === 1 ? "is 1 caption style" : `are ${setup.styles} caption styles`} ready to use.`
              : "There are no caption styles yet."}{" "}
            Open one to change its font, colours, emphasis words and motion, with a live preview and each app&apos;s buttons drawn on top.
          </p>
          <Link href="/captions" className={cn(buttonVariants({ variant: "outline" }), "self-start")}>
            <Type aria-hidden /> Open caption styles
          </Link>
        </div>
      );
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
    toast({ title: "Song uploaded", description: "It's being analysed now; that takes a few minutes.", action: { label: "Open it", href: `/songs/${s.id}` } });
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        Upload an MP3, WAV, FLAC or M4A. The app separates the vocals, times every word and finds the beats; you can paste the lyrics to make that more
        accurate.
      </p>
      {song ? (
        <p>
          <strong>{song.title}</strong> is uploading and will be analysed in the background.{" "}
          <Link href={`/songs/${song.id}`} className="underline underline-offset-2">
            Open the song
          </Link>
        </p>
      ) : setup?.songs ? (
        <p>
          You have {setup.songs} song{setup.songs === 1 ? "" : "s"} already.{" "}
          <Link href="/" className="underline underline-offset-2">
            See your songs
          </Link>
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
