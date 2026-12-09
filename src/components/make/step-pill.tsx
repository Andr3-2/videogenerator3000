import { Check } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/** One step in a Generate page's step bar: done (a tick; a link back when `href` is given), current, or later. */
export function StepPill({ n, label, state, href }: { n: number; label: string; state: "done" | "current" | "later"; href?: string }) {
  const body = (
    <>
      <span className="tabular-nums">{state === "done" ? <Check className="size-3.5" aria-label="done" /> : n}</span> {label}
    </>
  );
  const cls = cn(
    "flex items-center gap-2 rounded-full border px-3 py-1",
    state === "current" ? "border-primary bg-primary text-primary-foreground" : state === "done" ? "text-foreground" : "text-muted-foreground",
  );
  return (
    <li aria-current={state === "current" ? "step" : undefined}>
      {href ? (
        <Link href={href} className={cn(cls, "hover:bg-secondary")}>
          {body}
        </Link>
      ) : (
        <span className={cls}>{body}</span>
      )}
    </li>
  );
}
