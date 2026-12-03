"use client";

import { Archive, ArchiveRestore, ImageUp, Save, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BandAvatar, ColorPicker, switchBand } from "@/components/shell/band-picker";
import { refreshStatus, useAppStatus } from "@/components/shell/status";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import type { BandJson } from "@/lib/bands";
import { PLATFORM_NAME } from "@/lib/posting";
import { cn } from "@/lib/utils";

type Avatar = { service: "instagram" | "youtube" | "tiktok"; name: string; avatar: string };

/** The current band: name, colour, logo, default post text; archive it; restore archived bands. */
export function BandSettings() {
  const [data, setData] = useState<{ current: string; bands: BandJson[] } | null>(null);
  const [avatars, setAvatars] = useState<Avatar[]>([]);
  const [name, setName] = useState("");
  const [postText, setPostText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const posting = useAppStatus()?.setup.posting ?? true;
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const [tick, setTick] = useState(0);
  const load = () => setTick((n) => n + 1);
  useEffect(() => {
    let current = true;
    fetch("/api/bands")
      .then((r) => r.json())
      .then(async (d: { current: string; bands: BandJson[] }) => {
        const b = d.bands.find((x) => x.id === d.current);
        const pics: Avatar[] = b ? await fetch(`/api/bands/${b.id}/avatars`).then((r) => (r.ok ? r.json() : [])) : [];
        if (!current) return;
        setData(d);
        setAvatars(pics);
        if (b) {
          setName(b.name);
          setPostText(b.postText ?? "");
        }
      });
    return () => {
      current = false;
    };
  }, [tick]);

  const band = data?.bands.find((b) => b.id === data.current);
  const archived = data?.bands.filter((b) => b.archived) ?? [];
  const active = data?.bands.filter((b) => !b.archived) ?? [];
  if (!band) return null;

  async function patch(change: Record<string, unknown>, done?: string) {
    setError(null);
    const res = await fetch(`/api/bands/${band!.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) });
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Couldn't save that.");
    if (done) toast({ title: done });
    refreshStatus();
    load();
  }

  async function setLogo(body: BodyInit, json: boolean) {
    setBusy("logo");
    setError(null);
    const res = await fetch(`/api/bands/${band!.id}/logo`, { method: "POST", body, headers: json ? { "Content-Type": "application/json" } : undefined });
    setBusy(null);
    if (!res.ok) return setError((await res.json().catch(() => null))?.error ?? "Couldn't set the logo.");
    toast({ title: "Logo updated" });
    refreshStatus();
    load();
  }

  async function archive() {
    const res = await fetch(`/api/bands/${band!.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived: true }),
    });
    if (!res.ok) {
      setConfirm(false);
      return setError((await res.json().catch(() => null))?.error ?? "Couldn't archive the band.");
    }
    const next = active.find((b) => b.id !== band!.id);
    if (next) await switchBand(next.id);
  }

  return (
    <Card id="band" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5">
          <BandAvatar band={band} className="size-7" /> {band.name}
        </CardTitle>
        <CardDescription>
          {posting
            ? "This band's name, colour, logo and post text. Its Buffer account and posting defaults are further down."
            : "This band's name, colour and logo."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <label className="flex max-w-96 flex-col gap-1.5 text-sm font-medium">
          Name
          <Input
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() && name.trim() !== band.name && patch({ name: name.trim() }, "Band renamed")}
            onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
          />
        </label>

        <ColorPicker value={band.color} onChange={(color) => patch({ color })} />

        {/* Logo */}
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">Logo</span>
          <div className="flex flex-wrap items-center gap-3">
            <BandAvatar band={band} className="size-14 text-xl" />
            <input
              ref={file}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const form = new FormData();
                form.append("file", f);
                setLogo(form, false);
                e.target.value = "";
              }}
            />
            <Button variant="outline" size="sm" onClick={() => file.current?.click()} disabled={busy === "logo"}>
              <ImageUp aria-hidden /> Upload an image…
            </Button>
            {band.logo && (
              <Button
                variant="ghost"
                size="sm"
                onClick={async () => {
                  await fetch(`/api/bands/${band.id}/logo`, { method: "DELETE" });
                  refreshStatus();
                  load();
                }}
              >
                <Trash2 aria-hidden /> Remove
              </Button>
            )}
          </div>
          {avatars.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs text-muted-foreground">Or use the picture of one of its channels (from Buffer):</span>
              <div className="flex flex-wrap gap-3">
                {avatars.map((a) => (
                  <button
                    key={a.avatar}
                    type="button"
                    onClick={() => setLogo(JSON.stringify({ avatar: a.avatar }), true)}
                    disabled={busy === "logo"}
                    className="flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-xs hover:border-foreground disabled:opacity-50"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={a.avatar} alt="" className="size-8 rounded-full object-cover" referrerPolicy="no-referrer" />
                    <span className="flex flex-col items-start leading-tight">
                      <span className="font-medium">{a.name}</span>
                      <span className="text-muted-foreground">{PLATFORM_NAME[a.service]}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : posting ? (
            <p className="text-xs text-muted-foreground">Connect this band&apos;s Buffer account below to pick its Instagram, TikTok or YouTube picture.</p>
          ) : null}
        </div>

        {/* Default post text: only for a band that posts. */}
        {posting && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="band-post-text" className="text-sm font-medium">
              Default post text
            </label>
            <p className="text-xs text-muted-foreground">
              Added under the song title in a new post&apos;s caption, e.g. your hashtags and links. (A platform&apos;s last caption is offered instead once
              you&apos;ve posted there.)
            </p>
            <Textarea
              id="band-post-text"
              value={postText}
              onChange={(e) => setPostText(e.target.value)}
              rows={3}
              maxLength={1500}
              placeholder="#newmusic #band"
            />
            <Button
              size="sm"
              className="self-start"
              disabled={postText === (band.postText ?? "")}
              onClick={() => patch({ postText: postText || null }, "Default post text saved")}
            >
              <Save aria-hidden /> Save text
            </Button>
          </div>
        )}

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">{error}</p>}

        {/* Archive */}
        <div className={cn("flex flex-wrap items-center justify-between gap-3 border-t pt-4")}>
          <p className="text-sm text-muted-foreground">
            Archiving hides the band and pauses its scheduled posts. Nothing is deleted, and it can be restored here.
          </p>
          <Button
            variant="outline"
            onClick={() => setConfirm(true)}
            disabled={active.length <= 1}
            title={active.length <= 1 ? "Add another band first" : undefined}
          >
            <Archive aria-hidden /> Archive band
          </Button>
        </div>

        {archived.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Archived bands</span>
            <ul className="flex flex-col gap-1.5">
              {archived.map((b) => (
                <li key={b.id} className="flex items-center gap-2.5 text-sm">
                  <BandAvatar band={b} className="size-5 text-[10px] opacity-70" />
                  <span className="flex-1 text-muted-foreground">{b.name}</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      await fetch(`/api/bands/${b.id}`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ archived: false }),
                      });
                      toast({ title: `${b.name} restored` });
                      refreshStatus();
                      load();
                    }}
                  >
                    <ArchiveRestore aria-hidden /> Restore
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>

      <Dialog open={confirm} onClose={() => setConfirm(false)} title={`Archive ${band.name}?`}>
        <div className="flex flex-col gap-4 text-sm">
          <p>
            {band.name} disappears from the band picker and its scheduled posts won&apos;t go out while it&apos;s archived. Its songs, videos, posts and numbers
            are kept, and you can restore it from Settings at any time.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirm(false)} autoFocus>
              Keep it
            </Button>
            <Button variant="destructive" onClick={archive}>
              <Archive aria-hidden /> Archive
            </Button>
          </div>
        </div>
      </Dialog>
    </Card>
  );
}
