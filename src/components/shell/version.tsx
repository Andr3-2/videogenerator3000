"use client";

import { ArrowUpCircle, Check, Copy, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { compareVersions, type Release } from "@/lib/changelog";
import { cn } from "@/lib/utils";
import type { UpdateInfo } from "@/lib/updates";

// The version in the sidebar's bottom-left corner, "What's new", and the notice when GitHub has a newer version.
// Per browser: which update notice was dismissed, and the last version seen (to say "Updated to …" once).
const DISMISSED_KEY = "vg-update-dismissed";
const SEEN_KEY = "vg-seen-version";
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {}
};

// One request per page load, shared by the sidebar and the mobile menu; "Check now" replaces it.
let pending: Promise<UpdateInfo | null> | null = null;
const listeners = new Set<(info: UpdateInfo | null) => void>();
function load(refresh = false) {
  if (!pending || refresh) {
    pending = fetch(`/api/version${refresh ? "?refresh=1" : ""}`)
      .then((r) => (r.ok ? (r.json() as Promise<UpdateInfo>) : null))
      .catch(() => null);
    pending.then((info) => listeners.forEach((l) => l(info)));
  }
  return pending;
}

let openWhatsNew: () => void = () => {};

function useVersionInfo() {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  useEffect(() => {
    let live = true;
    const on = (i: UpdateInfo | null) => live && setInfo(i);
    listeners.add(on);
    load().then(on);
    return () => {
      live = false;
      listeners.delete(on);
    };
  }, []);
  return info;
}

/** Mounted once in the app shell: the What's new dialog, and "Updated to …" once after an update. */
export function VersionEffects() {
  const info = useVersionInfo();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    openWhatsNew = () => setOpen(true);
    return () => {
      openWhatsNew = () => {};
    };
  }, []);
  useEffect(() => {
    if (!info) return;
    const seen = read(SEEN_KEY);
    write(SEEN_KEY, info.current);
    if (seen && seen !== info.current)
      toast({ title: `Updated to v${info.current}`, description: "See what changed.", action: { label: "What's new", onClick: () => setOpen(true) } });
  }, [info]);
  return info && open ? <WhatsNew info={info} onClose={() => setOpen(false)} /> : null;
}

/** The version, bottom-left. A dot when a newer version is out; click for What's new. */
export function VersionButton({ className }: { className?: string }) {
  const info = useVersionInfo();
  if (!info) return null;
  return (
    <button
      type="button"
      onClick={() => openWhatsNew()}
      title={info.latest ? `v${info.latest.version} is available: see what's new` : "What's new"}
      className={cn("relative rounded-md px-1.5 py-1 text-xs tabular-nums text-muted-foreground hover:bg-secondary hover:text-foreground", className)}
    >
      v{info.current}
      {info.latest && <span className="absolute right-0 top-0.5 size-2 rounded-full bg-primary" aria-label="Update available" />}
    </button>
  );
}

/** "Version x is available", above the sidebar's bottom row, until dismissed for that version. */
export function UpdateNotice({ className }: { className?: string }) {
  const info = useVersionInfo();
  const [dismissed, setDismissed] = useState<string | null>(null);
  useEffect(() => {
    if (info) setTimeout(() => setDismissed(read(DISMISSED_KEY)), 0);
  }, [info]);
  if (!info?.latest || dismissed === info.latest.version) return null;
  const version = info.latest.version;
  return (
    <div role="status" className={cn("flex items-start gap-2 rounded-lg border border-primary/40 bg-secondary/60 p-2.5 text-sm", className)}>
      <ArrowUpCircle className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium">v{version} is available</p>
        <button type="button" onClick={() => openWhatsNew()} className="text-xs underline underline-offset-2">
          What&apos;s new and how to update
        </button>
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        title="Hide until the next version"
        onClick={() => {
          write(DISMISSED_KEY, version);
          setDismissed(version);
        }}
        className="-m-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}

const UPDATE_STEPS: { label: string; command: string }[] = [
  { label: "Installed with git, with an NVIDIA GPU", command: "git pull && docker compose up -d --build" },
  { label: "Installed with git, without one (CPU)", command: "git pull && docker compose -f docker-compose.yml -f docker-compose.cpu.yml up -d --build" },
  {
    label: "Installed with the one command (Mac or Linux)",
    command: "curl -fsSL https://raw.githubusercontent.com/Andr3-2/videogenerator3000/main/scripts/install.sh | bash",
  },
];

function Releases({ releases }: { releases: Release[] }) {
  return (
    <div className="flex flex-col gap-4">
      {releases.map((r) => (
        <section key={r.version} className="flex flex-col gap-1.5">
          <h3 className="text-sm font-semibold">
            v{r.version}
            {r.date && <span className="ml-2 font-normal text-muted-foreground">{r.date}</span>}
          </h3>
          {r.sections.map((s, i) => (
            <div key={i}>
              {s.title && <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{s.title}</p>}
              <ul className="ml-4 list-disc text-sm leading-relaxed">
                {s.items.map((item, j) => (
                  <li key={j}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-1 rounded-md border bg-secondary/50 py-1 pl-2.5 pr-1">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-xs">{command}</code>
      <button
        type="button"
        aria-label="Copy the command"
        onClick={() => {
          navigator.clipboard?.writeText(command).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="grid size-7 shrink-0 place-items-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
      >
        {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      </button>
    </div>
  );
}

function WhatsNew({ info, onClose }: { info: UpdateInfo; onClose: () => void }) {
  const [checking, setChecking] = useState(false);
  const mine = info.changelog.filter((r) => compareVersions(r.version, info.current) <= 0);
  return (
    <Dialog open onClose={onClose} title="What's new" className="max-w-xl">
      <div className="flex max-h-[65vh] flex-col gap-5 overflow-y-auto pr-1">
        {info.latest && (
          <section className="flex flex-col gap-3 rounded-lg border border-primary/40 bg-secondary/40 p-3">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <ArrowUpCircle className="size-4 text-primary" aria-hidden /> v{info.latest.version} is available (you have v{info.current})
            </p>
            {info.latest.changes.length ? (
              <Releases releases={info.latest.changes} />
            ) : (
              <p className="text-sm text-muted-foreground">Its changelog doesn&apos;t list the changes.</p>
            )}
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">How to update</p>
              <p className="text-xs text-muted-foreground">
                Run this in the app&apos;s folder. Your settings (.env), songs, clips and videos stay; only the app is rebuilt.
              </p>
              {UPDATE_STEPS.map((s) => (
                <div key={s.label} className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">{s.label}</span>
                  <CopyCommand command={s.command} />
                </div>
              ))}
            </div>
          </section>
        )}
        <section className="flex flex-col gap-3">
          <p className="text-sm font-semibold">This version: v{info.current}</p>
          {mine.length ? <Releases releases={mine} /> : <p className="text-sm text-muted-foreground">No changelog in this install.</p>}
        </section>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1">
          {info.error
            ? `Couldn't check for updates: ${info.error}`
            : info.checkedAt
              ? `Checked for updates at ${new Date(info.checkedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`
              : "Checking for updates is off (UPDATE_CHECK=off)."}
        </span>
        <Button
          variant="ghost"
          size="sm"
          disabled={checking}
          onClick={async () => {
            setChecking(true);
            const fresh = await load(true);
            setChecking(false);
            if (fresh && !fresh.latest && !fresh.error) toast({ title: `v${fresh.current} is the latest version` });
          }}
        >
          <RefreshCw className={cn(checking && "animate-spin")} aria-hidden /> Check now
        </Button>
      </div>
    </Dialog>
  );
}
