// Moving through the setup guide (src/components/setup/setup-wizard.tsx): the intro page, then the steps in order, only
// with Next and Back (steps can't be jumped to). A step gets its check once Next was pressed on it. Kept by step id, so
// the checks stay right when the steps change (choosing "Just make videos" drops Buffer and video hosting).

/** `at`: the step shown, -1 for the intro page. `passed`: the steps Next was pressed on. */
export type Flow = { at: number; passed: string[] };

export const FLOW_START: Flow = { at: -1, passed: [] };

/** Next (or "Get started" on the intro page): check the step and show the following one. */
export function forward(f: Flow, ids: string[]): Flow {
  const at = clampStep(f.at, ids);
  const id = ids[at];
  return { at: Math.min(at + 1, ids.length - 1), passed: at >= 0 && id && !f.passed.includes(id) ? [...f.passed, id] : f.passed };
}

/** Back: the step before, or the intro page from the first step. Checks stay. */
export const backward = (f: Flow, ids: string[]): Flow => ({ ...f, at: Math.max(clampStep(f.at, ids) - 1, -1) });

/** The step to show when there are fewer steps than before. */
export const clampStep = (at: number, ids: string[]) => Math.min(at, ids.length - 1);

/** The name made up for the first artist (src/lib/bands.ts) when nothing else was known. */
export const PLACEHOLDER_ARTIST = "My band";

/** The intro page's artist name to start from: empty while it's still the made-up one, so it gets a real name. */
export const suggestedArtistName = (name: string) => (name.trim() === PLACEHOLDER_ARTIST ? "" : name);
