import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  footageSpan,
  addPieceAt,
  backgroundShots,
  checkPieces,
  defaultPieces,
  footageAt,
  LyricVideoInput,
  lyricRange,
  movePiece,
  PIECE_MIN_MS,
  piecesForVideo,
  pieceIndexAt,
  removePiece,
  slipPiece,
  snapTo,
  splitPiece,
  trimEnd,
  trimStart,
  type LyricPiece,
} from "@/lib/lyric-video";

const min = 60_000;
const S = 200_000; // the song
const F = 250_000; // the footage
const piece = (atMs: number, lengthMs: number, footageMs: number): LyricPiece => ({ atMs, footageMs, lengthMs });
// Three pieces: 0-38 s plays footage 12-50, 38-81 plays 65-108, 100-200 plays 120-220 (a gap 81-100).
const three = () => [piece(0, 38_000, 12_000), piece(38_000, 43_000, 65_000), piece(100_000, 100_000, 120_000)];

describe("lyricRange", () => {
  test("the stretch's length, or why it can't be", () => {
    assert.deepEqual(lyricRange(S, 0, S), { ok: true, durationMs: S });
    assert.deepEqual(lyricRange(S, 10_000, 40_000), { ok: true, durationMs: 30_000 });
    assert.equal(lyricRange(S, S, S).ok, false);
    assert.equal(lyricRange(S, 0, S + 1000).ok, false);
    assert.equal(lyricRange(S, 0, 2000).ok, false);
    assert.equal(lyricRange(60 * min, 0, 60 * min).ok, false);
  });
});

describe("checkPieces", () => {
  test("accepts pieces in any order that don't overlap and stay in the song and footage", () => {
    assert.equal(checkPieces([...three()].reverse(), S, F), null);
  });
  test("refuses overlaps, too short, past the song, past the footage", () => {
    assert.match(checkPieces([piece(0, 10_000, 0), piece(9_000, 5_000, 0)], S, F) ?? "", /overlap/);
    assert.match(checkPieces([piece(0, PIECE_MIN_MS - 1, 0)], S, F) ?? "", /shorter/);
    assert.match(checkPieces([piece(S - 1000, 5000, 0)], S, F) ?? "", /end of the song/);
    assert.match(checkPieces([piece(0, 10_000, F - 5000)], S, F) ?? "", /end of the footage/);
  });
});

describe("piecesForVideo and backgroundShots", () => {
  test("cuts the pieces to the stretch and counts from its start", () => {
    // The video covers 30-110 s of the song.
    assert.deepEqual(piecesForVideo(three(), 30_000, 110_000), [piece(0, 8_000, 42_000), piece(8_000, 43_000, 65_000), piece(70_000, 10_000, 120_000)]);
  });
  test("drops slivers left at the edges", () => {
    assert.deepEqual(piecesForVideo([piece(0, 10_000, 0)], 9_950, 20_000), []);
  });
  test("the background is the pieces back to back", () => {
    assert.deepEqual(backgroundShots([piece(0, 8_000, 42_000), piece(8_000, 43_000, 65_000), piece(70_000, 10_000, 120_000)]), [
      { fromMs: 0, toMs: 8_000, offsetMs: 0 },
      { fromMs: 8_000, toMs: 51_000, offsetMs: 8_000 },
      { fromMs: 70_000, toMs: 80_000, offsetMs: 51_000 },
    ]);
  });
});

describe("editing pieces", () => {
  test("starts with the footage under the song from both starts", () => {
    assert.deepEqual(defaultPieces(S, F), [piece(0, S, 0)]);
    assert.deepEqual(defaultPieces(S, 90_000), [piece(0, 90_000, 0)]);
    assert.deepEqual(defaultPieces(S, 100), []);
  });

  test("footageAt and pieceIndexAt follow the pieces, with nothing in a gap", () => {
    assert.equal(footageAt(three(), 40_000), 67_000);
    assert.equal(footageAt(three(), 90_000), null);
    assert.equal(pieceIndexAt(three(), 99_999), -1);
    assert.equal(pieceIndexAt(three(), 100_000), 2);
  });

  test("moving stays between the neighbours", () => {
    assert.equal(movePiece(three(), 2, 85_000, S)[2].atMs, 85_000);
    assert.equal(movePiece(three(), 2, 10_000, S)[2].atMs, 81_000);
    // It can't go past the song's end either: it's 100 s long in a song of 200 s.
    assert.equal(movePiece(three(), 2, 150_000, S)[2].atMs, 100_000);
  });

  test("trimming the start keeps the rest in time; it stops at the neighbour and the footage's start", () => {
    const t = trimStart(three(), 2, 90_000, S)[2];
    assert.deepEqual(t, piece(90_000, 110_000, 110_000));
    assert.equal(footageAt([t], 150_000), footageAt(three(), 150_000));
    assert.equal(trimStart(three(), 2, 0, S)[2].atMs, 81_000);
    // The first piece plays footage from 12 s, so it can grow back 12 s at most... but not before the song's start.
    assert.equal(trimStart([piece(20_000, 10_000, 5_000)], 0, 0, S)[0].atMs, 15_000);
    assert.equal(trimStart(three(), 0, 37_900, S)[0].lengthMs, PIECE_MIN_MS);
  });

  test("trimming the end stops at the next piece, the song's end and the footage's end", () => {
    assert.equal(trimEnd(three(), 1, 95_000, S, F)[1].lengthMs, 57_000);
    assert.equal(trimEnd(three(), 1, 120_000, S, F)[1].lengthMs, 62_000);
    assert.equal(trimEnd([piece(0, 10_000, F - 20_000)], 0, 100_000, S, F)[0].lengthMs, 20_000);
    assert.equal(trimEnd(three(), 0, 0, S, F)[0].lengthMs, PIECE_MIN_MS);
  });

  test("slipping changes the footage only, inside the footage", () => {
    assert.deepEqual(slipPiece(three(), 1, 70_000, F)[1], piece(38_000, 43_000, 70_000));
    assert.equal(slipPiece(three(), 1, -5, F)[1].footageMs, 0);
    assert.equal(slipPiece(three(), 1, F, F)[1].footageMs, F - 43_000);
  });

  test("splitting keeps both halves in time; too close to an edge does nothing", () => {
    const s = splitPiece(three(), 1, 50_000);
    assert.deepEqual(s.slice(1, 3), [piece(38_000, 12_000, 65_000), piece(50_000, 31_000, 77_000)]);
    assert.equal(splitPiece(three(), 1, 38_200).length, 3);
    assert.equal(removePiece(three(), 1).length, 2);
  });

  test("adding fills the gap in time with the piece before it", () => {
    const added = addPieceAt(three(), 82_000, S, F);
    assert.ok(added);
    // Starts at the gap's start (81 s), carrying on the footage of piece 2 (65 s at 38 s: 108 s at 81 s), up to 100 s.
    assert.deepEqual(added.pieces[added.index], piece(81_000, 19_000, 108_000));
    assert.equal(checkPieces(added.pieces, S, F), null);
    assert.equal(addPieceAt(three(), 40_000, S, F), null); // not in a gap
    assert.equal(addPieceAt([], 5_000, S, F)?.pieces[0].atMs, 5_000);
    assert.equal(addPieceAt([], 1_000, S, F)?.pieces[0].atMs, 0);
  });

  test("snaps within reach only", () => {
    assert.equal(snapTo(10_120, [10_000, 12_000], 200), 10_000);
    assert.equal(snapTo(10_500, [10_000, 12_000], 200), 10_500);
  });
});

test("the request needs the footage, the song, its stretch, the pieces and a style", () => {
  const ok = {
    sourceId: "6f9619ff-8b86-4d01-b42d-00cf4fc964ff",
    songId: "6f9619ff-8b86-4d01-b42d-00cf4fc964fe",
    captionStyleId: "6f9619ff-8b86-4d01-b42d-00cf4fc964fd",
    songStartMs: 0,
    songEndMs: 120_000,
    pieces: [piece(0, 60_000, 5_000)],
  };
  assert.equal(LyricVideoInput.safeParse(ok).success, true);
  assert.equal(LyricVideoInput.safeParse({ ...ok, pieces: [] }).success, false);
  assert.equal(LyricVideoInput.safeParse({ ...ok, songStartMs: -1 }).success, false);
  assert.equal(LyricVideoInput.safeParse({ ...ok, captionStyleId: undefined }).success, false);
});

describe("the video's stretch", () => {
  test("from the first piece of footage to the end of the last, whatever their order", () => {
    assert.deepEqual(
      footageSpan([
        { atMs: 40_000, footageMs: 0, lengthMs: 5_000 },
        { atMs: 12_000, footageMs: 9_000, lengthMs: 3_000 },
      ]),
      { startMs: 12_000, endMs: 45_000 },
    );
  });
  test("no footage: no stretch", () => {
    assert.equal(footageSpan([]), null);
  });
});
