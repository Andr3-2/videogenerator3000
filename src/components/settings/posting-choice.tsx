"use client";

import { Clapperboard, Send } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { refreshStatus } from "@/components/shell/status";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

type State = { enabled: boolean; waiting: number };

const OPTIONS = [
  {
    on: true,
    Icon: Send,
    title: "Make and post videos",
    text: "Schedule them to Instagram Reels, YouTube Shorts and TikTok through Buffer, and follow their numbers.",
  },
  {
    on: false,
    Icon: Clapperboard,
    title: "Just make videos",
    text: "Download the videos and post them yourself. Posts, Calendar, Dashboard and the Buffer setup are hidden.",
  },
];

/** Whether the current band posts its videos or only makes them (src/lib/posting-mode.ts). In the setup guide and Settings. */
/** `inSetup`: inside the setup guide, which can't be left, so no link to Posts. */
export function PostingChoice({ bandName, inSetup = false }: { bandName?: string; inSetup?: boolean }) {
  const [state, setState] = useState<State | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/settings/posting");
    if (res.ok) setState(await res.json());
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function choose(enabled: boolean) {
    if (!state || state.enabled === enabled || saving) return;
    setSaving(true);
    setState({ ...state, enabled });
    const res = await fetch("/api/settings/posting", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }) });
    setSaving(false);
    if (!res.ok) {
      setState(state);
      toast({ title: "Couldn't change it", variant: "error" });
      return;
    }
    setState(await res.json());
    refreshStatus();
  }

  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label={`What the app does${bandName ? ` for ${bandName}` : ""}`} className="grid gap-3 sm:grid-cols-2">
        {OPTIONS.map((o) => {
          const picked = state?.enabled === o.on;
          return (
            <button
              key={o.title}
              type="button"
              role="radio"
              aria-checked={picked}
              disabled={!state || saving}
              onClick={() => choose(o.on)}
              className={cn(
                "flex flex-col gap-1.5 rounded-xl border bg-card p-4 text-left text-sm transition",
                picked ? "border-foreground ring-1 ring-foreground" : "hover:border-foreground/50",
                !state && "animate-pulse",
              )}
            >
              <span className="flex items-center gap-2 font-semibold">
                <o.Icon className="size-4 text-muted-foreground" aria-hidden /> {o.title}
              </span>
              <span className="text-muted-foreground">{o.text}</span>
            </button>
          );
        })}
      </div>
      {state && !state.enabled && state.waiting > 0 && (
        <p className="text-sm text-amber-900">
          {state.waiting === 1 ? "1 post is" : `${state.waiting} posts are`} still scheduled and will go out.{" "}
          {inSetup ? (
            <>Remove {state.waiting === 1 ? "it" : "them"} in Posts after the setup.</>
          ) : (
            <>
              <Link href="/posts" className="underline underline-offset-2">
                See them in Posts
              </Link>{" "}
              to remove {state.waiting === 1 ? "it" : "them"}.
            </>
          )}
        </p>
      )}
    </div>
  );
}

/** The choice as a Settings card. */
export function PostingSettings({ bandName }: { bandName?: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Posting</CardTitle>
        <CardDescription>What the app does with {bandName ?? "this band"}&apos;s videos. You can change it at any time; nothing is deleted.</CardDescription>
      </CardHeader>
      <CardContent>
        <PostingChoice bandName={bandName} />
      </CardContent>
    </Card>
  );
}
