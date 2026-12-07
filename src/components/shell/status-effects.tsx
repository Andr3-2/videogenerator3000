"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { desktopNotify } from "@/components/shell/notify";
import { useAppStatus, type AppStatus } from "@/components/shell/status";
import { toast } from "@/components/ui/toast";
import { PLATFORM_NAME } from "@/lib/posting";

const BASE_TITLE = "VIDEO GENERATOR 3000";
const busy = (s: string) => s === "queued" || s === "running";

/**
 * Things the shell does as the status changes:
 * - progress of renders in the tab title ("3/10 · VIDEO GENERATOR 3000"), so it shows from another tab;
 * - a pop-up (and a desktop notification when the tab is in the background) when a batch or video finishes
 *   or fails, and when a post fails;
 * - on the very first run (no songs, setup not finished or skipped) the setup wizard opens once.
 */
export function StatusEffects() {
  const status = useAppStatus();
  const pathname = usePathname();
  const router = useRouter();
  const prev = useRef<AppStatus | null>(null);
  const sentToSetup = useRef(false);

  // Tab title
  useEffect(() => {
    if (!status) return;
    const active = status.builds.filter((b) => busy(b.status));
    const done = active.reduce((n, b) => n + b.done, 0);
    const total = active.reduce((n, b) => n + b.total, 0);
    document.title = active.length ? `${done}/${total} · ${BASE_TITLE}` : BASE_TITLE;
  }, [status, pathname]);

  // Finished renders and failed posts, compared with the previous poll (nothing is announced on the first one).
  useEffect(() => {
    const before = prev.current;
    prev.current = status;
    if (!status || !before) return;

    // Every band's renders and posts are announced; another band's are prefixed with its name.
    const bandName = (id: string | null) => {
      if (!id || id === status.band.id || status.bands.length < 2) return "";
      const b = status.bands.find((x) => x.id === id);
      return b ? `${b.name}: ` : "";
    };
    const was = new Map(before.builds.map((b) => [b.id, b]));
    for (const b of status.builds) {
      const old = was.get(b.id);
      if (!old || !busy(old.status) || busy(b.status)) continue;
      const what = `${bandName(b.bandId)}${b.mode === "batch" ? `Batch of ${b.total}` : b.mode === "lyric" ? "Lyric video" : "Video"}`;
      const open = () => router.push(b.href);
      if (b.status === "done") {
        const desc = b.failed ? `${b.done} ready, ${b.failed} failed · ${b.title}` : b.mode === "batch" ? `${b.done} videos ready · ${b.title}` : b.title;
        toast({ title: `${what} ready`, description: desc, action: { label: "Open", href: b.href } });
        desktopNotify(`${what} ready`, desc, `build-${b.id}`, open);
      } else if (b.status === "failed") {
        toast({ title: `${what} failed`, description: b.title, variant: "error", action: { label: "See what happened", href: b.href } });
        desktopNotify(`${what} failed`, b.title, `build-${b.id}`, open);
      }
    }

    const seen = new Set(before.failedPosts.map((p) => p.id));
    const fresh = status.failedPosts.filter((p) => !seen.has(p.id));
    if (fresh.length === 1) {
      const p = fresh[0];
      const title = `${bandName(p.bandId)}Post to ${PLATFORM_NAME[p.platform]} failed`;
      toast({ title, description: p.error ?? undefined, variant: "error", action: { label: "See failed posts", href: "/posts" } });
      desktopNotify(title, p.error ?? "Open Posts to retry it.", `post-${p.id}`, () => router.push("/posts"));
    } else if (fresh.length > 1) {
      const title = `${fresh.length} posts failed`;
      toast({ title, variant: "error", action: { label: "See failed posts", href: "/posts" } });
      desktopNotify(title, "Open Posts to retry them.", "posts-failed", () => router.push("/posts"));
    }
  }, [status, router]);

  // First run
  useEffect(() => {
    if (!status || sentToSetup.current || pathname !== "/") return;
    if (status.setup.done || status.setup.songs > 0) return;
    sentToSetup.current = true;
    try {
      // Once per band per session.
      const key = `vg-setup-shown-${status.band.id}`;
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      // ignore
    }
    router.replace("/setup");
  }, [status, pathname, router]);

  return null;
}
