// Copies the caption font presets from @fontsource into public/fonts (run after changing the list).
import { copyFileSync, mkdirSync, existsSync } from "node:fs";

export const PRESETS = [
  ["tiktok-sans", 800],
  ["inter", 700],
  ["archivo-narrow", 700],
  ["bebas-neue", 400],
  ["rubik-mono-one", 400],
  ["schibsted-grotesk", 700],
  ["instrument-serif", 400],
  ["dm-sans", 700],
];

mkdirSync("public/fonts/licences", { recursive: true });
for (const [pkg, weight] of PRESETS) {
  const dir = `node_modules/@fontsource/${pkg}`;
  copyFileSync(`${dir}/files/${pkg}-latin-${weight}-normal.woff2`, `public/fonts/${pkg}.woff2`);
  if (existsSync(`${dir}/LICENSE`)) copyFileSync(`${dir}/LICENSE`, `public/fonts/licences/${pkg}.txt`);
}
console.log(`Copied ${PRESETS.length} fonts to public/fonts.`);
