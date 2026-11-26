import { cookies } from "next/headers";
import { listBands } from "@/lib/bands";

export const BAND_COOKIE = "vg-band";

/** Remember a band for the whole app, for a year (a Set-Cookie header value). */
export const bandCookie = (id: string) => `${BAND_COOKIE}=${id}; Path=/; Max-Age=31536000; SameSite=Lax`;

/** The band picked in the browser (a cookie), or the first band that isn't archived. Server only. */
export async function currentBand() {
  const bands = await listBands();
  const id = (await cookies()).get(BAND_COOKIE)?.value;
  const band = bands.find((b) => b.id === id) ?? bands[0];
  if (!band) throw new Error("No band to show."); // can't happen: ensureBands makes one and the last can't be archived
  return band;
}
