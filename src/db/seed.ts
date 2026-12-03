// Adds the default moods and caption font presets. Safe to run on every start.
import { eq } from "drizzle-orm";
import { DEFAULT_CAPTION_SETTINGS as D, type CaptionSettings } from "../lib/caption-settings";
import { db, schema } from "./index";

const defaultMoods = ["Dark", "Energetic", "Dreamy", "Calm"];

// The 8 presets from the spec. "Narrow", "Serif" and "Sans" are style names, so a free font stands in.
// Alte Haas Grotesk waits for a licence check; Schibsted Grotesk stands in until then.
const presetFonts = [
  { name: "TikTok Sans", family: "TikTok Sans" },
  { name: "Inter Bold", family: "Inter" },
  { name: "Narrow", family: "Archivo Narrow" },
  { name: "Bebas", family: "Bebas Neue" },
  { name: "Rubik Mono", family: "Rubik Mono One" },
  { name: "Alte Haas", family: "Schibsted Grotesk" },
  { name: "Serif", family: "Instrument Serif" },
  { name: "Sans", family: "DM Sans" },
];

// Three starting styles, added only when there are no styles yet.
const starterStyles: { name: string; font: string; settings: CaptionSettings }[] = [
  { name: "Bold build-up", font: "TikTok Sans", settings: D },
  {
    name: "Clean karaoke",
    font: "Inter Bold",
    settings: {
      ...D,
      size: 72,
      textCase: "asWritten",
      shadow: { distance: 3, softness: 10, color: "rgba(0,0,0,0.7)" },
      emphasis: { ...D.emphasis, scale: 1.25, color: "#7cf5ff", pop: false },
      motion: { ...D.motion, appear: "whole", lines: "stack", activeColor: "#7cf5ff", positionY: 0.62 },
    },
  },
  {
    name: "Big moving words",
    font: "Bebas",
    settings: {
      ...D,
      size: 150,
      letterSpacingEm: 0.02,
      outline: { weight: 3, color: "#000000" },
      shadow: { distance: 0, softness: 0, color: "rgba(0,0,0,0)" },
      glow: 0.25,
      emphasis: { ...D.emphasis, scale: 1.5, color: "#ff4d6d", pop: true },
      motion: { ...D.motion, appear: "one", placement: "moves" },
    },
  },
];

async function main() {
  await db
    .insert(schema.moods)
    .values(defaultMoods.map((name) => ({ name, isDefault: true })))
    .onConflictDoNothing({ target: schema.moods.name });
  await db
    .insert(schema.fonts)
    .values(presetFonts.map((f) => ({ ...f, isPreset: true })))
    .onConflictDoNothing({ target: schema.fonts.name });
  const anyStyle = await db.query.captionStyles.findFirst();
  if (!anyStyle) {
    for (const style of starterStyles) {
      const font = await db.query.fonts.findFirst({ where: eq(schema.fonts.name, style.font) });
      await db.insert(schema.captionStyles).values({ name: style.name, fontId: font?.id ?? null, settings: style.settings, starter: true });
    }
  }
  console.log("Seed done: default moods, font presets and starter caption styles are in place.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
