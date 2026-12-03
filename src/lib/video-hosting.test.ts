import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, describe, test } from "node:test";
import { mockHosting, startMockS3, tempVideo, type MockS3 } from "@/test/mock-s3";
import {
  checkVideoLink,
  deleteObject,
  HOSTED_MAX_MS,
  hostingFromEnv,
  parseHosting,
  listObjects,
  PREFIX,
  publicLink,
  putObject,
  signS3,
  testHosting,
  uploadsToSweep,
  uploadVideo,
  type Hosting,
} from "@/lib/video-hosting";

// AWS's published Signature V4 examples for S3 (header-based auth). If these break, R2 will answer 403.
describe("signS3 matches AWS's examples", () => {
  const creds = { region: "us-east-1", accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY" };
  const when = new Date("2013-05-24T00:00:00Z");

  test("GET Object", () => {
    const h = signS3(
      creds,
      "GET",
      new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
      { range: "bytes=0-9" },
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      when,
    );
    assert.match(h.authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  });

  test("PUT Object, with a character that needs encoding in the key", () => {
    const h = signS3(
      creds,
      "PUT",
      new URL("https://examplebucket.s3.amazonaws.com/test%24file.text"),
      { date: "Fri, 24 May 2013 00:00:00 GMT", "x-amz-storage-class": "REDUCED_REDUNDANCY" },
      "44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072",
      when,
    );
    assert.match(h.authorization, /Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd$/);
  });
});

describe("hostingFromEnv", () => {
  const full = {
    MEDIA_S3_ENDPOINT: "https://abc.r2.cloudflarestorage.com/vg3000/",
    MEDIA_S3_BUCKET: "vg3000",
    MEDIA_S3_ACCESS_KEY_ID: "key",
    MEDIA_S3_SECRET_ACCESS_KEY: "secret",
    MEDIA_S3_PUBLIC_URL: "https://pub-1.r2.dev/",
  };

  test("nothing set: not set up, nothing missing", () => assert.deepEqual(hostingFromEnv({}), { hosting: null, missing: [] }));

  test("partly set: lists what's missing", () => {
    const { hosting, missing } = hostingFromEnv({ MEDIA_S3_BUCKET: "vg3000" });
    assert.equal(hosting, null);
    assert.deepEqual(missing, ["MEDIA_S3_ENDPOINT", "MEDIA_S3_ACCESS_KEY_ID", "MEDIA_S3_SECRET_ACCESS_KEY", "MEDIA_S3_PUBLIC_URL"]);
  });

  test("all set: tidies the addresses and defaults the region", () => {
    const { hosting } = hostingFromEnv(full);
    assert.equal(hosting?.endpoint, "https://abc.r2.cloudflarestorage.com");
    assert.equal(hosting?.publicUrl, "https://pub-1.r2.dev");
    assert.equal(hosting?.region, "auto");
  });
});

describe("parseHosting (Settings → Video hosting)", () => {
  const typed = {
    endpoint: " https://abc.r2.cloudflarestorage.com/vg3000 ",
    bucket: "vg3000",
    accessKeyId: "key",
    secretAccessKey: "secret",
    publicUrl: "https://pub-1.r2.dev/",
    region: "",
  };

  test("tidies what was pasted, region defaults to auto", () => {
    assert.deepEqual(parseHosting(typed).hosting, {
      endpoint: "https://abc.r2.cloudflarestorage.com",
      bucket: "vg3000",
      region: "auto",
      accessKeyId: "key",
      secretAccessKey: "secret",
      publicUrl: "https://pub-1.r2.dev",
    });
  });

  test("names the empty fields", () => {
    const out = parseHosting({ ...typed, secretAccessKey: "  ", publicUrl: undefined });
    assert.equal(out.hosting, null);
    assert.deepEqual(out.missing, ["secretAccessKey", "publicUrl"]);
  });

  test("addresses must be links", () => {
    const out = parseHosting({ ...typed, endpoint: "abc.r2.cloudflarestorage.com", publicUrl: "pub-1.r2.dev" });
    assert.equal(out.hosting, null);
    assert.deepEqual(out.invalid, ["endpoint", "publicUrl"]);
  });

  test("in .env, a bad address is named by its variable", () => {
    const { hosting, missing } = hostingFromEnv({
      MEDIA_S3_ENDPOINT: "https://abc.r2.cloudflarestorage.com",
      MEDIA_S3_BUCKET: "b",
      MEDIA_S3_ACCESS_KEY_ID: "k",
      MEDIA_S3_SECRET_ACCESS_KEY: "s",
      MEDIA_S3_PUBLIC_URL: "pub.r2.dev",
    });
    assert.equal(hosting, null);
    assert.deepEqual(missing, ["MEDIA_S3_PUBLIC_URL"]);
  });
});

test("publicLink encodes each part of the key", () => {
  assert.equal(publicLink({ publicUrl: "https://pub.r2.dev/" } as Hosting, "vg3000/a b+c.mp4"), "https://pub.r2.dev/vg3000/a%20b%2Bc.mp4");
});

describe("against a stand-in for R2", () => {
  let s3: MockS3;
  let h: Hosting;
  before(async () => {
    s3 = await startMockS3();
    h = mockHosting(s3);
  });
  after(() => s3.close());

  test("testHosting passes and leaves nothing behind", async () => {
    assert.equal(await testHosting(h), null);
    assert.equal(s3.files.size, 0);
  });

  test("testHosting explains a wrong key, a wrong bucket and a wrong public address", async () => {
    assert.match((await testHosting({ ...h, accessKeyId: "badkey" })) ?? "", /403.*access key/);
    assert.match((await testHosting({ ...h, bucket: "nope" })) ?? "", /404.*bucket name/);
    assert.match((await testHosting({ ...h, publicUrl: `${s3.endpoint}/elsewhere` })) ?? "", /public address answered 40\d/);
    assert.equal(s3.files.size, 0, "the test file is deleted even when reading it back fails");
  });

  test("uploadVideo: unguessable key under the prefix, served as video, then deleted", async () => {
    const file = await tempVideo(Buffer.alloc(2048, 1));
    const up = await uploadVideo(h, "video-1", file);
    assert.match(up.key, new RegExp(`^${PREFIX}video-1-[A-Za-z0-9_-]{16}\\.mp4$`));
    assert.equal(await checkVideoLink(up.url), null);
    assert.deepEqual(
      (await listObjects(h)).map((o) => o.key),
      [up.key],
    );
    await deleteObject(h, up.key);
    assert.match((await checkVideoLink(up.url)) ?? "", /404/);
  });

  test("checkVideoLink refuses something that isn't a video", async () => {
    await putObject(h, `${PREFIX}note.txt`, Buffer.from("hi"), "text/plain");
    assert.match((await checkVideoLink(`${s3.publicUrl}/${PREFIX}note.txt`)) ?? "", /not a video/);
    await deleteObject(h, `${PREFIX}note.txt`);
  });

  test("deleting something already gone is fine", async () => {
    await deleteObject(h, `${PREFIX}never-was.mp4`);
  });

  test("uploadVideo streams the file with its length (storage refuses chunked uploads), byte for byte", async () => {
    const bytes = Buffer.alloc(5 * 1024 * 1024 + 17);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) % 251;
    const file = await tempVideo(bytes, "big.mp4");
    const up = await uploadVideo(h, "video-2", file);
    assert.ok(s3.files.get(up.key)!.body.equals(await readFile(file)));
    assert.equal(s3.files.get(up.key)!.type, "video/mp4");
    await deleteObject(h, up.key);
  });
});

describe("listObjects follows every page", () => {
  let s3: MockS3;
  let h: Hosting;
  before(async () => {
    s3 = await startMockS3({ pageSize: 2 });
    h = mockHosting(s3);
  });
  after(() => s3.close());

  test("five files at two a page: three pages, all five", async () => {
    const keys = ["a", "b", "c&d", "e", "f"].map((k) => `${PREFIX}${k}.mp4`);
    for (const k of keys) await putObject(h, k, Buffer.from(k), "video/mp4");
    await putObject(h, "elsewhere/x.mp4", Buffer.from("x"), "video/mp4");
    s3.counts.listPages = 0;
    assert.deepEqual((await listObjects(h)).map((o) => o.key).sort(), keys);
    assert.equal(s3.counts.listPages, 3);
  });
});

test("uploadsToSweep: the app's own files over a day old that nothing needs", () => {
  const now = new Date("2026-12-10T19:00:00Z");
  const old = new Date(now.getTime() - HOSTED_MAX_MS);
  const objects = [
    { key: `${PREFIX}old.mp4`, uploadedAt: old },
    { key: `${PREFIX}old-needed.mp4`, uploadedAt: old },
    { key: `${PREFIX}new.mp4`, uploadedAt: new Date(now.getTime() - 3600_000) },
    { key: "someone-else/old.mp4", uploadedAt: old },
  ];
  assert.deepEqual(uploadsToSweep(objects, new Set([`${PREFIX}old-needed.mp4`]), now), [`${PREFIX}old.mp4`]);
});
