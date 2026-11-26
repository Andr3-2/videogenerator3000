import { CalendarDays, ChartColumnBig, Film, Music, Send, Settings, Type } from "lucide-react";

export type NavItem = { href: string; label: string; Icon: typeof Music; badge?: "rendering" | "failed" };

export const NAV: NavItem[] = [
  { href: "/", label: "Songs", Icon: Music, badge: "rendering" },
  { href: "/library", label: "Library", Icon: Film },
  { href: "/captions", label: "Caption styles", Icon: Type },
  { href: "/posts", label: "Posts", Icon: Send, badge: "failed" },
  { href: "/calendar", label: "Calendar", Icon: CalendarDays },
  { href: "/dashboard", label: "Dashboard", Icon: ChartColumnBig },
  { href: "/settings", label: "Settings", Icon: Settings },
];

/** Songs also covers a song's pages, its batches and videos. */
export function isActive(href: string, pathname: string) {
  if (href === "/") return pathname === "/" || pathname.startsWith("/songs") || pathname.startsWith("/batches") || pathname.startsWith("/videos");
  return pathname.startsWith(href);
}
