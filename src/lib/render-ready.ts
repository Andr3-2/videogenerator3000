// When "Render video" / "Render N videos" (and Next on the look step) can be pressed on the make-video page, and if
// not, the reason shown next to the button. Footage comes from clips with the chosen moods, so at least one is needed.

export function renderBlocker(a: { moodCount: number; styleCount: number; lengthError: string | null; batch: boolean }): string | null {
  if (a.lengthError) return a.lengthError;
  if (!a.moodCount) return "Pick at least one footage mood.";
  if (!a.styleCount) return a.batch ? "Pick at least one caption style." : "Pick a caption style.";
  return null;
}
