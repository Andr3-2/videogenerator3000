"use client";

import { Keyboard, Menu, PanelLeftClose, PanelLeftOpen, Rocket, Search, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ActivityTrace } from "@/components/shell/activity-trace";
import { BandPicker } from "@/components/shell/band-picker";
import { CommandPalette } from "@/components/shell/command-palette";
import { isRail, openPalette, openShortcuts, subscribeRail, toggleRail } from "@/components/shell/events";
import { isActive, isFocusPage, NAV_GROUPS, navFor, type NavItem } from "@/components/shell/nav";
import { ErrorDialog } from "@/components/shell/error-dialog";
import { LeaveGuard } from "@/components/unsaved";
import { ShortcutsDialog } from "@/components/shell/shortcuts";
import { setupProgress, useAppStatus, type AppStatus } from "@/components/shell/status";
import { StatusEffects } from "@/components/shell/status-effects";
import { UpdateNotice, VersionButton, VersionEffects } from "@/components/shell/version";
import { Toaster } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { installVolumeMemory } from "@/lib/volume";

// The frame around every page.
// - Wide windows (≥ 1024 px): a full sidebar with icons and names, which can be folded to icons (remembered).
// - Medium windows (768–1023 px): the sidebar is icons only, with the name shown on hover or focus.
// - Small windows: a top bar with a ☰ button that opens the menu as a drawer.
// - The setup guide has no menu (isFocusPage), so it has the whole window.

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen md:flex">
      <Suspense fallback={<Chrome />}>
        <ChromeForPage />
      </Suspense>
      <main className="min-w-0 flex-1 p-4 sm:p-6 md:p-8">{children}</main>
      <Toaster />
      <VersionEffects />
      <CommandPalette />
      <ShortcutsDialog />
      <Suspense>
        <StatusEffects />
      </Suspense>
      <Suspense>
        <ErrorDialog />
        <VolumeMemory />
        <LeaveGuard />
      </Suspense>
    </div>
  );
}

/** The menu: the sidebar, or the top bar on small windows. */
function Chrome() {
  return (
    <>
      <Sidebar />
      <MobileBar />
    </>
  );
}

/** No menu on focus pages (the setup guide). */
function ChromeForPage() {
  return isFocusPage(usePathname()) ? null : <Chrome />;
}

function badgeFor(item: NavItem, status: AppStatus | null) {
  if (!status || !item.badge) return null;
  if (item.badge === "rendering" && status.rendering > 0) return { n: status.rendering, label: `${status.rendering} rendering`, tone: "busy" as const };
  const failed = status.failedPosts.filter((p) => p.bandId === status.band.id).length; // the current band's
  if (item.badge === "failed" && failed > 0) return { n: failed, label: `${failed} failed`, tone: "alert" as const };
  return null;
}

/**
 * The menu links, in their groups (Generate, Assets, Share). `foot`: only the ungrouped ones (Settings), shown at the
 * bottom of the menu. `foldable`: the sidebar's links, which hide their names when folded; otherwise names always show.
 */
function NavList({ pathname, foldable, onNavigate, foot = false }: { pathname: string | null; foldable: boolean; onNavigate?: () => void; foot?: boolean }) {
  const status = useAppStatus();
  // A band that only makes videos has no Posts, Calendar or Dashboard.
  const nav = navFor(status?.setup.posting ?? true);
  const link = (item: NavItem & { extra?: string }) => <NavLink key={item.href} item={item} pathname={pathname} foldable={foldable} onNavigate={onNavigate} status={status} />;
  if (foot) return <ul className="flex flex-col gap-0.5">{nav.filter((n) => !n.group).map(link)}</ul>;
  // "Finish setup" stays at the top of the menu until the wizard is finished or skipped, or everything it checks is ready.
  const progress = status && !status.setup.done ? setupProgress(status.setup) : null;
  const setup = progress && progress.done < progress.total ? progress : null;
  return (
    <ul className="flex flex-col gap-0.5">
      {setup && link({ href: "/setup", label: "Finish setup", Icon: Rocket, extra: `${setup.done}/${setup.total}` })}
      {NAV_GROUPS.map((group) => {
        const items = nav.filter((n) => n.group === group);
        if (!items.length) return null;
        return (
          <li key={group} className="flex flex-col gap-0.5 [&+&]:mt-3">
            {/* Folded to icons, a line stands in for the group's name. */}
            <span className={cn("px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground", foldable && "hidden sidebar-open:block")}>{group}</span>
            {foldable && <span aria-hidden className="mx-2 mb-1 border-t sidebar-open:hidden" />}
            <ul aria-label={group} className="flex flex-col gap-0.5">
              {items.map(link)}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

function NavLink({
  item,
  pathname,
  foldable,
  onNavigate,
  status,
}: {
  item: NavItem & { extra?: string };
  pathname: string | null;
  foldable: boolean;
  onNavigate?: () => void;
  status: AppStatus | null;
}) {
  const active = pathname !== null && isActive(item.href, pathname);
  const badge = badgeFor(item, status);
  const name = item.extra ? `${item.label} (${item.extra} done)` : badge ? `${item.label}, ${badge.label}` : item.label;
  return (
    <li>
      <Link
        href={item.href}
        onClick={onNavigate}
        aria-label={name}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group relative flex h-10 items-center gap-3 rounded-md px-3 text-sm",
          foldable && "justify-center px-0 sidebar-open:justify-start sidebar-open:px-3",
          active ? "bg-secondary font-semibold text-foreground" : "text-muted-foreground hover:bg-secondary/70 hover:text-foreground",
        )}
      >
        <item.Icon className={cn("size-[18px] shrink-0", active && "text-foreground")} aria-hidden />
        <span className={cn("truncate", foldable && "hidden sidebar-open:inline")}>{item.label}</span>
        {item.extra && (
          <span className={cn("ml-auto text-xs font-normal tabular-nums text-muted-foreground", foldable && "hidden sidebar-open:inline")}>{item.extra}</span>
        )}
        {badge && (
          <span
            aria-hidden
            className={cn(
              "grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
              badge.tone === "alert" ? "bg-destructive text-white" : "bg-primary text-primary-foreground",
              foldable
                ? "absolute -top-0.5 right-0.5 h-4 min-w-4 px-1 text-[10px] sidebar-open:static sidebar-open:ml-auto sidebar-open:h-5 sidebar-open:min-w-5 sidebar-open:px-1.5 sidebar-open:text-[11px]"
                : "ml-auto",
              badge.tone === "busy" && "animate-pulse",
            )}
          >
            {badge.n}
          </span>
        )}
        {foldable && <Tip>{item.label}</Tip>}
      </Link>
    </li>
  );
}

/** The name next to an icon in the folded sidebar, on hover or keyboard focus. */
function Tip({ children }: { children: React.ReactNode }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute left-full z-50 ml-3 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background opacity-0 shadow-md transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 sidebar-open:hidden"
    >
      {children}
    </span>
  );
}

function NavLinks(props: { foldable: boolean; onNavigate?: () => void; foot?: boolean }) {
  return <NavList pathname={usePathname()} {...props} />;
}

function Nav(props: { foldable: boolean; onNavigate?: () => void; foot?: boolean }) {
  return (
    <Suspense fallback={<NavList pathname={null} {...props} />}>
      <NavLinks {...props} />
    </Suspense>
  );
}

function SearchButton({ foldable }: { foldable: boolean }) {
  return (
    <button
      type="button"
      onClick={openPalette}
      aria-label="Search and jump to…"
      className={cn(
        "group relative flex h-10 items-center gap-3 rounded-md border bg-background px-3 text-sm text-muted-foreground hover:border-foreground/40 hover:text-foreground",
        foldable &&
          "justify-center border-transparent bg-transparent px-0 sidebar-open:justify-start sidebar-open:border-border sidebar-open:bg-background sidebar-open:px-3",
      )}
    >
      <Search className="size-[18px] shrink-0" aria-hidden />
      <span className={cn("flex-1 text-left", foldable && "hidden sidebar-open:inline")}>Search…</span>
      <kbd className={cn("rounded border px-1.5 text-[11px]", foldable && "hidden sidebar-open:inline")}>{isMac() ? "⌘" : "Ctrl"} K</kbd>
      {foldable && <Tip>Search</Tip>}
    </button>
  );
}

function Sidebar() {
  const rail = useSyncExternalStore(subscribeRail, isRail, () => false);
  return (
    <aside
      aria-label="Main"
      style={{ viewTransitionName: "app-sidebar" }}
      className="sticky top-0 z-30 hidden h-screen w-[4.25rem] shrink-0 flex-col gap-4 border-r bg-card px-2.5 py-5 transition-[width] duration-200 sidebar-open:w-64 sidebar-open:px-4 md:flex"
    >
      <Link href="/" aria-label="VIDEO GENERATOR 3000, Songs" className="px-1 sidebar-open:px-3">
        <span className="hidden text-[15px] font-extrabold leading-tight tracking-wide sidebar-open:block">VIDEO GENERATOR 3000</span>
        <span className="grid h-10 place-items-center rounded-md bg-primary text-sm font-extrabold tracking-tight text-primary-foreground sidebar-open:hidden">
          VG
        </span>
      </Link>
      <SearchButton foldable />
      <BandPicker foldable />
      <nav aria-label="Pages" className="min-h-0 flex-1 sidebar-open:overflow-y-auto">
        <Nav foldable />
      </nav>
      <div className="flex flex-col gap-2">
        <Nav foldable foot />
        {/* Hidden when the menu is folded to icons: there's no room for the lines (the version's dot still shows). */}
        <UpdateNotice className="hidden sidebar-open:flex" />
        <ActivityTrace className="-mx-2 hidden border-t pt-3 sidebar-open:flex" />
        <div className="flex flex-col items-center gap-1 sidebar-open:flex-row sidebar-open:justify-between">
          <button
            type="button"
            onClick={openShortcuts}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            className="grid size-10 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <Keyboard className="size-[18px]" aria-hidden />
          </button>
          <VersionButton className="sidebar-open:mr-auto" />
          {/* Folding only applies on wide windows; medium windows always show icons. */}
          <button
            type="button"
            onClick={toggleRail}
            aria-label={rail ? "Show the full menu" : "Fold the menu to icons"}
            title={rail ? "Show the full menu" : "Fold the menu to icons"}
            className="hidden size-10 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground lg:grid"
          >
            {rail ? <PanelLeftOpen className="size-[18px]" aria-hidden /> : <PanelLeftClose className="size-[18px]" aria-hidden />}
          </button>
        </div>
      </div>
    </aside>
  );
}

function MobileBar() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const show = () => {
    ref.current?.showModal();
    setOpen(true);
  };
  const hide = () => {
    ref.current?.close();
    setOpen(false);
  };
  const status = useAppStatus();
  const alerts = (status?.failedPosts.filter((p) => p.bandId === status.band.id).length ?? 0) + (status?.rendering ?? 0);
  return (
    <>
      <header
        style={{ viewTransitionName: "app-topbar" }}
        className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-card/90 px-2 backdrop-blur md:hidden"
      >
        <button
          type="button"
          onClick={show}
          aria-label="Open the menu"
          aria-expanded={open}
          className="relative grid size-10 place-items-center rounded-md hover:bg-secondary"
        >
          <Menu className="size-5" aria-hidden />
          {alerts > 0 && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-destructive" aria-hidden />}
        </button>
        <Link href="/" className="text-sm font-extrabold tracking-wide">
          VIDEO GENERATOR 3000
        </Link>
        <button type="button" onClick={openPalette} aria-label="Search" className="ml-auto grid size-10 place-items-center rounded-md hover:bg-secondary">
          <Search className="size-5" aria-hidden />
        </button>
      </header>
      <dialog
        ref={ref}
        aria-label="Menu"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) hide(); // a click on the backdrop
        }}
        className="drawer fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-dvh w-72 max-w-[85vw] border-r bg-card p-0 text-foreground shadow-xl"
      >
        <div className="flex h-full flex-col gap-4 px-4 py-4">
          <div className="flex items-center justify-between">
            <span className="px-3 text-[15px] font-extrabold tracking-wide">VIDEO GENERATOR 3000</span>
            <button type="button" onClick={hide} aria-label="Close the menu" className="grid size-10 place-items-center rounded-md hover:bg-secondary">
              <X className="size-5" aria-hidden />
            </button>
          </div>
          <BandPicker onNavigate={hide} />
          <nav aria-label="Pages" className="min-h-0 flex-1 overflow-y-auto">
            <Nav foldable={false} onNavigate={hide} />
          </nav>
          <Nav foldable={false} onNavigate={hide} foot />
          <UpdateNotice />
          <div onClick={hide}>
            <ActivityTrace className="-mx-2 border-t pt-3" />
          </div>
          <VersionButton className="self-start" />
        </div>
      </dialog>
    </>
  );
}

/** Every player starts at the volume chosen last (src/lib/volume.ts). */
function VolumeMemory() {
  useEffect(() => installVolumeMemory(), []);
  return null;
}
