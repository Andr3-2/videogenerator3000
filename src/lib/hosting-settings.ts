import { getSetting } from "@/lib/settings";
import { hostingFromEnv, type Hosting } from "@/lib/video-hosting";

// Where video hosting comes from: what was saved in Settings → Video hosting (the settings table, shared by every band),
// else the MEDIA_S3_* variables in .env. Read on every use, so a change in Settings reaches the worker without a restart.

export type HostingSource = "app" | "env";

export async function hostingState(): Promise<{ hosting: Hosting | null; source: HostingSource | null; envMissing: string[] }> {
  const saved = await getSetting<Hosting>("video.hosting");
  if (saved) return { hosting: saved, source: "app", envMissing: [] };
  const env = hostingFromEnv();
  return { hosting: env.hosting, source: env.hosting ? "env" : null, envMissing: env.missing };
}

export const getHosting = async () => (await hostingState()).hosting;
