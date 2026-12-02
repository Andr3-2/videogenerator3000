// Handing a post to Buffer against a stand-in for R2 (src/test/mock-s3.ts), with Buffer faked and the video's row
// (videos.hosted_key) kept in memory.
import assert from "node:assert/strict";
import { after, afterEach, before, describe, test } from "node:test";
import { BufferKeyError, BufferRateLimit, type NewVideoPost } from "@/lib/buffer";
import { handOver, SHARE_WINDOW_MS, uploadStillNeeded, type HandOverDeps, type HandOverInput, type SharedUpload } from "@/lib/hand-over";
import { checkVideoLink, type Hosting } from "@/lib/video-hosting";
import { mockHosting, startMockS3, tempVideo, type MockS3 } from "@/test/mock-s3";

/** The video's row, as far as its upload goes. */
function videoRow() {
  const row = { hostedKey: null as string | null };
  const upload = (): SharedUpload => ({
    key: row.hostedKey,
    save: async (k) => void (row.hostedKey = k),
    forget: async (k) => void (row.hostedKey === k && (row.hostedKey = null)),
  });
  return { row, upload };
}

describe("handOver", () => {
  let s3: MockS3;
  let h: Hosting;
  let file: string;
  before(async () => {
    s3 = await startMockS3();
    h = mockHosting(s3);
    file = await tempVideo(Buffer.alloc(4096, 7));
  });
  afterEach(() => {
    s3.files.clear();
    s3.counts.puts = 0;
  });
  after(() => s3.close());

  const input = (upload: SharedUpload, over: Partial<HandOverInput> = {}): HandOverInput => ({
    postId: "p1",
    platform: "tiktok",
    text: "new song",
    title: null,
    videoId: "v1",
    file,
    upload,
    channelId: "ch1",
    bufferKey: "k",
    hosting: h,
    ...over,
  });
  /** A Buffer that records what it was sent, and downloads the video the way Buffer does. */
  const buffer = (fail?: Error) => {
    const sent: { post: NewVideoPost; download: string | null }[] = [];
    const deps: HandOverDeps = {
      checkLink: checkVideoLink,
      send: async (post) => {
        sent.push({ post, download: await checkVideoLink(post.videoUrl) });
        if (fail) throw fail;
        return `buf-${sent.length}`;
      },
    };
    return { sent, deps };
  };

  test("uploads, checks the link, hands Buffer the link and keeps the upload on the video", async () => {
    const v = videoRow();
    const { sent, deps } = buffer();
    assert.deepEqual(await handOver(input(v.upload()), deps), { kind: "sent", bufferPostId: "buf-1" });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].download, null, "Buffer could download it");
    assert.ok(v.row.hostedKey && s3.files.has(v.row.hostedKey));
    assert.equal(s3.files.get(v.row.hostedKey!)!.body.length, 4096);
  });

  test("the video's three posts share one upload", async () => {
    const v = videoRow();
    const { sent, deps } = buffer();
    for (const platform of ["instagram", "youtube", "tiktok"] as const) {
      assert.equal((await handOver(input(v.upload(), { platform, title: "t" }), deps)).kind, "sent");
    }
    assert.equal(s3.counts.puts, 1);
    assert.equal(s3.files.size, 1);
    assert.equal(new Set(sent.map((s) => s.post.videoUrl)).size, 1);
  });

  test("an upload that's gone from the bucket is replaced, not handed to Buffer", async () => {
    const v = videoRow();
    const { sent, deps } = buffer();
    await handOver(input(v.upload()), deps);
    const first = v.row.hostedKey!;
    s3.files.delete(first);
    assert.equal((await handOver(input(v.upload()), deps)).kind, "sent");
    assert.notEqual(v.row.hostedKey, first);
    assert.equal(sent[1].download, null);
  });

  test("no video hosting: waits, without trying Buffer", async () => {
    const { sent, deps } = buffer();
    const out = await handOver(input(videoRow().upload(), { hosting: null }), deps);
    assert.equal(out.kind, "retry");
    assert.match(out.kind === "retry" ? out.error : "", /Waiting for video hosting/);
    assert.equal(sent.length, 0);
  });

  test("an upload that fails: waits, nothing left behind", async () => {
    const v = videoRow();
    const { sent, deps } = buffer();
    const out = await handOver(input(v.upload(), { hosting: { ...h, accessKeyId: "badkey" } }), deps);
    assert.equal(out.kind, "retry");
    assert.match(out.kind === "retry" ? out.error : "", /Couldn't upload.*403/);
    assert.equal(sent.length, 0);
    assert.equal(s3.files.size, 0);
    assert.equal(v.row.hostedKey, null);
  });

  test("a public link that doesn't answer: waits, deletes the upload and forgets it", async () => {
    const v = videoRow();
    const { sent, deps } = buffer();
    const out = await handOver(input(v.upload(), { hosting: { ...h, publicUrl: `${s3.endpoint}/elsewhere` } }), deps);
    assert.equal(out.kind, "retry");
    assert.match(out.kind === "retry" ? out.error : "", /Waiting for the public video link/);
    assert.equal(sent.length, 0);
    assert.equal(s3.files.size, 0);
    assert.equal(v.row.hostedKey, null);
  });

  test("Buffer unreachable: waits; the upload stays for the next try", async () => {
    const v = videoRow();
    const out = await handOver(input(v.upload()), buffer(new Error("fetch failed")).deps);
    assert.deepEqual(out, { kind: "retry", error: "Couldn't reach Buffer (fetch failed)." });
    assert.ok(v.row.hostedKey && s3.files.has(v.row.hostedKey));
    // The next try reuses it.
    assert.equal((await handOver(input(v.upload()), buffer().deps)).kind, "sent");
    assert.equal(s3.counts.puts, 1);
  });

  test("Buffer's rate limit: pauses the band (no back-off)", async () => {
    const out = await handOver(input(videoRow().upload()), buffer(new BufferRateLimit(120)).deps);
    assert.equal(out.kind, "paused");
    assert.equal(out.kind === "paused" ? out.retryAfterMs : 0, 120_000);
  });

  test("a wrong Buffer key, a missing video or channel: fails", async () => {
    assert.equal((await handOver(input(videoRow().upload()), buffer(new BufferKeyError("Bad key")).deps)).kind, "failed");
    s3.files.clear();
    assert.equal((await handOver(input(videoRow().upload(), { file: null }), buffer().deps)).kind, "failed");
    assert.match(JSON.stringify(await handOver(input(videoRow().upload(), { channelId: null }), buffer().deps)), /No TikTok channel/);
    assert.equal(s3.files.size, 0, "nothing uploaded for a post that can't go out");
  });
});

describe("uploadStillNeeded", () => {
  const now = new Date("2026-12-10T19:00:00Z");
  const at = (ms: number) => new Date(now.getTime() + ms);

  test("while a post is waiting on Buffer", () => {
    assert.equal(
      uploadStillNeeded(
        [
          { status: "sent", scheduledAt: at(0) },
          { status: "sending", scheduledAt: at(0) },
        ],
        now,
      ),
      true,
    );
  });

  test("while a post is due within the share window, or overdue and to be tried again", () => {
    assert.equal(uploadStillNeeded([{ status: "scheduled", scheduledAt: at(SHARE_WINDOW_MS) }], now), true);
    assert.equal(uploadStillNeeded([{ status: "scheduled", scheduledAt: at(-3600_000) }], now), true);
  });

  test("not once every post is sent or failed, or the next one is later", () => {
    const posts = [
      { status: "sent", scheduledAt: at(0) },
      { status: "failed", scheduledAt: at(0) },
      { status: "scheduled", scheduledAt: at(SHARE_WINDOW_MS + 1) },
    ];
    assert.equal(uploadStillNeeded(posts, now), false);
    assert.equal(uploadStillNeeded([], now), false);
  });
});
