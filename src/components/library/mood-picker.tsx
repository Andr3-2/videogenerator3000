"use client";

import { Plus, X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { cn } from "@/lib/utils";

export type Mood = { id: string; name: string; isDefault?: boolean; clips?: number };

/**
 * What's chosen in a MoodPicker: existing moods by id (`selected`), new ones by name (`newNames`). Spread `picker` into
 * the MoodPicker: `<MoodPicker moods={moods} {...choice.picker} />`.
 */
export function useMoodChoice(initial: string[] = []) {
  const [selected, setSelected] = useState(initial);
  const [newNames, setNewNames] = useState<string[]>([]);
  const onChange = (s: string[], n: string[]) => {
    setSelected(s);
    setNewNames(n);
  };
  return { selected, newNames, picker: { selected, newNames, onChange } };
}

/**
 * Choose moods: tap existing ones, or type to filter and press Enter to add a new one.
 * New moods are returned by name in `newNames` and created when the clip is saved.
 */
export function MoodPicker({
  moods,
  selected,
  newNames,
  onChange,
  label = "Moods",
}: {
  moods: Mood[];
  selected: string[];
  newNames: string[];
  onChange: (selected: string[], newNames: string[]) => void;
  label?: string;
}) {
  const [text, setText] = useState("");
  const id = useId();
  const typed = text.trim().replace(/\s+/g, " ");
  const match = useMemo(() => moods.find((m) => m.name.toLowerCase() === typed.toLowerCase()), [moods, typed]);
  const suggestions = typed ? moods.filter((m) => m.name.toLowerCase().includes(typed.toLowerCase()) && !selected.includes(m.id)) : [];
  const isNew = typed && !match && !newNames.some((n) => n.toLowerCase() === typed.toLowerCase());

  function toggle(moodId: string) {
    onChange(selected.includes(moodId) ? selected.filter((m) => m !== moodId) : [...selected, moodId], newNames);
  }

  function add() {
    if (!typed) return;
    if (match) {
      if (!selected.includes(match.id)) onChange([...selected, match.id], newNames);
    } else if (isNew) {
      onChange(selected, [...newNames, typed]);
    }
    setText("");
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pick moods">
        {moods.map((m) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={selected.includes(m.id)}
            onClick={() => toggle(m.id)}
            className={cn(
              "inline-flex min-h-8 items-center gap-1 rounded-full border px-3 text-sm",
              selected.includes(m.id) ? "border-primary bg-primary text-primary-foreground" : "hover:bg-secondary",
            )}
          >
            {m.name}
            {typeof m.clips === "number" && <span className={cn("text-xs", selected.includes(m.id) ? "opacity-70" : "text-muted-foreground")}>{m.clips}</span>}
          </button>
        ))}
        {newNames.map((n) => (
          <span key={n} className="inline-flex min-h-8 items-center gap-1 rounded-full border border-primary bg-primary pl-3 pr-1 text-sm text-primary-foreground">
            {n} <span className="text-xs opacity-70">new</span>
            <button type="button" aria-label={`Remove ${n}`} onClick={() => onChange(selected, newNames.filter((x) => x !== n))} className="rounded-full p-1 hover:bg-white/20">
              <X className="size-3" aria-hidden />
            </button>
          </span>
        ))}
      </div>
      <div className="relative">
        <input
          id={id}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder="Type a mood: pick one or press Enter to create it"
          maxLength={40}
          className="h-9 w-full rounded-md border bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
        {(suggestions.length > 0 || isNew) && (
          <div className="absolute left-0 right-0 top-full z-10 mt-1 overflow-hidden rounded-md border bg-card shadow-md">
            {suggestions.slice(0, 6).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  onChange([...selected, m.id], newNames);
                  setText("");
                }}
                className="block w-full px-3 py-2 text-left text-sm hover:bg-secondary"
              >
                {m.name}
              </button>
            ))}
            {isNew && (
              <button type="button" onClick={add} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-secondary">
                <Plus className="size-4" aria-hidden /> Create &ldquo;{typed}&rdquo;
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
