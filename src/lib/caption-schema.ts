import { z } from "zod";

const color = z.string().max(40);

// Validates caption style settings coming from the designer. Ranges match the sliders.
export const captionSettingsSchema = z.object({
  size: z.number().min(24).max(240),
  width: z.number().min(0.6).max(1.6),
  letterSpacingEm: z.number().min(-0.1).max(0.5),
  lineHeight: z.number().min(0.7).max(2),
  textCase: z.enum(["asWritten", "upper", "lower", "title"]),
  bold: z.boolean(),
  italic: z.boolean(),
  underline: z.boolean(),
  fill: color,
  box: z.object({ enabled: z.boolean(), color, opacity: z.number().min(0).max(1), roundness: z.number().min(0).max(0.5) }),
  outline: z.object({ weight: z.number().min(0).max(16), color }),
  shadow: z.object({ distance: z.number().min(0).max(40), softness: z.number().min(0).max(60), color }),
  glow: z.number().min(0).max(1),
  emphasis: z.object({
    enabled: z.boolean(),
    scale: z.number().min(1).max(2.5),
    color,
    pop: z.boolean(),
    bold: z.boolean(),
    italic: z.boolean(),
    underline: z.boolean(),
  }),
  motion: z.object({
    appear: z.enum(["one", "building", "whole"]),
    placement: z.enum(["stays", "moves"]),
    lines: z.enum(["one", "stack"]),
    activeColor: color,
    positionY: z.number().min(0.05).max(0.95),
  }),
});

export const captionStyleInput = z.object({
  name: z.string().trim().min(1).max(60),
  fontId: z.uuid().nullable(),
  settings: captionSettingsSchema,
});
