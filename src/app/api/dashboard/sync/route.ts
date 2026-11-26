import { getBandSetting } from "@/lib/bands";
import { currentBand } from "@/lib/current-band";
import { syncMetrics, type SyncResult } from "@/lib/metrics";

// Fetch the current band's numbers from Buffer now (the worker also does it every 6 hours, for every band). At most
// once every 5 minutes per band, because Buffer only refreshes them daily and its free plan allows 150 requests per
// 15 minutes.
export async function POST() {
  const band = await currentBand();
  const last = await getBandSetting<SyncResult>(band.id, "metrics.lastSync");
  if (last && !last.error && Date.now() - Date.parse(last.at) < 5 * 60_000) return Response.json({ ...last, skipped: true });
  return Response.json(await syncMetrics(band.id));
}
