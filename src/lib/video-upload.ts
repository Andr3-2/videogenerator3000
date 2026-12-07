// Uploading videos to the Library (POST /api/clips): which files are accepted. Shared by the upload dialog, which
// checks before sending, and the route. There's no size limit: uploads are streamed to disk (save-stream.ts), so only
// the free disk space limits them.

export const VIDEO_EXTENSIONS = [".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi"];

const extension = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
};

/** Why this file can't be uploaded, or null when it can. */
export function uploadProblem(name: string, size: number): string | null {
  if (!VIDEO_EXTENSIONS.includes(extension(name))) return `"${name}" isn't a video file this app can read (MP4, MOV, M4V, WebM, MKV or AVI).`;
  if (size <= 0) return `"${name}" is empty.`;
  return null;
}
