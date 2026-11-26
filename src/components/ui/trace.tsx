import { cn } from "@/lib/utils";

// A vertical list of steps, after shadcn/ui's Trace (ui.shadcn.com/docs/components/base/trace), with the same parts
// and statuses: Trace > TraceLine > TraceIcon, TraceTitle, TraceDescription, TraceIcon (an icon after the title is a
// status indicator). A running line's title shimmers (off with reduced motion). Wrap a TraceLine in a link or button
// to make it interactive; Trace styles that wrapper.

export function Trace({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="trace"
      className={cn(
        "flex flex-col text-sm",
        "[&>a]:rounded-md [&>a]:outline-none [&>a:hover]:bg-secondary/70 [&>a:focus-visible]:ring-2 [&>a:focus-visible]:ring-ring",
        className,
      )}
      {...props}
    />
  );
}

export function TraceLine({ status, className, ...props }: React.ComponentProps<"span"> & { status?: "running" | "error" | "pending" }) {
  return (
    <span
      data-slot="trace-line"
      data-status={status}
      className={cn(
        "group/trace flex min-w-0 items-center gap-2 px-2 py-1.5",
        status === "pending" && "text-muted-foreground",
        status === "error" && "text-destructive",
        className,
      )}
      {...props}
    />
  );
}

export function TraceIcon({ className, ...props }: React.ComponentProps<"span">) {
  return <span data-slot="trace-icon" aria-hidden className={cn("flex shrink-0 text-muted-foreground [&>svg]:size-3.5", className)} {...props} />;
}

export function TraceTitle({ className, ...props }: React.ComponentProps<"span">) {
  return <span data-slot="trace-title" className={cn("min-w-0 flex-1 truncate group-data-[status=running]/trace:trace-shimmer", className)} {...props} />;
}

export function TraceDescription({ className, ...props }: React.ComponentProps<"span">) {
  return <span data-slot="trace-description" className={cn("shrink-0 text-xs tabular-nums text-muted-foreground", className)} {...props} />;
}
