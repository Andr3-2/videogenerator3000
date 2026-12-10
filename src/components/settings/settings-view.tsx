"use client";

import { Check, ExternalLink, FolderInput, KeyRound, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { BandSettings } from "./band-settings";
import { BufferSettings } from "./buffer-settings";
import { HostingSettings } from "./hosting-settings";
import { PostingSettings } from "./posting-choice";
import { Preferences } from "./preferences";
import { useAppStatus } from "@/components/shell/status";
import { toast } from "@/components/ui/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

type Keys = { pexels: string | null; pixabay: string | null; youtube: string | null };
type Mood = { id: string; name: string; isDefault: boolean; clips: number };

export function SettingsView() {
  const status = useAppStatus();
  // Buffer and video hosting only matter to a band that posts.
  const posting = status?.setup.posting ?? true;
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Keys are stored only in the database on this PC.{" "}
          <Link href="/setup" className="underline underline-offset-2">
            Open the setup guide
          </Link>
        </p>
      </div>
      <BandSettings />
      <PostingSettings bandName={status?.band.name} />
      {posting && (
        <>
          <BufferSettings />
          <HostingSettings />
        </>
      )}
      <Preferences />
      <StockKeys />
      <WatchedFolder />
      <Moods />
      <Recipes />
    </div>
  );
}

export function StockKeys() {
  const [keys, setKeys] = useState<Keys | null>(null);
  const [draft, setDraft] = useState({ pexels: "", pixabay: "", youtube: "" });
  const [status, setStatus] = useState<Record<string, { ok: boolean; error?: string }>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/settings/stock");
    if (res.ok) setKeys(await res.json());
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function save(body: Partial<{ pexelsKey: string; pixabayKey: string; youtubeKey: string }>) {
    setSaving(true);
    const res = await fetch("/api/settings/stock", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setSaving(false);
    if (res.ok) setStatus(await res.json());
    setDraft({ pexels: "", pixabay: "", youtube: "" });
    load();
  }

  const rows = [
    { source: "pexels" as const, name: "Pexels", url: "https://www.pexels.com/api/", hint: "Free: 200 searches an hour, 20,000 a month." },
    { source: "pixabay" as const, name: "Pixabay", url: "https://pixabay.com/api/docs/", hint: "Free: log in and your key is shown on the API page." },
    {
      source: "youtube" as const,
      name: "YouTube",
      url: "https://console.cloud.google.com/apis/library/youtube.googleapis.com",
      hint: "Free: in Google Cloud, turn on “YouTube Data API v3” and create an API key. About 100 searches a day; links can be pasted without a key.",
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Stock footage</CardTitle>
        <CardDescription>
          API keys for searching Pexels, Pixabay and YouTube in the Library. One is enough; with more, results are mixed. Most YouTube videos are copyrighted,
          so the Library marks which ones are free to reuse.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {rows.map((r) => {
          const current = keys?.[r.source];
          const result = status[r.source];
          return (
            <form
              key={r.source}
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                save({ [`${r.source}Key`]: draft[r.source] });
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor={`key-${r.source}`} className="flex items-center gap-2 text-sm font-medium">
                  <KeyRound className="size-4 text-muted-foreground" aria-hidden /> {r.name}
                </label>
                <span className="text-sm">
                  {current ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <Check className="size-4" aria-hidden /> Working · {current}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">Not set</span>
                  )}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Input
                  id={`key-${r.source}`}
                  type="password"
                  autoComplete="off"
                  placeholder={current ? "Paste a new key to replace it" : "Paste your API key"}
                  value={draft[r.source]}
                  onChange={(e) => setDraft({ ...draft, [r.source]: e.target.value })}
                  className="min-w-64 flex-1"
                />
                <Button type="submit" disabled={saving || !draft[r.source].trim()}>
                  {saving ? <Spinner aria-hidden /> : null} Test and save
                </Button>
                {current && (
                  <Button type="button" variant="ghost" onClick={() => save({ [`${r.source}Key`]: "" })}>
                    Remove
                  </Button>
                )}
              </div>
              {result && !result.ok && <p className="text-sm text-red-700">{result.error} The key wasn&apos;t saved.</p>}
              <p className="text-xs text-muted-foreground">
                {r.hint}{" "}
                <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline">
                  Get a key <ExternalLink className="size-3" aria-hidden />
                </a>
              </p>
            </form>
          );
        })}
      </CardContent>
    </Card>
  );
}

export function WatchedFolder() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Watched folder</CardTitle>
        <CardDescription>Video files you put here are copied into the Library automatically, within a minute, as sources to cut clips from.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        <p className="flex items-center gap-2">
          <FolderInput className="size-4 text-muted-foreground" aria-hidden /> The <code className="rounded bg-secondary px-1">watch</code> folder inside the
          project (e.g. <code className="rounded bg-secondary px-1">C:\Users\you\source\vg3000\watch</code>).
        </p>
        <p className="text-muted-foreground">
          To use another folder, set <code className="rounded bg-secondary px-1">WATCH_DIR</code> in <code className="rounded bg-secondary px-1">.env</code> and
          restart Docker. Files are copied, never moved or changed; subfolders two levels deep are included.
        </p>
      </CardContent>
    </Card>
  );
}

function Moods() {
  const [moods, setMoods] = useState<Mood[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/moods");
    if (res.ok) setMoods(await res.json());
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function rename(m: Mood) {
    const name = draft.trim();
    setEditing(null);
    if (!name || name === m.name) return;
    const res = await fetch(`/api/moods/${m.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    const data = await res.json().catch(() => null);
    setMessage(null);
    toast(data?.mergedInto ? { title: `"${m.name}" merged into "${name}"`, variant: "info" } : { title: `Renamed to "${name}"` });
    load();
  }

  async function remove(m: Mood) {
    await fetch(`/api/moods/${m.id}`, { method: "DELETE" });
    setConfirm(null);
    load();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Moods</CardTitle>
        <CardDescription>Rename a mood, or rename it to another mood&apos;s name to merge the two. New moods are made where you tag clips.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col">
        {message && <p className="mb-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{message}</p>}
        {moods?.map((m) => (
          <div key={m.id} className="flex min-h-11 flex-wrap items-center gap-3 border-t py-1.5 first:border-t-0">
            {editing === m.id ? (
              <form
                className="flex-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  rename(m);
                }}
              >
                <label htmlFor={`mood-${m.id}`} className="sr-only">
                  Rename {m.name}
                </label>
                <input
                  id={`mood-${m.id}`}
                  autoFocus
                  value={draft}
                  maxLength={40}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => rename(m)}
                  onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                  className="h-8 w-full max-w-64 rounded-md border bg-card px-2 text-sm outline-none focus:ring-2 focus:ring-ring"
                />
              </form>
            ) : (
              <span className="flex flex-1 items-center gap-1.5">
                <span className="text-sm font-medium">{m.name}</span>
                <button
                  type="button"
                  aria-label={`Rename ${m.name}`}
                  title={`Rename ${m.name}`}
                  onClick={() => {
                    setEditing(m.id);
                    setDraft(m.name);
                  }}
                  className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  <Pencil className="size-3.5" aria-hidden />
                </button>
              </span>
            )}
            <span className="text-sm tabular-nums text-muted-foreground">
              {m.clips} clip{m.clips === 1 ? "" : "s"}
            </span>
            <Button size="icon" variant="ghost" aria-label={`Delete ${m.name}`} title={`Delete ${m.name}`} onClick={() => setConfirm(m.id)}>
              <Trash2 aria-hidden />
            </Button>
          </div>
        ))}
        {moods?.map(
          (m) =>
            confirm === m.id && (
              <ConfirmDialog
                key={m.id}
                title={`Delete the mood “${m.name}”?`}
                onClose={() => setConfirm(null)}
                facts={[
                  m.clips ? `Its ${m.clips} clip${m.clips === 1 ? "" : "s"} stay in the Library, without this tag.` : "No clips have this tag.",
                  "Recipes that pick this mood won't any more.",
                  "To join it with another mood, rename it to that mood's name instead.",
                ]}
                keepLabel="Keep it"
                safer={{
                  label: "Rename instead",
                  icon: Pencil,
                  onClick: () => {
                    setConfirm(null);
                    setEditing(m.id);
                    setDraft(m.name);
                  },
                }}
                action={{ label: "Delete mood", icon: Trash2, onClick: () => remove(m) }}
              />
            ),
        )}
      </CardContent>
    </Card>
  );
}

type Recipe = { id: string; name: string; mode: "single" | "batch"; batchSize: number; moodIds: string[]; captionStyleIds: string[]; pacing: string };
const PACE: Record<string, string> = { steady: "slow cuts", smart: "medium cuts", energy: "fast cuts" };

/** Saved build choices: rename or delete them. Recipes are made on the Make a video screen. */
function Recipes() {
  const [recipes, setRecipes] = useState<Recipe[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/recipes");
    if (res.ok) setRecipes(await res.json());
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function rename(r: Recipe) {
    const name = draft.trim();
    setEditing(null);
    if (!name || name === r.name) return;
    await fetch(`/api/recipes/${r.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    load();
  }

  async function remove(r: Recipe) {
    await fetch(`/api/recipes/${r.id}`, { method: "DELETE" });
    setConfirm(null);
    load();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recipes</CardTitle>
        <CardDescription>Saved choices for Make a video: moods, caption styles, cut pace and batch size. Save one from the Mode and look step.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col">
        {recipes?.length === 0 && <p className="text-sm text-muted-foreground">No recipes yet.</p>}
        {recipes?.map((r) => (
          <div key={r.id} className="flex min-h-11 flex-wrap items-center gap-3 border-t py-1.5 first:border-t-0">
            {editing === r.id ? (
              <form
                className="flex-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  rename(r);
                }}
              >
                <label htmlFor={`recipe-${r.id}`} className="sr-only">
                  Rename {r.name}
                </label>
                <input
                  id={`recipe-${r.id}`}
                  autoFocus
                  value={draft}
                  maxLength={80}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => rename(r)}
                  onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                  className="h-8 w-full max-w-64 rounded-md border bg-card px-2 text-sm outline-none focus:ring-2 focus:ring-ring"
                />
              </form>
            ) : (
              <span className="flex flex-1 items-center gap-1.5">
                <span className="text-sm font-medium">{r.name}</span>
                <button
                  type="button"
                  aria-label={`Rename ${r.name}`}
                  title={`Rename ${r.name}`}
                  onClick={() => {
                    setEditing(r.id);
                    setDraft(r.name);
                  }}
                  className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  <Pencil className="size-3.5" aria-hidden />
                </button>
              </span>
            )}
            <span className="text-sm text-muted-foreground">
              {r.mode === "batch" ? `Batch of ${r.batchSize}` : "Single video"} · {r.captionStyleIds.length} style{r.captionStyleIds.length === 1 ? "" : "s"} ·{" "}
              {r.moodIds.length} mood{r.moodIds.length === 1 ? "" : "s"} · {PACE[r.pacing] ?? r.pacing}
            </span>
            <Button size="icon" variant="ghost" aria-label={`Delete ${r.name}`} title={`Delete ${r.name}`} onClick={() => setConfirm(r.id)}>
              <Trash2 aria-hidden />
            </Button>
          </div>
        ))}
        {recipes?.map(
          (r) =>
            confirm === r.id && (
              <ConfirmDialog
                key={r.id}
                title={`Delete the recipe “${r.name}”?`}
                onClose={() => setConfirm(null)}
                facts={["Videos made with it aren't affected.", "Generate clips won't offer it any more."]}
                keepLabel="Keep it"
                action={{ label: "Delete recipe", icon: Trash2, onClick: () => remove(r) }}
              />
            ),
        )}
      </CardContent>
    </Card>
  );
}
