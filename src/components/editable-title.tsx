"use client";

import { Pencil } from "lucide-react";
import { useState } from "react";

/**
 * The app's way to rename things: the title with a small pencil button. Clicking it turns the
 * title into a text box; Enter or clicking away saves straight away, Escape cancels.
 */
export function EditableTitle({
  value,
  onSave,
  label,
  maxLength = 200,
}: {
  value: string;
  onSave: (title: string) => void | Promise<void>;
  /** What the pencil does, e.g. "Rename song". */
  label: string;
  maxLength?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null); // null = not editing

  function save() {
    if (draft === null) return;
    const title = draft.trim();
    setDraft(null);
    if (title && title !== value) onSave(title);
  }

  if (draft === null) {
    return (
      <div className="flex items-center gap-1.5">
        <h1 className="text-2xl font-bold tracking-tight">{value}</h1>
        <button
          type="button"
          onClick={() => setDraft(value)}
          aria-label={label}
          title={label}
          className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <Pencil className="size-4" aria-hidden />
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label htmlFor="editable-title" className="sr-only">
        {label}
      </label>
      <input
        id="editable-title"
        autoFocus
        value={draft}
        maxLength={maxLength}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Escape" && setDraft(null)}
        className="w-full min-w-64 rounded-md border bg-card px-2 py-0.5 text-2xl font-bold tracking-tight outline-none focus:ring-2 focus:ring-ring"
      />
    </form>
  );
}
