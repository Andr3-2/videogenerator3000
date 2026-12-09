import path from "node:path";
import { mkdir } from "node:fs/promises";

// Everything big lives on disk under DATA_DIR (a Docker named volume in production).
export const DATA_DIR = process.env.DATA_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), ".data");

export const dirs = {
  songs: path.join(DATA_DIR, "songs"),
  vocals: path.join(DATA_DIR, "vocals"),
  clips: path.join(DATA_DIR, "clips"),
  fonts: path.join(DATA_DIR, "fonts"),
  renders: path.join(DATA_DIR, "renders"),
  bands: path.join(DATA_DIR, "bands"), // logos
  peaks: path.join(DATA_DIR, "peaks"), // waveforms worked out from songs (cache: safe to delete)
};

export async function ensureDir(dir: string) {
  await mkdir(dir, { recursive: true });
  return dir;
}

/** Resolve a stored path and refuse anything outside DATA_DIR. */
export function safeDataPath(stored: string) {
  const full = path.resolve(DATA_DIR, stored);
  if (!full.startsWith(path.resolve(DATA_DIR) + path.sep)) throw new Error("Path outside the data folder");
  return full;
}
