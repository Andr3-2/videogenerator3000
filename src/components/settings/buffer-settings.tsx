"use client";

import { Check, ExternalLink, Globe, KeyRound, RefreshCw, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Toggle } from "@/components/captions/controls";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import type { PlatformId } from "@/lib/platforms";
import { EVERY_DAYS, everyLabel, PLATFORM_COLOR, PLATFORM_NAME, POST_PLATFORMS, type PostingDefaults } from "@/lib/posting";

type Channel = { id: string; service: PlatformId; name: string; displayName: string | null; avatar: string | null; isDisconnected: boolean };
type State = {
  band: { id: string; name: string } | null;
  key: string | null;
  channels: Channel[];
  defaults: PostingDefaults;
};
type Link = { ok: true; url: string } | { ok: false; url: string | null; reason: string };

/** Settings → Buffer: the key, the channel for each platform, default platforms and rhythm, and the public video link. */
export function BufferSettings() {
  const [state, setState] = useState<State | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<"save" | "refresh" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<Link | null>(null);
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/settings/buffer");
    if (res.ok) setState(await res.json());
  }, []);
  const checkLink = useCallback(async () => {
    setChecking(true);
    const res = await fetch("/api/settings/public-link");
    setChecking(false);
    if (res.ok) setLink(await res.json());
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      load();
      checkLink();
    }, 0);
    return () => clearTimeout(t);
  }, [load, checkLink]);

  async function saveKey(key: string, mode: "save" | "refresh" = "save") {
    setBusy(mode);
    setError(null);
    const res = await fetch("/api/settings/buffer", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) });
    setBusy(null);
    const data = await res.json().catch(() => null);
    if (!res.ok) return setError(data?.error ?? "Couldn't reach Buffer.");
    setState(data);
    setDraft("");
  }

  async function change(platform: PlatformId, patch: Partial<PostingDefaults[PlatformId]>) {
    setState((s) => s && { ...s, defaults: { ...s.defaults, [platform]: { ...s.defaults[platform], ...patch } } });
    const res = await fetch("/api/settings/buffer", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform, ...patch }),
    });
    if (res.ok) setState(await res.json());
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Buffer{state?.band ? ` for ${state.band.name}` : ""}</CardTitle>
        <CardDescription>
          Posting goes through Buffer, with a Buffer account for each band: connect the band&apos;s Instagram, YouTube and TikTok inside Buffer, then paste that
          account&apos;s personal API key here. The app sends each post when it&apos;s due, so keep this PC and the app running at post times.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {/* Key */}
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) saveKey(draft.trim());
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="buffer-key" className="flex items-center gap-2 text-sm font-medium">
              <KeyRound className="size-4 text-muted-foreground" aria-hidden /> API key
            </label>
            {state?.key ? (
              <span className="inline-flex items-center gap-1 text-sm text-emerald-700">
                <Check className="size-4" aria-hidden /> Working · <span className="font-mono">{state.key}</span>
              </span>
            ) : (
              <span className="text-sm text-muted-foreground">Not set</span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Input
              id="buffer-key"
              type="password"
              autoComplete="off"
              placeholder={state?.key ? "Paste a new key to replace it" : "Paste your Buffer API key"}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="min-w-64 flex-1"
            />
            <Button type="submit" disabled={!draft.trim() || busy !== null}>
              {busy === "save" ? <Spinner aria-hidden /> : null} Test and save
            </Button>
            {state?.key && (
              <Button type="button" variant="ghost" onClick={() => saveKey("")} disabled={busy !== null}>
                Remove
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            In Buffer: Settings →{" "}
            <a href="https://publish.buffer.com/settings/api" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline">
              API <ExternalLink className="size-3" aria-hidden />
            </a>{" "}
            → Personal Access → New Key. Give it permission to read and create posts (and read insights, for the dashboard later).
          </p>
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}
        </form>

        {/* Channels and rhythm */}
        {state?.key && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">Platforms</span>
              <Button variant="outline" size="sm" onClick={() => saveKey("refresh", "refresh")} disabled={busy !== null}>
                {busy === "refresh" ? <Spinner aria-hidden /> : <RefreshCw aria-hidden />} Refresh channels
              </Button>
            </div>
            {POST_PLATFORMS.map((p) => {
              const d = state.defaults[p];
              const mine = state.channels.filter((c) => c.service === p);
              return (
                <div key={p} className="flex flex-col gap-3 rounded-lg border p-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold">
                      <span className="size-3 rounded-full" style={{ background: PLATFORM_COLOR[p] }} aria-hidden /> {PLATFORM_NAME[p]}
                    </span>
                    {mine.length ? (
                      <select
                        aria-label={`${PLATFORM_NAME[p]} channel`}
                        value={d.channelId ?? ""}
                        onChange={(e) => change(p, { channelId: e.target.value || null })}
                        className="h-9 min-w-48 flex-1 rounded-md border bg-card px-2 text-sm"
                      >
                        {mine.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.displayName || c.name}
                            {c.isDisconnected ? " (disconnected in Buffer)" : ""}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="flex-1 text-sm text-muted-foreground">
                        No {PLATFORM_NAME[p]} channel in Buffer.{" "}
                        <a href="https://publish.buffer.com/channels/connect" target="_blank" rel="noreferrer" className="underline">
                          Connect one
                        </a>
                        , then Refresh channels.
                      </span>
                    )}
                  </div>
                  {mine.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                      <Toggle label="On by default" checked={d.on} onChange={(on) => change(p, { on })} />
                      <label className="flex items-center gap-2 text-sm">
                        <span className="text-muted-foreground">Schedule</span>
                        <select
                          value={d.everyDays}
                          onChange={(e) => change(p, { everyDays: Number(e.target.value) as PostingDefaults[PlatformId]["everyDays"] })}
                          className="h-9 rounded-md border bg-card px-2"
                        >
                          {EVERY_DAYS.map((n) => (
                            <option key={n} value={n}>
                              {everyLabel(n)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex items-center gap-2 text-sm">
                        <span className="text-muted-foreground">at</span>
                        <input
                          type="time"
                          value={d.time}
                          onChange={(e) => e.target.value && change(p, { time: e.target.value })}
                          className="h-9 rounded-md border bg-card px-2 tabular-nums"
                        />
                      </label>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Public link */}
        <div className="flex flex-col gap-2 rounded-lg border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-medium">
              <Globe className="size-4 text-muted-foreground" aria-hidden /> Public video link
            </span>
            <Button variant="outline" size="sm" onClick={checkLink} disabled={checking}>
              {checking ? <Spinner aria-hidden /> : <RefreshCw aria-hidden />} Check
            </Button>
          </div>
          {link === null ? (
            <p className="text-sm text-muted-foreground">Checking…</p>
          ) : link.ok ? (
            <p className="flex items-start gap-1.5 text-sm text-emerald-800">
              <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                Buffer can download your videos through <span className="font-mono text-xs">{link.url}</span>. Only signed links to finished videos work there.
              </span>
            </p>
          ) : (
            <p className="flex items-start gap-1.5 text-sm text-amber-900">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{link.reason}</span>
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Buffer takes each video from a public link while it posts. The <code>cloudflared</code> service gives this PC one (free, no account); its address
            changes when it restarts, which is fine because each post is sent at its time.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
