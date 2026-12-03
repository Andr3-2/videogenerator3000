import { CalendarDays, ChartColumnBig, Film, Music, Send, Settings, Type } from "lucide-react";

/** `posting`: only shown when the band posts its videos (src/lib/posting-mode.ts). */
export type NavItem = { href: string; label: string; Icon: typeof Music; badge?: "rendering" | "failed"; posting?: true };

export const NAV: NavItem[] = [
  { href: "/", label: "Songs", Icon: Music, badge: "rendering" },
  { href: "/library", label: "Library", Icon: Film },
  { href: "/captions", label: "Caption styles", Icon: Type },
  { href: "/posts", label: "Posts", Icon: Send, badge: "failed", posting: true },
  { href: "/calendar", label: "Calendar", Icon: CalendarDays, posting: true },
  { href: "/dashboard", label: "Dashboard", Icon: ChartColumnBig, posting: true },
  { href: "/settings", label: "Settings", Icon: Settings },
];

/** The menu for a band that posts, or only makes videos. */
export const navFor = (posting: boolean) => NAV.filter((n) => posting || !n.posting);

/** Pages shown without the menu, so nothing distracts from them: the setup guide. */
export const isFocusPage = (pathname: string) => pathname === "/setup" || pathname.startsWith("/setup/");

/** Songs also covers a song's pages, its batches and videos. */
export function isActive(href: string, pathname: string) {
  if (href === "/") return pathname === "/" || pathname.startsWith("/songs") || pathname.startsWith("/batches") || pathname.startsWith("/videos");
  return pathname.startsWith(href);
}
