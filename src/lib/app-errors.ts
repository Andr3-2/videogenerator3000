// Unexpected errors anywhere in the app (a server route that crashed, the server out of reach, a bug in the page)
// are collected here and shown in one dialog (src/components/shell/error-dialog.tsx). Errors about something the
// person typed stay next to that field: routes answer those with a 4xx and a JSON { error } the page shows itself.

export type AppError = { title: string; message: string; details?: string; at: number; count: number };

/** Add an error, folding a repeat of the one already shown (a poll failing every 2 s) into a count. Keeps the last 5. */
export function addError(list: AppError[], e: Omit<AppError, "at" | "count">, at = Date.now()): AppError[] {
  const same = list.find((x) => x.title === e.title && x.message === e.message);
  if (same) return list.map((x) => (x === same ? { ...x, count: x.count + 1, at, details: e.details ?? x.details } : x));
  return [...list, { ...e, at, count: 1 }].slice(-5);
}

/** Browser noise that isn't the app's problem. */
export function ignorable(message: string) {
  return (
    message === "Script error." || // a script from another site: no details given
    /ResizeObserver loop/.test(message) ||
    /AbortError|The user aborted a request|signal is aborted/i.test(message) ||
    /play\(\) request was interrupted|play\(\) failed because the user didn't interact/i.test(message)
  );
}

/**
 * Whether a response from the app's own API needs the dialog: a 5xx the route didn't explain. A route that answers
 * with a JSON { error } is handled by its page (the disk is full, a platform refused a picture…).
 */
export function unexpectedResponse(url: string, status: number, body: string) {
  if (status < 500 || !isApi(url)) return false;
  try {
    const data = JSON.parse(body) as { error?: unknown };
    if (typeof data?.error === "string" && data.error) return false;
  } catch {
    // not JSON: the route crashed
  }
  return true;
}

export function isApi(url: string) {
  try {
    const u = new URL(url, "http://app");
    return u.pathname.startsWith("/api/") && (u.host === "app" || (typeof location !== "undefined" && u.host === location.host));
  } catch {
    return false;
  }
}

/** The text copied by "Copy details": what happened, where and when, for a bug report. */
export function errorReport(e: AppError, page: string) {
  return [`${e.title}: ${e.message}`, e.details, `Page: ${page}`, `Time: ${new Date(e.at).toISOString()}`, e.count > 1 ? `Happened ${e.count} times` : null]
    .filter(Boolean)
    .join("\n");
}

// The store the dialog reads.
let errors: AppError[] = [];
const listeners = new Set<() => void>();

export function reportError(e: Omit<AppError, "at" | "count">) {
  if (ignorable(e.message)) return;
  errors = addError(errors, e);
  listeners.forEach((l) => l());
}

export function dismissErrors() {
  errors = [];
  listeners.forEach((l) => l());
}

export const currentErrors = () => errors;

export function subscribeErrors(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
