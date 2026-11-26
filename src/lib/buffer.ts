// Buffer's GraphQL API (https://api.buffer.com) with the personal key saved in Settings.
// Docs: https://developers.buffer.com. Free plan limits: 150 requests / 15 min, 600 / 24 h, shared by every key.
import type { PlatformId } from "@/lib/platforms";

export const BUFFER_API = process.env.BUFFER_API_URL ?? "https://api.buffer.com";

export class BufferKeyError extends Error {}
export class BufferRateLimit extends Error {
  constructor(public retryAfterS: number) {
    super(`Buffer's request limit is used up for now; it frees up in about ${Math.ceil(retryAfterS / 60)} min.`);
  }
}
/** A typed MutationError from Buffer (its message is meant for people). */
export class BufferMutationError extends Error {}

export type BufferChannel = {
  id: string;
  service: PlatformId;
  name: string;
  displayName: string | null;
  avatar: string | null;
  isDisconnected: boolean;
  isLocked: boolean;
};

export type BufferPost = {
  id: string;
  status: "draft" | "error" | "needs_approval" | "scheduled" | "sending" | "sent";
  externalLink: string | null;
  sentAt: string | null;
  error: string | null;
};

// Every call needs a band's own key (each band has its own Buffer account: .claude/docs/06-bands.md).
async function key(given?: string | null) {
  if (!given) throw new BufferKeyError("Add this band's Buffer API key in Settings first.");
  return given;
}

/** One GraphQL request. Turns Buffer's failures into messages a person can act on. */
export async function gql<T>(query: string, variables: Record<string, unknown>, apiKey: string | null): Promise<T> {
  const res = await fetch(BUFFER_API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await key(apiKey)}` },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 401 || res.status === 403)
    throw new BufferKeyError("Buffer refused the API key. Create a new one in Buffer (Settings → API) and save it here.");
  if (res.status === 429) throw new BufferRateLimit(Number(res.headers.get("retry-after")) || 900);
  const body = (await res.json().catch(() => null)) as { data?: T; errors?: { message: string; extensions?: { code?: string } }[] } | null;
  if (!res.ok || !body) throw new Error(`Buffer answered ${res.status}.`);
  if (body.errors?.length) {
    const e = body.errors[0];
    const code = e.extensions?.code ?? "";
    if (code === "UNAUTHENTICATED" || code === "FORBIDDEN") throw new BufferKeyError("Buffer refused the API key.");
    if (code === "RATE_LIMIT_EXCEEDED") throw new BufferRateLimit(Number(res.headers.get("retry-after")) || 900);
    throw new Error(`Buffer: ${e.message}`);
  }
  return body.data as T;
}

const SERVICES: PlatformId[] = ["instagram", "youtube", "tiktok"];

/** The account's organizations and their Instagram, YouTube and TikTok channels. Also checks the key works. */
export async function fetchChannels(apiKey: string): Promise<{ organizationId: string; channels: BufferChannel[] }[]> {
  const data = await gql<{ account: { organizations: { id: string; name: string }[] } }>(`query { account { organizations { id name } } }`, {}, apiKey);
  const out = [];
  for (const org of data.account.organizations) {
    const ch = await gql<{ channels: (BufferChannel & { service: string })[] }>(
      `query Channels($org: OrganizationId!) {
        channels(input: { organizationId: $org }) { id name displayName service avatar isDisconnected isLocked }
      }`,
      { org: org.id },
      apiKey,
    );
    out.push({ organizationId: org.id, channels: ch.channels.filter((c): c is BufferChannel => SERVICES.includes(c.service as PlatformId)) });
  }
  return out;
}

export type NewVideoPost = {
  channelId: string;
  platform: PlatformId;
  text: string;
  videoUrl: string;
  /** YouTube needs a title. */
  title?: string | null;
};

/** Platform settings Buffer needs to post a vertical video as a Reel, a Short or a TikTok. */
function metadataFor(p: NewVideoPost) {
  if (p.platform === "instagram") return { instagram: { type: "reel", shouldShareToFeed: true } };
  if (p.platform === "youtube")
    return {
      youtube: { title: (p.title || p.text || "New video").slice(0, 100), categoryId: "10", type: "short", privacy: "public", notifySubscribers: true },
    };
  return { tiktok: {} };
}

/** Send a video post now. Buffer downloads the video from `videoUrl` while publishing. Returns Buffer's post id. */
export async function sendVideoPost(p: NewVideoPost, apiKey: string | null): Promise<string> {
  const data = await gql<{ createPost: { __typename: string; post?: { id: string }; message?: string } }>(
    `mutation Send($input: CreatePostInput!) {
      createPost(input: $input) {
        __typename
        ... on PostActionSuccess { post { id } }
        ... on MutationError { message }
      }
    }`,
    {
      input: {
        channelId: p.channelId,
        text: p.text,
        schedulingType: "automatic",
        mode: "shareNow",
        assets: [{ video: { url: p.videoUrl, metadata: { thumbnailOffset: 500 } } }],
        metadata: metadataFor(p),
      },
    },
    apiKey,
  );
  const r = data.createPost;
  if (!r.post?.id) throw new BufferMutationError(r.message ?? "Buffer didn't accept the post.");
  return r.post.id;
}

/** A post's state in Buffer: still sending, sent (with its public link when Buffer has one), or failed. */
export async function fetchPost(id: string, apiKey: string | null): Promise<BufferPost | null> {
  const data = await gql<{
    post: { id: string; status: BufferPost["status"]; externalLink: string | null; sentAt: string | null; error: { message: string } | null } | null;
  }>(`query Post($id: PostId!) { post(input: { id: $id }) { id status externalLink sentAt error { message } } }`, { id }, apiKey);
  if (!data.post) return null;
  return { ...data.post, error: data.post.error?.message ?? null };
}
