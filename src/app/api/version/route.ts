import { connection } from "next/server";
import { checkForUpdate } from "@/lib/updates";

// This install's version and changelog, and whether GitHub has a newer one (checked at most every 6 hours;
// ?refresh=1 checks now).
export async function GET(request: Request) {
  await connection();
  const force = new URL(request.url).searchParams.get("refresh") === "1";
  return Response.json(await checkForUpdate(force));
}
