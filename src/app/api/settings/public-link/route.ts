import { checkPublicLink } from "@/lib/media-link";

// Whether Buffer could download videos right now: the tunnel's address and a round trip through it.
export async function GET() {
  return Response.json(await checkPublicLink());
}
