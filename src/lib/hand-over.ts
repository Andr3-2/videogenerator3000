// Handing one due post to Buffer, without the database: the worker (worker/posting.ts) claims the post, gathers what
// this needs, and records the outcome. Kept apart so it can be tested against a stand-in for video hosting.
import { BufferKeyError, BufferMutationError, BufferRateLimit, sendVideoPost, type NewVideoPost } from "@/lib/buffer";
import type { PlatformId } from "@/lib/platforms";
import { PLATFORM_NAME } from "@/lib/posting";
import { errorMessage } from "@/lib/utils";
import { checkVideoLink, deleteObjectQuietly, publicLink, uploadVideo, type Hosting } from "@/lib/video-hosting";

/**
 * A video's one upload to video hosting, shared by its posts (kept on the video by the worker: videos.hosted_key).
 * The worker gives handOver the video's current upload and these ways to change it, and deletes the upload once no
 * post needs it (uploadStillNeeded).
 */
export type SharedUpload = {
  /** The video's upload, if it has one. */
  key: string | null;
  /** A new upload was made for the video. */
  save: (key: string) => Promise<void>;
  /** The upload's link doesn't answer, so it was deleted: forget it, so the next try uploads again. */
  forget: (key: string) => Promise<void>;
};

/** Posts going out within this long of each other share one upload; a later one uploads again. */
export const SHARE_WINDOW_MS = 15 * 60_000;

/**
 * Whether a video's upload must stay: one of its posts is waiting on Buffer (sending, until Buffer says sent or
 * failed), or is due within SHARE_WINDOW_MS (or overdue and still to be tried), so it will use the same upload.
 */
export function uploadStillNeeded(posts: { status: string; scheduledAt: Date }[], now: Date) {
  return posts.some((p) => p.status === "sending" || (p.status === "scheduled" && p.scheduledAt.getTime() <= now.getTime() + SHARE_WINDOW_MS));
}

export type HandOverInput = {
  postId: string;
  platform: PlatformId;
  text: string | null;
  title: string | null;
  videoId: string | null;
  /** The rendered MP4 on disk, or null when the video was deleted or isn't rendered. */
  file: string | null;
  /** The video's upload, shared with its other posts. */
  upload: SharedUpload;
  /** The band's channel for this platform in Settings → Buffer. */
  channelId: string | null;
  bufferKey: string | null;
  hosting: Hosting | null;
};

export type HandOverOutcome =
  /** Buffer has it; the video's upload stays until Buffer reports it sent or failed. */
  | { kind: "sent"; bufferPostId: string }
  /** Not this time: try again later (backing off, see post-retry.ts). */
  | { kind: "retry"; error: string }
  /** Buffer's request limit: the band waits `retryAfterMs`, then the post goes out (no back-off). */
  | { kind: "paused"; error: string; retryAfterMs: number }
  /** It can't go out as it is; the person has to change something. */
  | { kind: "failed"; error: string };

export type HandOverDeps = { send: typeof sendVideoPost; checkLink: typeof checkVideoLink };
const realDeps: HandOverDeps = { send: sendVideoPost, checkLink: checkVideoLink };

/** Buffer's error, plus what to do when it's about downloading the video (the public link). */
export const explainBufferError = (message: string) =>
  /could not be read|video.*url|url.*video/i.test(message)
    ? `${message} Buffer couldn't download the video from its link. Check Settings → Video hosting, then Try again.`
    : message;

/**
 * Make sure the video is on video hosting (reusing its upload, or uploading it), check its public link answers, and
 * create the post in Buffer.
 */
export async function handOver(p: HandOverInput, deps: HandOverDeps = realDeps): Promise<HandOverOutcome> {
  if (!p.videoId || !p.file) return { kind: "failed", error: "The video was deleted or isn't rendered, so there's nothing to post." };
  if (!p.channelId) return { kind: "failed", error: `No ${PLATFORM_NAME[p.platform]} channel is chosen for this band in Settings → Buffer.` };
  if (!p.hosting)
    return {
      kind: "retry",
      error: "Waiting for video hosting: fill in the MEDIA_S3_ variables in .env (see Settings → Video hosting), then restart web and worker.",
    };
  const hosting = p.hosting;

  // The video's upload from another post, if its link still answers (it could have been removed from the bucket).
  let key = p.upload.key;
  if (key && (await deps.checkLink(publicLink(hosting, key)))) {
    await deleteObjectQuietly(hosting, key, p.postId);
    await p.upload.forget(key);
    key = null;
  }
  if (!key) {
    try {
      key = (await uploadVideo(hosting, p.videoId, p.file)).key;
    } catch (err) {
      console.warn(`[posting] ${p.postId}: upload: ${errorMessage(err)}`);
      return { kind: "retry", error: `Couldn't upload the video to video hosting (${errorMessage(err)}). Check Settings → Video hosting.` };
    }
    await p.upload.save(key);
    // Buffer reads the video from this link when the post is created, and fails the post if it can't.
    // So check it first: if it doesn't answer, the post waits instead (until it's missed).
    const unreachable = await deps.checkLink(publicLink(hosting, key));
    if (unreachable) {
      await deleteObjectQuietly(hosting, key, p.postId);
      await p.upload.forget(key);
      console.warn(`[posting] ${p.postId}: ${unreachable} (${hosting.publicUrl.split("/").slice(0, 3).join("/")})`);
      return { kind: "retry", error: `Waiting for the public video link: ${unreachable}. Check MEDIA_S3_PUBLIC_URL in Settings → Video hosting.` };
    }
  }

  const post: NewVideoPost = { channelId: p.channelId, platform: p.platform, text: p.text ?? "", title: p.title, videoUrl: publicLink(hosting, key) };
  try {
    const bufferPostId = await deps.send(post, p.bufferKey);
    return { kind: "sent", bufferPostId };
  } catch (err) {
    // The upload stays for now: the worker deletes it unless a post of the video still needs it (this one's next try too).
    if (err instanceof BufferRateLimit) return { kind: "paused", error: err.message, retryAfterMs: err.retryAfterS * 1000 };
    console.error(`[posting] ${p.postId}: ${errorMessage(err)}`);
    if (err instanceof BufferKeyError || err instanceof BufferMutationError) return { kind: "failed", error: explainBufferError(err.message) };
    return { kind: "retry", error: `Couldn't reach Buffer (${errorMessage(err)}).` };
  }
}
