"use client";

import Link from "next/link";
import { ActionMenu, type MenuItem } from "@/components/ui/menu";
import { SelectBox } from "@/components/ui/selection";
import { cn } from "@/lib/utils";

/** The grid every card list uses, so cards are the same width on every page. */
export const CARD_GRID = "grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-4";

const ASPECT = { portrait: "aspect-[9/16]", square: "aspect-square", wide: "aspect-video" } as const;

/**
 * One card for every asset or result (songs, clips, videos, caption styles): the picture, the title with a status line
 * under it, and the ⋯ menu in the same corner. With `onSelect`, a tick box shows in the picture's corner on hover (and
 * stays while anything is picked); `picked` outlines the card.
 */
export function AssetCard({
  href,
  onOpen,
  openLabel,
  media,
  aspect = "portrait",
  dark = true,
  stack = false,
  title,
  meta,
  status,
  menu,
  picked,
  selecting,
  onSelect,
  className,
  style,
  hoverProps,
}: {
  href?: string;
  onOpen?: () => void;
  /** What opening does, for screen readers: "Open clip Surf 1". */
  openLabel: string;
  media: React.ReactNode;
  aspect?: keyof typeof ASPECT;
  /** The picture's backdrop: dark for video, the card colour for songs. */
  dark?: boolean;
  /** Drawn as a stack (a source with clips in it, a batch of videos). */
  stack?: boolean;
  title: React.ReactNode;
  /** Small text on the title's right, e.g. a length. */
  meta?: React.ReactNode;
  status?: React.ReactNode;
  menu?: (MenuItem | false | null | undefined)[];
  picked?: boolean;
  /** Something in the list is picked: the tick boxes stay visible. */
  selecting?: boolean;
  onSelect?: (on: boolean, shift: boolean) => void;
  className?: string;
  style?: React.CSSProperties;
  /** From `useHover`: cards that play their video while hovered or focused. */
  hoverProps?: React.HTMLAttributes<HTMLDivElement>;
}) {
  const frame = cn(
    "relative block w-full overflow-hidden rounded-lg border text-left transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    ASPECT[aspect],
    dark ? "bg-zinc-900" : "bg-secondary/60",
    picked ? "ring-2 ring-primary" : "group-hover/card:shadow-md",
  );
  const label = typeof title === "string" ? title : undefined;
  return (
    <div className={cn("group/card flex animate-rise-in flex-col gap-2", className)} style={style}>
      <div className="relative" {...hoverProps}>
        {stack && (
          <>
            <div aria-hidden className="absolute inset-x-3 -top-2 h-full rounded-lg border bg-zinc-300" />
            <div aria-hidden className="absolute inset-x-1.5 -top-1 h-full rounded-lg border bg-zinc-400" />
          </>
        )}
        {href ? (
          <Link href={href} aria-label={openLabel} className={frame}>
            {media}
          </Link>
        ) : (
          <button type="button" onClick={onOpen} aria-label={openLabel} className={frame}>
            {media}
          </button>
        )}
        {onSelect && (
          <span
            className={cn(
              "absolute left-1.5 top-1.5 flex size-7 items-center justify-center rounded-md bg-black/55 opacity-0 transition-opacity group-hover/card:opacity-100 focus-within:opacity-100",
              (picked || selecting) && "opacity-100",
            )}
          >
            <SelectBox checked={!!picked} onChange={onSelect} label={`Select ${label ?? "this"}`} />
          </span>
        )}
      </div>
      <div className="flex min-w-0 items-start gap-1">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-medium" title={label}>
              {title}
            </span>
            {meta && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{meta}</span>}
          </div>
          {status && <div className="mt-0.5 text-xs text-muted-foreground">{status}</div>}
        </div>
        {menu && <ActionMenu items={menu} size="sm" label={`More for ${label ?? "this"}`} className="-mr-1 -mt-0.5" />}
      </div>
    </div>
  );
}
