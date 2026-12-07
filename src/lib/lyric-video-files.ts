import path from "node:path";
import { dirs } from "@/lib/storage";

/** Where a lyric video's background waits while it renders: made by the worker, served to the renderer by /api/videos/<id>/background. */
export const backgroundFile = (videoId: string) => path.join(dirs.renders, `${videoId}.bg.mp4`);
