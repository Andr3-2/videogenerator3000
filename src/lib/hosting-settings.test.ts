import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { PUT } from "@/app/api/settings/hosting/route";
import { mockHosting, startMockS3, type MockS3 } from "@/test/mock-s3";

// Saving video hosting from Settings: checked and tested before anything is saved. (Only answers that come before the
// database are covered here; saving itself needs Postgres.)
const put = (body: unknown) =>
  PUT(new Request("http://app/api/settings/hosting", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

describe("PUT /api/settings/hosting", () => {
  let s3: MockS3;
  before(async () => {
    s3 = await startMockS3();
  });
  after(() => s3.close());

  const typed = () => {
    const h = mockHosting(s3);
    return { endpoint: h.endpoint, bucket: h.bucket, region: h.region, accessKeyId: h.accessKeyId, secretAccessKey: h.secretAccessKey, publicUrl: h.publicUrl };
  };

  test("not JSON of the right shape: 400", async () => {
    const res = await put({ endpoint: 5 });
    assert.equal(res.status, 400);
  });

  test("an empty field is named", async () => {
    const res = await put({ ...typed(), bucket: " " });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /Fill in the bucket/);
  });

  test("an address without https:// is refused", async () => {
    const res = await put({ ...typed(), publicUrl: "pub-1.r2.dev" });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /public address must be a link/);
  });

  test("settings that fail the test aren't saved, and say why", async () => {
    const res = await put({ ...typed(), accessKeyId: "wrongkey" });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /403.*access key/);
    assert.equal(s3.files.size, 0);
  });
});
