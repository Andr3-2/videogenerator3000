import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { encoderSetting, h264Args, nvencCq, remotionEncoding, withNvencQuality } from "./video-encoder";

describe("video encoder", () => {
  test("VIDEO_ENCODER: gpu, cpu, or auto for anything else", () => {
    assert.equal(encoderSetting("GPU"), "gpu");
    assert.equal(encoderSetting(" cpu "), "cpu");
    assert.equal(encoderSetting(undefined), "auto");
    assert.equal(encoderSetting("nvidia"), "auto");
  });

  test("ffmpeg arguments: libx264 with its CRF, or NVENC at the matching quality level", () => {
    assert.deepEqual(h264Args("cpu", 21), ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21"]);
    const gpu = h264Args("gpu", 21);
    assert.deepEqual(gpu.slice(0, 2), ["-c:v", "h264_nvenc"]);
    assert.equal(gpu[gpu.indexOf("-cq") + 1], String(nvencCq(21)));
    assert.ok(!gpu.includes("-crf"));
    assert.deepEqual(gpu.slice(-2), ["-pix_fmt", "yuv420p"]);
  });

  test("Remotion: its CRF on the CPU; NVENC required on the card, with constant quality instead of a bitrate", () => {
    assert.deepEqual(remotionEncoding("cpu", 20), { crf: 20, hardwareAcceleration: "disable" });
    const gpu = remotionEncoding("gpu", 20);
    assert.equal(gpu.hardwareAcceleration, "required");
    assert.equal(gpu.crf, undefined);
    const args = ["-i", "frames", "-c:v", "h264_nvenc", "-pix_fmt", "yuv420p", "-b:v", "2M", "-y", "out.mp4"];
    const out = gpu.ffmpegOverride!({ type: "stitcher", args });
    assert.deepEqual(out.slice(0, 4), ["-i", "frames", "-c:v", "h264_nvenc"]);
    assert.equal(out[out.indexOf("-cq") + 1], "27");
    assert.ok(!out.includes("2M"), "Remotion's bitrate is dropped");
    assert.deepEqual(out.slice(-2), ["-y", "out.mp4"]);
  });

  test("commands without NVENC (the audio step) are left alone", () => {
    const args = ["-i", "audio.wav", "-c:a", "aac", "out.aac"];
    assert.deepEqual(withNvencQuality(args, 20), args);
  });
});
