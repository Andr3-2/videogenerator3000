import { eq } from "drizzle-orm";
import { schema } from "@/db";
import { currentBand } from "@/lib/current-band";
import { videoRows } from "@/lib/video-rows";

// Every video the current band has made (batches, single videos and lyric videos), newest first: the Videos page.
export async function GET() {
  const band = await currentBand();
  return Response.json(await videoRows(eq(schema.builds.bandId, band.id)));
}
