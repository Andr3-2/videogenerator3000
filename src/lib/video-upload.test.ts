import assert from "node:assert/strict";
import { test } from "node:test";
import { uploadProblem } from "./video-upload";

test("uploadProblem: any video file, however big", () => {
  assert.equal(uploadProblem("gig.MOV", 4.9 * 1024 ** 3), null);
  assert.equal(uploadProblem("gig.mp4", 50 * 1024 ** 3), null);
  assert.match(uploadProblem("gig.mp4", 0)!, /empty/);
  assert.match(uploadProblem("notes.txt", 10)!, /isn't a video file/);
  assert.match(uploadProblem("mp4", 10)!, /isn't a video file/);
});
