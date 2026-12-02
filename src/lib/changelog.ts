// CHANGELOG.md: one "## <version> — <date>" heading per release, newest first, then "- " lines for its changes
// (optionally under "### " subheadings). The app shows it in "What's new" and compares it with GitHub's copy.

export type Release = { version: string; date: string | null; sections: { title: string | null; items: string[] }[] };

/** Read CHANGELOG.md text into releases, in file order (newest first). Anything before the first release is ignored. */
export function parseChangelog(text: string): Release[] {
  const releases: Release[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const head = line.match(/^##\s+v?(\d+\.\d+\.\d+)\s*(?:[—–-]\s*(\d{4}-\d{2}-\d{2}))?\s*$/);
    if (head) {
      releases.push({ version: head[1], date: head[2] ?? null, sections: [{ title: null, items: [] }] });
      continue;
    }
    const current = releases.at(-1);
    if (!current) continue;
    const sub = line.match(/^###\s+(.+)$/);
    if (sub) {
      current.sections.push({ title: sub[1].trim(), items: [] });
      continue;
    }
    const item = line.match(/^\s*[-*]\s+(.+)$/);
    if (item) current.sections.at(-1)!.items.push(item[1].trim());
    else if (line.trim() && current.sections.at(-1)!.items.length) {
      // A wrapped line continues the previous item.
      const s = current.sections.at(-1)!;
      s.items[s.items.length - 1] += ` ${line.trim()}`;
    }
  }
  for (const r of releases) r.sections = r.sections.filter((s) => s.items.length);
  return releases;
}

/** Compare "1.2.3" versions: negative when a is older than b, 0 when equal, positive when newer. */
export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, "").split(".").map(Number);
  const pb = b.replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

/** The releases after `version` (what an update would bring), newest first. */
export const releasesSince = (releases: Release[], version: string) => releases.filter((r) => compareVersions(r.version, version) > 0);
