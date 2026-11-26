// Post numbers from Buffer, saved once a day per post (Buffer's free plan keeps only 30 days of history).
// Buffer refreshes metrics from each network daily, and a new post can take up to ~24 h to get its first numbers.
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { gql, type BufferChannel } from "@/lib/buffer";
import { localDate } from "@/lib/posting";
import { getBandSetting, listBands, setBandSetting } from "@/lib/bands";
import type { PostMetrics } from "@/db/schema";

type BufferMetric = { type: string; name: string; value: number; unit: string };
type Node = { id: string; channelId: string; metrics: BufferMetric[] | null; metricsUpdatedAt: string | null };

export type SyncResult = {
  at: string;
  /** Sent posts of this app that were looked for, and how many had numbers. */
  posts: number;
  withNumbers: number;
  /** Buffer metric types seen, per platform (to check what each platform really reports). */
  types: Record<string, string[]>;
  requests: number;
  /** Posts Buffer hasn't fetched numbers for yet (it answers zeros until its first daily refresh). */
  waiting?: number;
  /** Newest time Buffer refreshed any of these posts' numbers from the networks. */
  refreshedAt?: string | null;
  error?: string;
};

/** Buffer's normalized metric types → the app's names. Reposts count as shares; a missing type stays missing. */
export function mapMetrics(list: BufferMetric[]): PostMetrics {
  const by = new Map(list.filter((m) => m.unit !== "percentage" || m.type === "engagementRate").map((m) => [m.type, m.value]));
  const pick = (t: string) => (by.has(t) ? Math.round(by.get(t)!) : undefined);
  const shares = pick("shares");
  const reposts = pick("reposts");
  const out: PostMetrics = {
    reach: pick("reach"),
    impressions: pick("impressions"),
    views: pick("views"),
    likes: pick("reactions") ?? pick("likes"),
    comments: pick("comments"),
    shares: shares !== undefined || reposts !== undefined ? (shares ?? 0) + (reposts ?? 0) : undefined,
    saves: pick("saves"),
    follows: pick("follows"),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as PostMetrics;
}

const PAGE = 50;
const MAX_PAGES = 10;

/**
 * Read the numbers of every post this app sent and save today's snapshot. Uses Buffer's paginated `posts` query per
 * channel (a few requests instead of one per post), stopping once all of this app's posts on it are found.
 */
export async function syncMetrics(bandId: string): Promise<SyncResult> {
  const result: SyncResult = { at: new Date().toISOString(), posts: 0, withNumbers: 0, types: {}, requests: 0 };
  try {
    const sent = await db
      .select({ id: schema.posts.id, bufferPostId: schema.posts.bufferPostId, platform: schema.posts.platform })
      .from(schema.posts)
      .where(and(eq(schema.posts.bandId, bandId), eq(schema.posts.status, "sent"), isNotNull(schema.posts.bufferPostId)));
    result.posts = sent.length;
    if (!sent.length) return save(bandId, result);

    const apiKey = await getBandSetting(bandId, "buffer.key");
    const orgs = (await getBandSetting<{ organizationId: string; channels: BufferChannel[] }[]>(bandId, "buffer.channels")) ?? [];
    const want = new Map(sent.map((p) => [p.bufferPostId!, p]));
    const found = new Map<string, Node>();

    for (const org of orgs) {
      for (const ch of org.channels) {
        let after: string | null = null;
        for (let page = 0; page < MAX_PAGES; page++) {
          const data: { posts: { edges: { node: Node }[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } = await gql(
            `query Sent($org: OrganizationId!, $ch: ChannelId!, $first: Int!, $after: String) {
              posts(first: $first, after: $after, input: { organizationId: $org, filter: { status: [sent], channelIds: [$ch] } }) {
                edges { node { id channelId metrics { type name value unit } metricsUpdatedAt } }
                pageInfo { hasNextPage endCursor }
              }
            }`,
            { org: org.organizationId, ch: ch.id, first: PAGE, after },
            apiKey,
          );
          result.requests++;
          for (const { node } of data.posts.edges) if (want.has(node.id)) found.set(node.id, node);
          const mineOnChannel = sent.filter((p) => p.platform === ch.service);
          if (mineOnChannel.every((p) => found.has(p.bufferPostId!)) || !data.posts.pageInfo.hasNextPage) break;
          after = data.posts.pageInfo.endCursor;
        }
      }
    }

    const today = localDate(new Date());
    result.waiting = 0;
    result.refreshedAt = null;
    for (const [bufferId, node] of found) {
      const post = want.get(bufferId)!;
      const list = node.metrics ?? [];
      result.types[post.platform] = [...new Set([...(result.types[post.platform] ?? []), ...list.map((m) => m.type)])].sort();
      if (node.metricsUpdatedAt && (!result.refreshedAt || node.metricsUpdatedAt > result.refreshedAt)) result.refreshedAt = node.metricsUpdatedAt;
      // Before its first refresh from the network Buffer lists every metric as 0: that means "not fetched yet", not "nobody watched".
      if (!list.length || !node.metricsUpdatedAt || list.every((m) => !m.value)) {
        result.waiting++;
        // Drop zeros saved by earlier versions, so the dashboard shows "…" instead of 0.
        await db.delete(schema.metricSnapshots).where(eq(schema.metricSnapshots.postId, post.id));
        continue;
      }
      result.withNumbers++;
      const metrics = mapMetrics(list);
      // One snapshot per post per day: later syncs on the same day replace it with fresher numbers.
      await db
        .insert(schema.metricSnapshots)
        .values({ postId: post.id, capturedOn: today, metrics })
        .onConflictDoUpdate({ target: [schema.metricSnapshots.postId, schema.metricSnapshots.capturedOn], set: { metrics } });
    }
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
  }
  return save(bandId, result);
}

async function save(bandId: string, r: SyncResult) {
  await setBandSetting(bandId, "metrics.lastSync", r);
  return r;
}

/** Sync every band that has a Buffer key, one after another (the worker's timer). */
export async function syncAllBands() {
  const out: { band: string; result: SyncResult }[] = [];
  for (const band of await listBands()) {
    if (!(await getBandSetting(band.id, "buffer.key"))) continue;
    out.push({ band: band.name, result: await syncMetrics(band.id) });
  }
  return out;
}

/** Each post's newest snapshot. */
export async function latestMetrics(postIds: string[]) {
  const out = new Map<string, { metrics: PostMetrics; capturedOn: string }>();
  if (!postIds.length) return out;
  const rows = await db.select().from(schema.metricSnapshots).where(inArray(schema.metricSnapshots.postId, postIds));
  for (const r of rows) {
    const cur = out.get(r.postId);
    if (!cur || r.capturedOn > cur.capturedOn) out.set(r.postId, { metrics: r.metrics, capturedOn: r.capturedOn });
  }
  return out;
}
