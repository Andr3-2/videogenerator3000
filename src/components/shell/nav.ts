import { CalendarDays, Captions, ChartColumnBig, Clapperboard, Film, Music, Scissors, Send, Settings, Type } from "lucide-react";

// The menu follows what the app is for: make content (Generate) from what you have (Assets), then put it out (Share).

export type NavGroup = "Generate" | "Assets" | "Share";

/** `posting`: only shown when the band posts its videos (src/lib/posting-mode.ts). No group: at the foot of the menu. */
export type NavItem = { href: string; label: string; Icon: typeof Music; group?: NavGroup; badge?: "rendering" | "failed"; posting?: true };

export const NAV: NavItem[] = [
  { href: "/make", label: "Generate clips", Icon: Scissors, group: "Generate" },
  { href: "/lyric-video", label: "Generate video", Icon: Captions, group: "Generate" },
  { href: "/library", label: "Library", Icon: Film, group: "Assets" },
  { href: "/captions", label: "Captions", Icon: Type, group: "Assets" },
  { href: "/", label: "Songs", Icon: Music, group: "Assets" },
  { href: "/videos", label: "Videos", Icon: Clapperboard, group: "Share", badge: "rendering" },
  { href: "/posts", label: "Posts", Icon: Send, group: "Share", badge: "failed", posting: true },
  { href: "/calendar", label: "Calendar", Icon: CalendarDays, group: "Share", posting: true },
  { href: "/dashboard", label: "Dashboard", Icon: ChartColumnBig, group: "Share", posting: true },
  { href: "/settings", label: "Settings", Icon: Settings },
];

export const NAV_GROUPS: NavGroup[] = ["Generate", "Assets", "Share"];

/** The menu for a band that posts, or only makes videos. */
export const navFor = (posting: boolean) => NAV.filter((n) => posting || !n.posting);

/** Pages shown without the menu, so nothing distracts from them: the setup guide. */
export const isFocusPage = (pathname: string) => pathname === "/setup" || pathname.startsWith("/setup/");

/** Which menu item a page belongs to: a song's pages are Songs; a batch and a video are Videos. */
export function isActive(href: string, pathname: string) {
  if (href === "/") return pathname === "/" || pathname.startsWith("/songs");
  if (href === "/videos") return pathname.startsWith("/videos") || pathname.startsWith("/batches");
  return pathname === href || pathname.startsWith(`${href}/`);
}
