// Is there a newer version on GitHub? The app can't update itself (it runs in Docker), but it can say so and show
// what changed. It reads package.json and CHANGELOG.md from the repository's branch, at most every 6 hours.
// .env: UPDATE_REPO (owner/name), UPDATE_BRANCH (main), UPDATE_CHECK=off to stop checking, GITHUB_TOKEN if the
// repository is private (a fine-grained token with read access to its contents), UPDATE_RAW_BASE to read the files
// from somewhere other than raw.githubusercontent.com (a mirror, or a stand-in in tests).
import { readFile } from "node:fs/promises";
import path from "node:path";
import pkg from "../../package.json";
import { compareVersions, parseChangelog, releasesSince, type Release } from "@/lib/changelog";

export const CURRENT_VERSION: string = pkg.version;

const repo = () => process.env.UPDATE_REPO?.trim() || "Andr3-2/videogenerator3000";
const branch = () => process.env.UPDATE_BRANCH?.trim() || "main";
const CHECK_EVERY_MS = 6 * 3600_000;
const RETRY_AFTER_ERROR_MS = 30 * 60_000;

export type UpdateInfo = {
  current: string;
  /** This install's own changelog (What's new). */
  changelog: Release[];
  /** Null when there's nothing newer, checking is off, or the check failed. */
  latest: { version: string; changes: Release[] } | null;
  checkedAt: string | null;
  /** Why the last check didn't work, in words; null when it did. */
  error: string | null;
};

let cache: { at: number; latest: UpdateInfo["latest"]; error: string | null } | null = null;

export async function localChangelog(): Promise<Release[]> {
  try {
    return parseChangelog(await readFile(path.join(process.cwd(), "CHANGELOG.md"), "utf8"));
  } catch {
    return [];
  }
}

async function fetchFromGitHub(file: string): Promise<string> {
  const token = process.env.GITHUB_TOKEN?.trim();
  const base = process.env.UPDATE_RAW_BASE?.trim().replace(/\/+$/, "") || "https://raw.githubusercontent.com";
  const url = `${base}/${repo()}/${encodeURIComponent(branch())}/${file}`;
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (res.status === 404)
    throw new Error(
      token ? `GitHub doesn't show ${file} in ${repo()} (${branch()}) to this token.` : `${repo()} isn't public, or has no ${file}: set GITHUB_TOKEN in .env.`,
    );
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${file}.`);
  return res.text();
}

/** What GitHub has, compared with this install. `force` skips the 6-hour cache (the "Check now" button). */
export async function checkForUpdate(force = false, now = Date.now()): Promise<UpdateInfo> {
  const changelog = await localChangelog();
  const base = { current: CURRENT_VERSION, changelog };
  if (process.env.UPDATE_CHECK?.trim().toLowerCase() === "off") return { ...base, latest: null, checkedAt: null, error: null };

  const fresh = cache && now - cache.at < (cache.error ? RETRY_AFTER_ERROR_MS : CHECK_EVERY_MS);
  if (!fresh || force) {
    try {
      const remote = JSON.parse(await fetchFromGitHub("package.json")) as { version?: string };
      const version = remote.version ?? "0.0.0";
      let changes: Release[] = [];
      if (compareVersions(version, CURRENT_VERSION) > 0) {
        changes = releasesSince(parseChangelog(await fetchFromGitHub("CHANGELOG.md").catch(() => "")), CURRENT_VERSION);
      }
      cache = { at: now, latest: compareVersions(version, CURRENT_VERSION) > 0 ? { version, changes } : null, error: null };
    } catch (err) {
      cache = { at: now, latest: null, error: err instanceof Error ? err.message : String(err) };
    }
  }
  return { ...base, latest: cache!.latest, checkedAt: new Date(cache!.at).toISOString(), error: cache!.error };
}

/** For tests. */
export const resetUpdateCache = () => {
  cache = null;
};
