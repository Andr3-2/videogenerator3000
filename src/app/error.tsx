"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { reportError } from "@/lib/app-errors";

// A page that crashed while drawing: the error goes to the app's error dialog (with Copy details), and the page
// offers to try again. The menu stays, so you can go elsewhere.
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportError({
      title: "This page couldn't be shown",
      message: error.message || "Something went wrong while drawing it.",
      details: [error.digest && `Digest: ${error.digest}`, error.stack].filter(Boolean).join("\n") || undefined,
    });
  }, [error]);
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-24 text-center">
      <AlertTriangle className="size-8 text-red-600" aria-hidden />
      <h1 className="text-lg font-semibold">This page couldn&apos;t be shown</h1>
      <p className="text-sm text-muted-foreground">Something went wrong while drawing it. Try again, or open another page from the menu.</p>
      <Button onClick={reset}>
        <RotateCcw aria-hidden /> Try again
      </Button>
    </div>
  );
}
