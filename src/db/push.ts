// Startup: update the database to match src/db/schema.ts, and stop with a clear message if that didn't happen.
import { spawn } from "node:child_process";
import { PUSH_FAILED_MESSAGE, pushFailed } from "./push-result";

const child = spawn("npx", ["drizzle-kit", "push", "--force"], { stdio: ["ignore", "pipe", "pipe"] });
let output = "";
for (const stream of [child.stdout, child.stderr]) {
  stream.on("data", (d: Buffer) => {
    output = (output + d).slice(-20_000);
    process.stdout.write(d);
  });
}
child.on("error", (err) => {
  console.error(err.message, PUSH_FAILED_MESSAGE);
  process.exit(1);
});
child.on("close", (code) => {
  if (pushFailed(code, output)) {
    console.error(PUSH_FAILED_MESSAGE);
    process.exit(1);
  }
});
