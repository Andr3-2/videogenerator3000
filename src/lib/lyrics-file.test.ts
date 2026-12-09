import assert from "node:assert/strict";
import { test } from "node:test";
import { LRC_LINE_MAX_MS, lineTimesProblem, lyricsExport, lyricsFromFile, shiftTimes, timedLines, timedLyricsFromFile, toLrc, toSrt, toVtt } from "./lyrics-file";

test("SRT: the text of every cue, without numbers, times or formatting", () => {
  const srt = [
    "﻿1",
    "00:00:12,400 --> 00:00:15,000",
    "<i>First line</i> of the song",
    "",
    "2",
    "00:00:15,200 --> 00:00:18,900",
    "{\\an8}Second line",
    "and its second row",
    "",
    "",
    "3",
    "00:00:19,000 --> 00:00:21,000",
    "Second line",
    "",
  ].join("\r\n");
  assert.deepEqual(lyricsFromFile(srt), ["First line of the song", "Second line", "and its second row", "Second line"]);
});

test("VTT: skips the header, notes and cue ids", () => {
  const vtt = "WEBVTT\n\nNOTE made by hand\n\nintro\n00:01.000 --> 00:04.000 align:start\nHello <00:01.500>there\n\n00:04.000 --> 00:06.000\nGoodbye\n";
  assert.deepEqual(lyricsFromFile(vtt), ["Hello there", "Goodbye"]);
});

test("LRC: removes the times and the tags about the song", () => {
  const lrc = "[ar:Someone]\n[ti:A song]\n[00:12.40]First line\n[00:15.20][01:15.20]Chorus line\n[00:18.00]\n";
  assert.deepEqual(lyricsFromFile(lrc), ["First line", "Chorus line"]);
});

test("plain text: the lines, without blank ones or straight repeats from karaoke files", () => {
  assert.deepEqual(lyricsFromFile("One\n\n  Two  \nTwo\nThree\nTwo"), ["One", "Two", "Three", "Two"]);
});

test("nothing usable: no lines", () => {
  assert.deepEqual(lyricsFromFile("1\n00:00:01,000 --> 00:00:02,000\n\n"), []);
  assert.deepEqual(lyricsFromFile(""), []);
});

// ---------- Export ----------
const words = [
  { lineIndex: 1, wordIndex: 1, text: "there", startMs: 4500, endMs: 5000 },
  { lineIndex: 0, wordIndex: 0, text: "Hello", startMs: 1000, endMs: 1400 },
  { lineIndex: 0, wordIndex: 1, text: "world", startMs: 1500, endMs: 2250 },
  { lineIndex: 1, wordIndex: 0, text: "Out", startMs: 3_661_005, endMs: 3_661_100 },
];
const song = { title: 'My "Song": live', words: words.slice(0, 3), lyricsText: "typed lyrics" };

test("timed lines: words in order, from the first word's start to the last one's end", () => {
  assert.deepEqual(timedLines(words.slice(0, 3)), [
    { text: "Hello world", startMs: 1000, endMs: 2250 },
    { text: "there", startMs: 4500, endMs: 5000 },
  ]);
});

test("SRT and VTT clocks, past an hour too", () => {
  const lines = [{ text: "Out", startMs: 3_661_005, endMs: 3_661_100 }];
  assert.equal(toSrt(lines), "1\r\n01:01:01,005 --> 01:01:01,100\r\nOut\r\n");
  assert.equal(toVtt(lines), "WEBVTT\n\n01:01:01.005 --> 01:01:01.100\nOut\n");
});

test("LRC: title tag and [mm:ss.xx] per line", () => {
  assert.equal(toLrc(timedLines(words.slice(0, 3)), "A [b]"), "[ti:A b]\n[00:01.00]Hello world\n[00:04.50]there\n");
});

test("exported files read back as the same lines", () => {
  for (const format of ["srt", "vtt", "lrc", "txt"] as const) {
    const file = lyricsExport(format, song)!;
    assert.deepEqual(lyricsFromFile(file.body), ["Hello world", "there"], format);
  }
});

test("file names and what needs timing", () => {
  assert.equal(lyricsExport("srt", song)!.name, "My Song live.srt");
  const untimed = { title: "x", words: [], lyricsText: "line one\nline two" };
  assert.equal(lyricsExport("srt", untimed), null);
  assert.equal(lyricsExport("txt", untimed)!.body, "line one\nline two\n");
  assert.equal(lyricsExport("txt", { title: "x", words: [], lyricsText: null }), null);
});

// ---------- The file's timing ----------
test("SRT times: one per cue, a two-row cue shared by length, karaoke repeats merged", () => {
  const srt = [
    "1", "00:00:12,500 --> 00:00:15,000", "<i>Hello world</i>", "",
    "2", "00:00:15,000 --> 00:00:16,000", "Hello world", "",
    "3", "01:00:20,000 --> 01:00:24,000", "One two", "Three four", "",
  ].join("\r\n");
  assert.deepEqual(timedLyricsFromFile(srt), {
    lines: ["Hello world", "One two", "Three four"],
    times: [
      { startMs: 12_500, endMs: 16_000 },
      { startMs: 3_620_000, endMs: 3_621_647 }, // "One two": 7 of the 17 characters
      { startMs: 3_621_647, endMs: 3_624_000 },
    ],
  });
});

test("WebVTT times, with cue settings after the end and short mm:ss times", () => {
  const vtt = "WEBVTT\n\nNOTE made by hand\n\nid-1\n00:01.000 --> 00:02.500 align:start\nFirst\n\n00:03.000 --> 00:04.000\nSecond\n";
  assert.deepEqual(timedLyricsFromFile(vtt)?.times, [
    { startMs: 1000, endMs: 2500 },
    { startMs: 3000, endMs: 4000 },
  ]);
});

test("LRC times: lines end where the next starts, an empty line ends one early, repeated tags give a line twice", () => {
  const lrc = "[ar:Someone]\n[00:01.00]First\n[00:03.50]\n[00:05.00][01:00.00]Chorus\n[00:07.25]After\n";
  assert.deepEqual(timedLyricsFromFile(lrc), {
    lines: ["First", "Chorus", "After", "Chorus"],
    times: [
      { startMs: 1000, endMs: 3500 },
      { startMs: 5000, endMs: 7250 },
      { startMs: 7250, endMs: 7250 + LRC_LINE_MAX_MS },
      { startMs: 60_000, endMs: 60_000 + LRC_LINE_MAX_MS },
    ],
  });
});

test("plain text has no times; shifting keeps times at or after the start", () => {
  assert.equal(timedLyricsFromFile("Just\nwords"), null);
  assert.deepEqual(shiftTimes([{ startMs: 1000, endMs: 3000 }], -2000), [{ startMs: 0, endMs: 1000 }]);
  assert.deepEqual(shiftTimes([{ startMs: 1000, endMs: 3000 }], 500), [{ startMs: 1500, endMs: 3500 }]);
});

test("exported SRT and LRC come back with their times", () => {
  const lines = [
    { text: "Hello world", startMs: 1000, endMs: 2250 },
    { text: "there", startMs: 4500, endMs: 5000 },
  ];
  assert.deepEqual(timedLyricsFromFile(toSrt(lines))?.times, lines.map(({ startMs, endMs }) => ({ startMs, endMs })));
  assert.deepEqual(timedLyricsFromFile(toLrc(lines))?.times.map((t) => t.startMs), [1000, 4500]);
});

test("line times sent to Analyse: one valid time per line", () => {
  assert.equal(lineTimesProblem(2, [{ startMs: 0, endMs: 10 }, { startMs: 20, endMs: 30 }]), null);
  assert.match(lineTimesProblem(3, [{ startMs: 0, endMs: 10 }]) ?? "", /don't match/);
  assert.match(lineTimesProblem(1, [{ startMs: 50, endMs: 10 }]) ?? "", /valid/);
  assert.match(lineTimesProblem(1, [{ startMs: -1, endMs: 10 }]) ?? "", /valid/);
  assert.match(lineTimesProblem(1, "nope") ?? "", /don't match/);
});
