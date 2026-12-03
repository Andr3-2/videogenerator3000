"use client";

import { Check, CloudUpload, ExternalLink, Pencil, Trash2, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { refreshStatus } from "@/components/shell/status";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";

type Shown = { endpoint: string; bucket: string; region: string; accessKeyId: string | null; publicUrl: string };
type Status = { hosting: Shown | null; source: "app" | "env" | null; envMissing: string[] };
type Test = { ok: true } | { ok: false; error: string };
type Draft = { endpoint: string; bucket: string; region: string; accessKeyId: string; secretAccessKey: string; publicUrl: string };

const EMPTY: Draft = { endpoint: "", bucket: "", region: "auto", accessKeyId: "", secretAccessKey: "", publicUrl: "" };

const FIELDS: { key: keyof Draft; label: string; placeholder: string; hint: string; secret?: boolean }[] = [
  {
    key: "endpoint",
    label: "S3 address",
    placeholder: "https://<account id>.r2.cloudflarestorage.com",
    hint: "R2 → Overview → the S3 API link (without the bucket at the end is best, with it is fine).",
  },
  { key: "bucket", label: "Bucket", placeholder: "vg3000-videos", hint: "The bucket's name. The app only ever touches files under vg3000/ in it." },
  {
    key: "publicUrl",
    label: "Public address",
    placeholder: "https://pub-<id>.r2.dev",
    hint: "Where Buffer downloads from: the bucket's Public Development URL (bucket → Settings, turn it on) or your own domain.",
  },
  { key: "accessKeyId", label: "Access key ID", placeholder: "", hint: "From an R2 API token with Object Read & Write on the bucket.", secret: true },
  { key: "secretAccessKey", label: "Secret access key", placeholder: "", hint: "Shown once when the token is made.", secret: true },
  { key: "region", label: "Region", placeholder: "auto", hint: "auto for R2; the bucket's region with other providers." },
];

/**
 * Settings → Video hosting (shared by every band): S3-compatible storage the worker uploads each video to just before it's
 * posted, so Buffer never needs to reach this PC. Set here (saved only after a test works), or MEDIA_S3_* in .env.
 */
export function HostingSettings() {
  const [status, setStatus] = useState<Status | null>(null);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<Test | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/settings/hosting");
    if (!res.ok) return;
    setStatus(await res.json());
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  function edit() {
    const h = status?.hosting;
    // The keys never come back to the page: left empty, the ones in use are kept.
    setDraft(h ? { endpoint: h.endpoint, bucket: h.bucket, region: h.region, accessKeyId: "", secretAccessKey: "", publicUrl: h.publicUrl } : EMPTY);
    setError(null);
    setTest(null);
    setEditing(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/settings/hosting", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) });
    setSaving(false);
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setError(body?.error ?? "Couldn't save.");
      return;
    }
    setStatus(body);
    setEditing(false);
    refreshStatus();
    toast({ title: "Video hosting saved", description: "Tested: a file uploaded, downloaded through the public address and deleted." });
  }

  async function runTest() {
    setTesting(true);
    setTest(null);
    const res = await fetch("/api/settings/hosting", { method: "POST" });
    setTesting(false);
    setTest(res.ok ? await res.json() : { ok: false, error: "Couldn't run the test." });
  }

  async function remove() {
    const res = await fetch("/api/settings/hosting", { method: "DELETE" });
    setRemoving(false);
    if (!res.ok) return toast({ title: "Couldn't remove it", variant: "error" });
    setStatus(await res.json());
    setTest(null);
    refreshStatus();
    toast({ title: "Video hosting removed" });
  }

  const h = status?.hosting;
  const keepsKeys = !!h;
  const form = (
    <form onSubmit={save} className="flex flex-col gap-3">
      {FIELDS.map((f) => (
        <div key={f.key} className="flex flex-col gap-1">
          <label htmlFor={`hosting-${f.key}`} className="text-sm font-medium">
            {f.label}
          </label>
          <Input
            id={`hosting-${f.key}`}
            type={f.key === "secretAccessKey" ? "password" : "text"}
            autoComplete="off"
            spellCheck={false}
            placeholder={f.secret && keepsKeys ? "Leave empty to keep the one in use" : f.placeholder}
            value={draft[f.key]}
            onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
            className="font-mono text-xs"
          />
          <p className="text-xs text-muted-foreground">{f.hint}</p>
        </div>
      ))}
      {error && (
        <p className="flex items-start gap-1.5 text-sm text-red-800" role="alert">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>{error}</span>
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {h && (
          <Button type="button" variant="outline" onClick={() => setEditing(false)} disabled={saving}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={saving}>
          {saving && <Spinner aria-hidden />} {saving ? "Testing…" : "Test and save"}
        </Button>
      </div>
    </form>
  );

  const body = (
    <div className="flex flex-col gap-3">
      {status === null ? (
        <div className="h-24 animate-pulse rounded-lg bg-secondary/60" aria-hidden />
      ) : editing || !h ? (
        <>
          {!h && status.envMissing.length > 0 && (
            <p className="flex items-start gap-1.5 text-sm text-amber-900">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                <code>.env</code> has only part of it (<code>{status.envMissing.join(", ")}</code> missing). Fill it in here instead.
              </span>
            </p>
          )}
          {!h && (
            <p className="text-sm text-muted-foreground">Not set up yet. Posts wait until it is, because Buffer can only take videos from a public link.</p>
          )}
          {form}
        </>
      ) : (
        <>
          <p className="flex items-start gap-1.5 text-sm text-emerald-800">
            <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              Set up
              {status.source === "env" ? (
                <>
                  {" "}
                  in <code>.env</code>
                </>
              ) : null}
              : videos go to <span className="font-mono text-xs">{h.bucket}</span> and Buffer downloads them from{" "}
              <span className="font-mono text-xs">{h.publicUrl}</span>.
            </span>
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted-foreground">S3 address</dt>
            <dd className="truncate font-mono text-xs leading-5">{h.endpoint}</dd>
            <dt className="text-muted-foreground">Access key</dt>
            <dd className="font-mono text-xs leading-5">{h.accessKeyId}</dd>
            <dt className="text-muted-foreground">Region</dt>
            <dd className="font-mono text-xs leading-5">{h.region}</dd>
          </dl>
          {status.source === "env" && <p className="text-xs text-muted-foreground">Saving it here replaces what&apos;s in .env.</p>}
        </>
      )}
      {test && (
        <p className={test.ok ? "flex items-start gap-1.5 text-sm text-emerald-800" : "flex items-start gap-1.5 text-sm text-red-800"}>
          {test.ok ? <Check className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
          <span>{test.ok ? "Works: a test file uploaded, downloaded through the public address and deleted." : test.error}</span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {h && !editing && (
          <>
            <Button variant="outline" size="sm" onClick={runTest} disabled={testing}>
              {testing && <Spinner aria-hidden />} Test
            </Button>
            <Button variant="outline" size="sm" onClick={edit}>
              <Pencil aria-hidden /> Change
            </Button>
            {status?.source === "app" && (
              <Button variant="ghost" size="sm" onClick={() => setRemoving(true)}>
                <Trash2 aria-hidden /> Remove
              </Button>
            )}
          </>
        )}
        <a
          href="https://developers.cloudflare.com/r2/get-started/s3/"
          target="_blank"
          rel="noreferrer"
          className="ml-auto inline-flex items-center gap-1 text-sm underline underline-offset-2"
        >
          Setting up R2 <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>

      <Dialog open={removing} onClose={() => setRemoving(false)} title="Remove video hosting?">
        <div className="flex flex-col gap-4 text-sm">
          <p>
            Every band&apos;s posts depend on it: until it&apos;s set up again, scheduled posts wait and are marked missed after 12 hours. If <code>.env</code>{" "}
            has MEDIA_S3_ settings, those are used instead. Files already in the bucket stay there.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRemoving(false)} autoFocus>
              Keep it
            </Button>
            <Button variant="destructive" onClick={remove}>
              <Trash2 aria-hidden /> Remove
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CloudUpload className="size-5 text-muted-foreground" aria-hidden /> Video hosting
        </CardTitle>
        <CardDescription>
          Buffer downloads each video from a public link. Just before a post goes out, the app uploads the video to your storage (Cloudflare R2&apos;s free
          tier, or any S3-compatible storage), gives Buffer that link, and deletes the copy once the post is live. Nothing on this PC is reachable from the
          internet. Shared by every band.
        </CardDescription>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
