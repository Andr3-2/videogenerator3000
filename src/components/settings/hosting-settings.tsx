"use client";

import { Check, CloudUpload, ExternalLink, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";

type Status = {
  hosting: { endpoint: string; bucket: string; region: string; accessKeyId: string | null; publicUrl: string } | null;
  missing: string[];
};
type Test = { ok: true } | { ok: false; error: string };

const ENV_EXAMPLE = `MEDIA_S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com
MEDIA_S3_BUCKET=vg3000-videos
MEDIA_S3_ACCESS_KEY_ID=...
MEDIA_S3_SECRET_ACCESS_KEY=...
MEDIA_S3_PUBLIC_URL=https://pub-<id>.r2.dev
MEDIA_S3_REGION=auto`;

/** Settings → Video hosting: S3-compatible storage (set in .env) the worker uploads each video to, so Buffer never needs to reach this PC. */
export function HostingSettings() {
  const [status, setStatus] = useState<Status | null>(null);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<Test | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/settings/hosting");
    if (!res.ok) return;
    setStatus(await res.json());
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function runTest() {
    setTesting(true);
    setTest(null);
    const res = await fetch("/api/settings/hosting", { method: "POST" });
    setTesting(false);
    setTest(res.ok ? await res.json() : { ok: false, error: "Couldn't run the test." });
  }

  const h = status?.hosting;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CloudUpload className="size-5 text-muted-foreground" aria-hidden /> Video hosting
        </CardTitle>
        <CardDescription>
          Buffer downloads each video from a public link. Just before a post goes out, the app uploads the video to your storage (Cloudflare R2 or any
          S3-compatible storage), gives Buffer that link, and deletes the copy once the post is live. Nothing on this PC is reachable from the internet.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {status === null ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : h ? (
          <>
            <p className="flex items-start gap-1.5 text-sm text-emerald-800">
              <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                Set up in <code>.env</code>: videos go to <span className="font-mono text-xs">{h.bucket}</span> and Buffer downloads them from{" "}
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
          </>
        ) : (
          <>
            <p className="flex items-start gap-1.5 text-sm text-amber-900">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {status.missing.length ? (
                  <>
                    Almost: fill in <code>{status.missing.join(", ")}</code> in <code>.env</code>.
                  </>
                ) : (
                  <>Not set up.</>
                )}{" "}
                Posts wait until it is, because Buffer can only take videos from a public link.
              </span>
            </p>
            <p className="text-sm text-muted-foreground">
              Add these to <code>.env</code>, then restart web and worker (<code>docker compose up -d web worker</code>):
            </p>
            <pre className="overflow-x-auto rounded-lg border bg-secondary/50 p-3 text-xs">{ENV_EXAMPLE}</pre>
          </>
        )}
        {test && (
          <p className={test.ok ? "flex items-start gap-1.5 text-sm text-emerald-800" : "flex items-start gap-1.5 text-sm text-red-800"}>
            {test.ok ? <Check className="mt-0.5 size-4 shrink-0" aria-hidden /> : <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />}
            <span>{test.ok ? "Works: a test file uploaded, downloaded through the public address and deleted." : test.error}</span>
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {h && (
            <Button variant="outline" size="sm" onClick={runTest} disabled={testing}>
              {testing && <Spinner aria-hidden />} Test
            </Button>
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
      </CardContent>
    </Card>
  );
}
