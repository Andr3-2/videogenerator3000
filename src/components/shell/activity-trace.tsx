"use client";

import { AudioLines, CircleAlert, Clapperboard, Download, Scissors, Send } from "lucide-react";
import Link from "next/link";
import { useAppStatus } from "@/components/shell/status";
import { Trace, TraceDescription, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import type { Activity } from "@/lib/activity";
import { cn } from "@/lib/utils";

const ICON: Record<Activity["kind"], typeof Send> = { render: Clapperboard, post: Send, library: Download, cut: Scissors, song: AudioLines };

/** "now", "5m", "3h", "2d". */
function ago(ms: number) {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/**
 * The last few things the app did or is doing (renders, posts, library downloads, cutting clips, song analysis),
 * at the bottom of the menu. Work in progress comes first and its title shimmers; each line opens what it's about.
 */
export function ActivityTrace({ className }: { className?: string }) {
  const status = useAppStatus();
  const items = status?.activity ?? [];
  if (!items.length) return null;
  // With more than one band, each line of a band's work carries its colour (the library is shared, so it has none).
  const bands = new Map((status?.bands ?? []).map((b) => [b.id, b]));
  const tagged = bands.size > 1;
  return (
    <section aria-label="Activity" className={cn("flex flex-col gap-1", className)}>
      <h2 className="px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Activity</h2>
      <Trace>
        {items.map((a) => {
          const Icon = ICON[a.kind];
          const detail = a.status === "running" || a.status === "paused" ? a.description : ago(a.agoMs);
          const band = a.bandId ? bands.get(a.bandId) : undefined;
          return (
            <Link key={a.id} href={a.href} title={[band && tagged ? band.name : null, a.title, a.description].filter(Boolean).join(" · ")}>
              <TraceLine status={a.status === "done" ? undefined : a.status === "paused" ? "pending" : a.status} className="text-[13px]">
                <TraceIcon className="relative">
                  <Icon />
                  {tagged && band && (
                    <span className="absolute -bottom-0.5 -right-1 size-2 rounded-full ring-2 ring-card" style={{ background: band.color }} aria-hidden />
                  )}
                </TraceIcon>
                <TraceTitle className={cn(a.status === "error" && "text-destructive")}>{a.title}</TraceTitle>
                {detail && <TraceDescription>{detail}</TraceDescription>}
                {a.status === "error" && (
                  <TraceIcon className="text-destructive">
                    <CircleAlert />
                  </TraceIcon>
                )}
                <span className="sr-only">{a.status === "running" ? "(in progress)" : a.status === "paused" ? "(paused)" : a.status === "error" ? "(failed)" : `(${ago(a.agoMs)} ago)`}</span>
              </TraceLine>
            </Link>
          );
        })}
      </Trace>
    </section>
  );
}
