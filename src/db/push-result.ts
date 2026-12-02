// Did `drizzle-kit push` really update the database? It can stop on a question it can't ask without a terminal
// (e.g. "is this column new or renamed?") and still exit 0, so the app would start against an old database.

export function pushFailed(code: number | null, output: string) {
  return code !== 0 || /^\s*Error\b|Interactive prompts require a TTY/im.test(output);
}

export const PUSH_FAILED_MESSAGE = `
==========================================================================
The database couldn't be updated to match this version of the app, so the
app won't start (it would fail on pages and posting).

Most often drizzle wants to know whether a column was renamed or is new.
Run this in a terminal next to docker-compose.yml and answer its questions:

  docker compose run --rm -it web npx drizzle-kit push

Then start the app again: docker compose up -d
==========================================================================
`;
