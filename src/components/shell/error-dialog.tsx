"use client";

import { AlertTriangle, Copy } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { currentErrors, dismissErrors, errorReport, isApi, reportError, subscribeErrors, unexpectedResponse } from "@/lib/app-errors";

let installed = false;
let leaving = false;

/**
 * Watch the whole page for unexpected errors (src/lib/app-errors.ts): calls to the app's API that fail to reach it or
 * crash on the server, and errors nobody caught in the page. Installed once, for as long as the app is open.
 */
function install() {
  if (installed) return;
  installed = true;
  // Requests cut short because the page is being left or reloaded aren't errors.
  window.addEventListener("pagehide", () => (leaving = true));
  window.addEventListener("pageshow", () => (leaving = false));

  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const where = `${method} ${new URL(url, location.href).pathname}`;
    let res: Response;
    try {
      res = await original(input, init);
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === "AbortError";
      if (!aborted && !leaving && isApi(url))
        reportError({ title: "Can't reach the app", message: `${where} didn't get an answer. Is the app still running?`, details: String(err) });
      throw err;
    }
    if (res.status >= 500 && isApi(url)) {
      // Read a copy, so the page still gets the whole response.
      res
        .clone()
        .text()
        .then((body) => {
          if (unexpectedResponse(url, res.status, body))
            reportError({ title: "Something went wrong on the server", message: `${where} failed (${res.status}).`, details: body.slice(0, 2000) || undefined });
        })
        .catch(() => undefined);
    }
    return res;
  };

  window.addEventListener("error", (e) => {
    const err = e.error as unknown;
    reportError({ title: "Something went wrong in the page", message: err instanceof Error ? err.message : e.message, details: err instanceof Error ? err.stack : undefined });
  });
  window.addEventListener("unhandledrejection", (e) => {
    const err = e.reason as unknown;
    if (err instanceof DOMException && err.name === "AbortError") return;
    // A failed fetch was reported above with what it was for.
    if (err instanceof TypeError && /fetch|network/i.test(err.message)) return;
    reportError({ title: "Something went wrong in the page", message: err instanceof Error ? err.message : String(err), details: err instanceof Error ? err.stack : undefined });
  });
}

/** The dialog for unexpected errors, mounted once by the app shell. */
export function ErrorDialog() {
  useEffect(install, []);
  const errors = useSyncExternalStore(subscribeErrors, currentErrors, () => []);
  const pathname = usePathname();
  const open = errors.length > 0;
  const latest = errors[errors.length - 1];

  async function copy() {
    const text = errors.map((e) => errorReport(e, pathname ?? location.pathname)).join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: "Details copied" });
    } catch {
      toast({ title: "Couldn't copy the details" });
    }
  }

  return (
    <Dialog open={open} onClose={dismissErrors} title={latest?.title ?? "Something went wrong"}>
      {latest && (
        <div role="alert" className="flex flex-col gap-4">
          <div className="flex gap-3">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-600" aria-hidden />
            <div className="flex min-w-0 flex-col gap-1 text-sm">
              <p>{latest.message}</p>
              {latest.count > 1 && <p className="text-muted-foreground">This happened {latest.count} times.</p>}
              <p className="text-muted-foreground">
                What you were doing may not have finished. Try again; if it keeps happening, copy the details and send them along.
              </p>
            </div>
          </div>
          {errors.length > 1 && (
            <ul className="flex flex-col gap-1 rounded-md bg-secondary px-3 py-2 text-xs text-muted-foreground">
              {errors.slice(0, -1).map((e) => (
                <li key={`${e.title}-${e.message}`}>
                  {e.title}: {e.message}
                  {e.count > 1 && ` (×${e.count})`}
                </li>
              ))}
            </ul>
          )}
          {latest.details && (
            <details className="text-xs">
              <summary className="cursor-pointer text-muted-foreground">Details</summary>
              <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-secondary p-2">{latest.details}</pre>
            </details>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={copy}>
              <Copy aria-hidden /> Copy details
            </Button>
            <Button onClick={dismissErrors}>Close</Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
