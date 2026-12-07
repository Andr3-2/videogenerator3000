import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";

// scripts/install.sh (the one-command install for macOS and Linux), run for real against stand-ins for docker, curl
// and uname, in a throwaway home folder.
const SCRIPT = path.join(process.cwd(), "scripts", "install.sh");

test("variables are never written as $NAME right before a non-ASCII character", () => {
  // bash in a non-UTF-8 locale reads "$DIR…" as a variable named DIR… and, with set -u, stops with "unbound variable".
  for (const file of ["install.sh", "install-mac.sh"]) {
    const src = readFileSync(path.join(process.cwd(), "scripts", file), "utf8");
    const bad = src.split("\n").filter((l) => !l.trimStart().startsWith("#") && /\$[A-Za-z_][A-Za-z0-9_]*[^\x00-\x7f]/.test(l));
    assert.deepEqual(bad, [], `${file}: write these as \${NAME}`);
  }
  execFileSync("bash", ["-n", SCRIPT]);
});

// A non-UTF-8 locale: the old script stopped with "DIR…: unbound variable" in it (bash takes it even when the locale
// isn't installed, and reads text byte by byte).
const ODD_LOCALE = "en_US.ISO-8859-1";

describe("install.sh on Linux", () => {
  let root: string;
  let home: string;
  let log: string;
  let env: Record<string, string>;

  before(() => {
    root = mkdtempSync(path.join(tmpdir(), "vg-install-"));
    home = path.join(root, "home");
    log = path.join(root, "docker.log");
    const bin = path.join(root, "bin");
    mkdirSync(home);
    mkdirSync(bin);
    // The code archive codeload.github.com would send: one top folder, like GitHub's.
    const code = path.join(root, "code", "videogenerator3000-main");
    mkdirSync(path.join(code, "watch"), { recursive: true });
    writeFileSync(path.join(code, "docker-compose.yml"), "name: vg3000\n");
    writeFileSync(path.join(code, ".env.example"), "WATCH_DIR=./watch\n");
    writeFileSync(path.join(code, "watch", "README.md"), "drop clips here\n");
    execFileSync("tar", ["-czf", path.join(root, "code.tgz"), "-C", path.join(root, "code"), "videogenerator3000-main"]);
    const stub = (name: string, body: string) => {
      writeFileSync(path.join(bin, name), `#!/bin/bash\n${body}\n`);
      chmodSync(path.join(bin, name), 0o755);
    };
    stub("uname", 'echo "${FAKE_UNAME:-Linux}"');
    stub("curl", `for a in "$@"; do case "$a" in *codeload*) cat "${path.join(root, "code.tgz")}"; exit 0;; *localhost*) exit 0;; esac; done; exit 1`);
    stub(
      "docker",
      `echo "$*" >> "${log}"
case "$*" in
  "compose version --short") echo 2.29.1 ;;
  *"--format {{.NCPU}}"*) echo 16 ;;
  *"--format {{json .Runtimes}}"*) echo '{"runc":{}}' ;;
esac
exit 0`,
    );
    env = { PATH: `${bin}:/usr/bin:/bin`, HOME: home, LC_ALL: ODD_LOCALE };
  });
  after(() => rmSync(root, { recursive: true, force: true }));

  // The app's ProcessEnv type wants NODE_ENV; the installer doesn't.
  const install = (extra: Record<string, string> = {}) => spawnSync("bash", [SCRIPT], { env: { ...env, ...extra } as NodeJS.ProcessEnv, encoding: "utf8" });

  test("installs into ~/vg3000 with the CPU setup, makes .env, caps the analyzer at 8 CPUs", () => {
    const run = install();
    assert.equal(run.status, 0, run.stderr + run.stdout);
    const dir = path.join(home, "vg3000");
    assert.ok(existsSync(path.join(dir, "docker-compose.yml")));
    assert.match(readFileSync(path.join(dir, ".env"), "utf8"), /^ANALYZER_CPUS=8$/m);
    assert.match(readFileSync(log, "utf8"), /^compose -f docker-compose\.yml -f docker-compose\.cpu\.yml up -d --build$/m);
  });

  test("running it again updates the code and keeps .env and the watch folder", () => {
    const dir = path.join(home, "vg3000");
    writeFileSync(path.join(dir, ".env"), "MY_KEY=1\nANALYZER_CPUS=2\n");
    writeFileSync(path.join(dir, "watch", "clip.mp4"), "x");
    writeFileSync(path.join(dir, "old-file.ts"), "gone in the new version");
    const run = install();
    assert.equal(run.status, 0, run.stderr + run.stdout);
    assert.equal(readFileSync(path.join(dir, ".env"), "utf8"), "MY_KEY=1\nANALYZER_CPUS=8\n");
    assert.ok(existsSync(path.join(dir, "watch", "clip.mp4")));
    assert.ok(!existsSync(path.join(dir, "old-file.ts")));
    assert.ok(!existsSync(path.join(dir, ".env.bak")));
  });

  test("won't empty a folder that isn't an install of the app", () => {
    const other = path.join(home, "Documents");
    mkdirSync(other);
    writeFileSync(path.join(other, "thesis.docx"), "precious");
    const run = install({ VG_DIR: other });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /already has other files/);
    assert.ok(existsSync(path.join(other, "thesis.docx")));
  });

  test("VG_GPU=1 uses the NVIDIA setup; Windows is pointed to the README", () => {
    assert.equal(install({ VG_GPU: "1" }).status, 0);
    assert.match(readFileSync(log, "utf8").trim().split("\n").at(-1)!, /^compose -f docker-compose\.yml up -d --build$/);
    const win = install({ FAKE_UNAME: "MINGW64_NT" });
    assert.notEqual(win.status, 0);
    assert.match(win.stderr, /On Windows, see the README/);
  });
});
