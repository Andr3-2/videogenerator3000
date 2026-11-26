import { cn } from "@/lib/utils";

/** A grey placeholder shape that shimmers while its content loads (`.skeleton` in globals.css). */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton", className)} />;
}

/** A page-sized placeholder: a title, a line, and a few cards. Announces "Loading" to screen readers. */
export function PageSkeleton({ cards = 6, tall = false }: { cards?: number; tall?: boolean }) {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Loading">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className={cn("grid gap-4", tall ? "grid-cols-[repeat(auto-fill,minmax(160px,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(230px,1fr))]")}>
        {Array.from({ length: cards }, (_, i) => (
          <Skeleton key={i} className={tall ? "aspect-[9/16]" : "h-36"} />
        ))}
      </div>
    </div>
  );
}
