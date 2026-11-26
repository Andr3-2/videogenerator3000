"use client";

import { AlertTriangle, ArrowLeft, Bold, Check, Copy, Italic, Trash2, Underline, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditableTitle } from "@/components/editable-title";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { withDefaults, type CaptionSettings, type TextDecor } from "@/lib/caption-settings";
import { FALLBACK_FONT, type FontInfo } from "@/lib/fonts";
import { PLATFORMS } from "@/lib/platforms";
import { cn } from "@/lib/utils";
import { CaptionPreview, samplePreview, songPreview, useLoadedFont, type PreviewSource } from "./caption-preview";
import { ColorField, Field, Segmented, Slider, Toggle } from "./controls";
import { findOverlaps } from "./measure";
import { toast } from "@/components/ui/toast";

type Style = { id: string; name: string; fontId: string | null; settings: CaptionSettings };
type SongOption = { id: string; title: string; analysisStatus: string };
type Panel = "font" | "emphasis" | "motion";

export function StyleDesigner({ id }: { id: string }) {
  const router = useRouter();
  const [style, setStyle] = useState<Style | null>(null);
  const [saved, setSaved] = useState<string>("");
  const [fonts, setFonts] = useState<FontInfo[]>([]);
  const [songs, setSongs] = useState<SongOption[]>([]);
  const [songId, setSongId] = useState<string>("");
  const [source, setSource] = useState<PreviewSource>(() => samplePreview());
  const [panel, setPanel] = useState<Panel>("font");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadFonts = useCallback(async () => {
    const res = await fetch("/api/fonts");
    if (res.ok) setFonts(await res.json());
  }, []);

  useEffect(() => {
    const t = setTimeout(async () => {
      const [s, f, so] = await Promise.all([fetch(`/api/caption-styles/${id}`), fetch("/api/fonts"), fetch("/api/songs")]);
      if (!s.ok) {
        setMessage("This caption style doesn't exist any more.");
        return;
      }
      const row: Style = await s.json();
      row.settings = withDefaults(row.settings);
      setStyle(row);
      setSaved(JSON.stringify(row));
      if (f.ok) setFonts(await f.json());
      if (so.ok) setSongs(((await so.json()) as SongOption[]).filter((x) => x.analysisStatus === "ready"));
    }, 0);
    return () => clearTimeout(t);
  }, [id]);

  // Switch the preview between sample lyrics and an analysed song.
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      if (!songId) {
        setSource(samplePreview());
        return;
      }
      const res = await fetch(`/api/songs/${songId}`);
      if (!res.ok || cancelled) return;
      const data = await res.json();
      const preview = songPreview(songId, data.words);
      if (!cancelled) setSource(preview ?? samplePreview());
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [songId]);

  const font = useMemo(() => fonts.find((f) => f.id === style?.fontId) ?? FALLBACK_FONT, [fonts, style?.fontId]);
  const fontReady = useLoadedFont(font);
  const warnings = useMemo(() => (style && fontReady ? findOverlaps(source.words, style.settings, font) : []), [style, font, source, fontReady]);

  if (!style) {
    return <p className="text-sm text-muted-foreground">{message ?? "Loading caption style…"}</p>;
  }

  const dirty = JSON.stringify(style) !== saved;
  const s = style.settings;
  const set = (patch: Partial<CaptionSettings>) => setStyle({ ...style, settings: { ...s, ...patch } });

  async function save() {
    if (!style) return;
    setBusy(true);
    setMessage(null);
    const res = await fetch(`/api/caption-styles/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: style.name, fontId: style.fontId, settings: style.settings }),
    });
    setBusy(false);
    if (!res.ok) return setMessage((await res.json().catch(() => null))?.error ?? "Could not save.");
    setSaved(JSON.stringify(style));
    toast({ title: `"${style.name}" saved` });
  }

  // Renaming saves straight away (like everywhere in the app) and leaves unsaved settings unsaved.
  async function rename(name: string) {
    if (!style) return;
    setStyle({ ...style, name });
    setSaved((prev) => (prev ? JSON.stringify({ ...JSON.parse(prev), name }) : prev));
    const res = await fetch(`/api/caption-styles/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) setMessage((await res.json().catch(() => null))?.error ?? "Could not rename the style.");
  }

  async function duplicate() {
    if (!style) return;
    const res = await fetch("/api/caption-styles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: `${style.name} copy`.slice(0, 60), fontId: style.fontId, settings: style.settings }),
    });
    if (res.ok) router.push(`/captions/${(await res.json()).id}`);
  }

  async function remove() {
    if (!style || !confirm(`Delete the caption style "${style.name}"?`)) return;
    await fetch(`/api/caption-styles/${id}`, { method: "DELETE" });
    router.push("/captions");
  }

  async function uploadFont(file: File) {
    setMessage(null);
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/fonts", { method: "POST", body: form });
    const data = await res.json().catch(() => null);
    if (!res.ok) return setMessage(data?.error ?? "Could not upload the font.");
    await loadFonts();
    if (style) setStyle({ ...style, fontId: data.id });
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <Link href="/captions" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Caption styles
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <EditableTitle value={style.name} onSave={rename} label="Rename style" maxLength={60} />
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={remove}>
            <Trash2 aria-hidden /> Delete
          </Button>
          <Button variant="outline" onClick={duplicate}>
            <Copy aria-hidden /> Duplicate
          </Button>
          <Button onClick={save} disabled={!dirty || busy}>
            {dirty ? (
              busy ? (
                "Saving…"
              ) : (
                "Save style"
              )
            ) : (
              <>
                <Check aria-hidden /> Saved
              </>
            )}
          </Button>
        </div>
      </div>
      {message && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{message}</p>}

      {/* Side by side, the settings card is exactly as tall as the preview column and scrolls inside, so the page
          itself doesn't scroll. `contain: size` stops the card's content from making the row taller. */}
      <div className="flex flex-wrap items-start gap-6 min-[1100px]:items-stretch">
        {/* Preview */}
        <div className="flex min-w-[300px] flex-[1_1_380px] flex-col gap-3">
          <div className="flex items-center gap-2 text-sm">
            <label htmlFor="preview-song" className="text-muted-foreground">
              Lyrics
            </label>
            <select
              id="preview-song"
              value={songId}
              onChange={(e) => setSongId(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-md border bg-card px-2 text-sm"
            >
              <option value="">Sample lyrics</option>
              {songs.map((so) => (
                <option key={so.id} value={so.id}>
                  {so.title}
                </option>
              ))}
            </select>
          </div>
          <CaptionPreview style={s} font={font} source={source} fitHeight />
          {songs.length === 0 && <p className="text-xs text-muted-foreground">Analyse a song to preview the style with its real lyrics and audio.</p>}
          <OverlapList warnings={warnings} />
        </div>

        {/* Settings */}
        <Card className="min-w-[300px] flex-[1_1_360px] min-[1100px]:overflow-y-auto min-[1100px]:[contain:size]">
          <CardContent className="flex flex-col gap-5 pt-5">
            <div role="tablist" aria-label="Style settings" className="flex gap-1 border-b">
              {(["font", "emphasis", "motion"] as Panel[]).map((p) => (
                <button
                  key={p}
                  role="tab"
                  type="button"
                  aria-selected={panel === p}
                  onClick={() => setPanel(p)}
                  className={cn(
                    "-mb-px min-h-10 border-b-2 px-3 text-sm font-medium capitalize",
                    panel === p ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {p}
                </button>
              ))}
            </div>

            {panel === "font" && (
              <div role="tabpanel" className="flex flex-col gap-5">
                <Field label="Face">
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {fonts.map((f) => (
                      <FontButton key={f.id} font={f} selected={(style.fontId ?? "") === f.id} onClick={() => setStyle({ ...style, fontId: f.id })} />
                    ))}
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-md border border-dashed text-xs text-muted-foreground hover:bg-secondary"
                    >
                      <Upload className="size-4" aria-hidden /> Upload font
                    </button>
                    <input
                      ref={fileRef}
                      type="file"
                      accept=".ttf,.otf,.woff,.woff2"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) uploadFont(file);
                        e.target.value = "";
                      }}
                    />
                  </div>
                </Field>
                <Slider label="Size" value={s.size} min={24} max={240} step={2} onChange={(size) => set({ size })} format={(v) => `${v}px`} />
                <Slider
                  label="Width"
                  value={s.width}
                  min={0.6}
                  max={1.6}
                  step={0.02}
                  onChange={(width) => set({ width })}
                  format={(v) => `${Math.round(v * 100)}%`}
                />
                <Slider
                  label="Letter spacing"
                  value={s.letterSpacingEm}
                  min={-0.1}
                  max={0.5}
                  step={0.01}
                  onChange={(letterSpacingEm) => set({ letterSpacingEm })}
                  format={(v) => `${v.toFixed(2)} em`}
                />
                <Slider
                  label="Line spacing"
                  value={s.lineHeight}
                  min={0.7}
                  max={2}
                  step={0.05}
                  onChange={(lineHeight) => set({ lineHeight })}
                  format={(v) => `${v.toFixed(2)}×`}
                />
                <Segmented
                  label="Letter case"
                  value={s.textCase}
                  onChange={(textCase) => set({ textCase })}
                  options={[
                    { value: "asWritten", label: "As written" },
                    { value: "upper", label: "ALL CAPS" },
                    { value: "lower", label: "all lower" },
                    { value: "title", label: "Title Case" },
                  ]}
                />
                <DecorButtons label="Text style" value={s} onChange={(d) => set(d)} />
                <div className="flex flex-col gap-3 rounded-md border p-3">
                  <Toggle label="Box behind words" checked={s.box.enabled} onChange={(enabled) => set({ box: { ...s.box, enabled } })} />
                  {s.box.enabled && (
                    <>
                      <ColorField label="Box colour" value={s.box.color} onChange={(color) => set({ box: { ...s.box, color } })} />
                      <Slider
                        label="Box opacity"
                        value={s.box.opacity}
                        min={0.1}
                        max={1}
                        step={0.05}
                        onChange={(opacity) => set({ box: { ...s.box, opacity } })}
                        format={(v) => `${Math.round(v * 100)}%`}
                      />
                      <Slider
                        label="Box corners"
                        value={s.box.roundness}
                        min={0}
                        max={0.5}
                        step={0.05}
                        onChange={(roundness) => set({ box: { ...s.box, roundness } })}
                        format={(v) => (v === 0 ? "Square" : v >= 0.5 ? "Pill" : `${Math.round(v * 200)}%`)}
                      />
                    </>
                  )}
                </div>
                <ColorField label="Fill colour" value={s.fill} onChange={(fill) => set({ fill })} />
                <div className="flex flex-col gap-3 rounded-md border p-3">
                  <Slider
                    label="Outline"
                    value={s.outline.weight}
                    min={0}
                    max={16}
                    step={1}
                    onChange={(weight) => set({ outline: { ...s.outline, weight } })}
                    format={(v) => (v === 0 ? "Off" : `${v}px`)}
                  />
                  {s.outline.weight > 0 && (
                    <ColorField label="Outline colour" value={s.outline.color} onChange={(color) => set({ outline: { ...s.outline, color } })} />
                  )}
                </div>
                <div className="flex flex-col gap-3 rounded-md border p-3">
                  <Slider
                    label="Shadow distance"
                    value={s.shadow.distance}
                    min={0}
                    max={40}
                    step={1}
                    onChange={(distance) => set({ shadow: { ...s.shadow, distance } })}
                    format={(v) => `${v}px`}
                  />
                  <Slider
                    label="Shadow softness"
                    value={s.shadow.softness}
                    min={0}
                    max={60}
                    step={1}
                    onChange={(softness) => set({ shadow: { ...s.shadow, softness } })}
                    format={(v) => `${v}px`}
                  />
                  <ColorField label="Shadow colour" value={s.shadow.color} onChange={(color) => set({ shadow: { ...s.shadow, color } })} />
                </div>
                <Slider
                  label="Glow"
                  value={s.glow}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(glow) => set({ glow })}
                  format={(v) => (v === 0 ? "Off" : `${Math.round(v * 100)}%`)}
                />
              </div>
            )}

            {panel === "emphasis" && (
              <div role="tabpanel" className="flex flex-col gap-5">
                <p className="text-sm text-muted-foreground">
                  Emphasis words are the ones you clicked (or wrote as <code>*word*</code>) in each song&apos;s lyrics. These settings decide how they look.
                </p>
                <Toggle label="Use emphasis" checked={s.emphasis.enabled} onChange={(enabled) => set({ emphasis: { ...s.emphasis, enabled } })} />
                {!s.emphasis.enabled ? (
                  <p className="rounded-md bg-secondary px-3 py-2 text-sm">Off: emphasis words look exactly like the other words in this style.</p>
                ) : (
                  <>
                    <Slider
                      label="Size"
                      value={s.emphasis.scale}
                      min={1}
                      max={2.5}
                      step={0.05}
                      onChange={(scale) => set({ emphasis: { ...s.emphasis, scale } })}
                      format={(v) => `${v.toFixed(2)}×`}
                    />
                    <ColorField label="Colour" value={s.emphasis.color} onChange={(color) => set({ emphasis: { ...s.emphasis, color } })} />
                    <Toggle label="Pop in when sung" checked={s.emphasis.pop} onChange={(pop) => set({ emphasis: { ...s.emphasis, pop } })} />
                    <DecorButtons
                      label="Text style (on top of the other words')"
                      value={s.emphasis}
                      onChange={(d) => set({ emphasis: { ...s.emphasis, ...d } })}
                    />
                  </>
                )}
              </div>
            )}

            {panel === "motion" && (
              <div role="tabpanel" className="flex flex-col gap-5">
                <Segmented
                  label="Appear"
                  value={s.motion.appear}
                  onChange={(appear) => set({ motion: { ...s.motion, appear } })}
                  options={[
                    { value: "one", label: "One word" },
                    { value: "building", label: "Building up" },
                    { value: "whole", label: "Whole line" },
                  ]}
                />
                <p className="-mt-3 text-xs text-muted-foreground">
                  {s.motion.appear === "one" && "Only the word being sung is on screen."}
                  {s.motion.appear === "building" && "A line's words appear one by one as they're sung, and stay until the line ends."}
                  {s.motion.appear === "whole" && "The full line appears with its first word, and the word being sung is highlighted."}
                </p>
                {s.motion.appear === "whole" && (
                  <ColorField label="Highlight colour" value={s.motion.activeColor} onChange={(activeColor) => set({ motion: { ...s.motion, activeColor } })} />
                )}
                <Segmented
                  label="Placement"
                  value={s.motion.placement}
                  onChange={(placement) => set({ motion: { ...s.motion, placement } })}
                  options={[
                    { value: "stays", label: "Stays put" },
                    { value: "moves", label: "Each line moves" },
                  ]}
                />
                {s.motion.placement === "stays" && (
                  <Slider
                    label="Height on screen"
                    value={s.motion.positionY}
                    min={0.05}
                    max={0.95}
                    step={0.01}
                    onChange={(positionY) => set({ motion: { ...s.motion, positionY } })}
                    format={(v) => `${Math.round(v * 100)}% down`}
                  />
                )}
                <Segmented
                  label="Lines"
                  value={s.motion.lines}
                  onChange={(lines) => set({ motion: { ...s.motion, lines } })}
                  options={[
                    { value: "one", label: "One line" },
                    { value: "stack", label: "Stack" },
                  ]}
                />
                <p className="-mt-3 text-xs text-muted-foreground">
                  {s.motion.lines === "stack" ? "The previous line stays above the current one, faded." : "Each new line clears the one before."}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function FontButton({ font, selected, onClick }: { font: FontInfo; selected: boolean; onClick: () => void }) {
  useLoadedFont(font);
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-md border px-2 text-center hover:bg-secondary",
        selected && "border-primary ring-1 ring-primary",
      )}
    >
      <span className="text-xl leading-none" style={{ fontFamily: `"${font.family}", sans-serif`, fontWeight: font.weight }}>
        Aa
      </span>
      <span className="text-xs text-muted-foreground">{font.name}</span>
    </button>
  );
}

function OverlapList({ warnings }: { warnings: ReturnType<typeof findOverlaps> }) {
  if (!warnings.length) {
    return (
      <p className="flex items-center gap-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
        <Check className="size-4" aria-hidden /> No caption sits behind TikTok, Instagram or YouTube buttons.
      </p>
    );
  }
  const byPlatform = Object.entries(PLATFORMS).map(([pid, p]) => ({ name: p.name, items: warnings.filter((w) => w.platform === pid) }));
  return (
    <div className="flex flex-col gap-1.5 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <p className="flex items-center gap-2 font-medium">
        <AlertTriangle className="size-4" aria-hidden /> Some captions sit behind app buttons
      </p>
      {byPlatform
        .filter((g) => g.items.length)
        .map((g) => (
          <p key={g.name}>
            <span className="font-medium">{g.name}:</span>{" "}
            {g.items.length === 1
              ? `"${g.items[0].text}" is under the ${g.items[0].zone}.`
              : `${g.items.length} lines, first "${g.items[0].text}" (${g.items[0].zone}).`}
          </p>
        ))}
      <p className="text-xs">Turn on Safe zones to see the areas, then move the caption or make it smaller.</p>
    </div>
  );
}

/** Bold / Italic / Underline as three toggle buttons. */
function DecorButtons({ label, value, onChange }: { label: string; value: TextDecor; onChange: (d: Partial<TextDecor>) => void }) {
  const items = [
    { key: "bold", label: "Bold", icon: Bold },
    { key: "italic", label: "Italic", icon: Italic },
    { key: "underline", label: "Underline", icon: Underline },
  ] as const;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div role="group" aria-label={label} className="inline-flex gap-0.5 self-start rounded-md border bg-card p-0.5">
        {items.map(({ key, label: name, icon: Icon }) => (
          <button
            key={key}
            type="button"
            aria-pressed={value[key]}
            aria-label={name}
            title={name}
            onClick={() => onChange({ [key]: !value[key] })}
            className={cn(
              "flex min-h-9 items-center gap-1.5 rounded px-3 text-sm",
              value[key] ? "bg-primary font-semibold text-primary-foreground" : "text-muted-foreground hover:bg-secondary",
            )}
          >
            <Icon className="size-4" aria-hidden /> {name}
          </button>
        ))}
      </div>
    </div>
  );
}
