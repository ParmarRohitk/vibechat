import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";

type RangeKey = "hour" | "day" | "month";

type Bucket = {
  key: string;
  label: string;
  sentWords: number;
  receivedWords: number;
  sentMessages: number;
  receivedMessages: number;
};

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function getBucketKey(date: Date, range: RangeKey, tzOffsetMinutes: number): string {
  // Shift timestamp so UTC methods read the user's local clock accurately
  const local = new Date(date.getTime() - tzOffsetMinutes * 60_000);
  const y = local.getUTCFullYear();
  const m = pad2(local.getUTCMonth() + 1);
  const d = pad2(local.getUTCDate());
  const h = pad2(local.getUTCHours());
  if (range === "hour") return `${y}-${m}-${d}-${h}`;
  if (range === "day") return `${y}-${m}-${d}`;
  return `${y}-${m}`;
}

function buildEmptyBuckets(range: RangeKey, now: Date, tzOffsetMinutes: number): Bucket[] {
  const localNow = new Date(now.getTime() - tzOffsetMinutes * 60_000);
  const buckets: Bucket[] = [];

  if (range === "hour") {
    for (let i = 23; i >= 0; i--) {
      const dt = new Date(localNow.getTime() - i * 3600_000);
      const y = dt.getUTCFullYear();
      const m = pad2(dt.getUTCMonth() + 1);
      const d = pad2(dt.getUTCDate());
      const h = dt.getUTCHours();
      buckets.push({
        key: `${y}-${m}-${d}-${pad2(h)}`,
        label: `${pad2(h)}:00`,
        sentWords: 0,
        receivedWords: 0,
        sentMessages: 0,
        receivedMessages: 0,
      });
    }
    return buckets;
  }

  if (range === "day") {
    for (let i = 29; i >= 0; i--) {
      const dt = new Date(Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate() - i));
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth();
      const d = dt.getUTCDate();
      buckets.push({
        key: `${y}-${pad2(m + 1)}-${pad2(d)}`,
        label: `${MONTH_NAMES[m]} ${d}`,
        sentWords: 0,
        receivedWords: 0,
        sentMessages: 0,
        receivedMessages: 0,
      });
    }
    return buckets;
  }

  for (let i = 11; i >= 0; i--) {
    const dt = new Date(Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth() - i, 1));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth();
    buckets.push({
      key: `${y}-${pad2(m + 1)}`,
      label: `${MONTH_NAMES[m]} ${String(y).slice(2)}`,
      sentWords: 0,
      receivedWords: 0,
      sentMessages: 0,
      receivedMessages: 0,
    });
  }
  return buckets;
}

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);

  const url = new URL(request.url);
  const rawRange = url.searchParams.get("range");
  const range: RangeKey = rawRange === "hour" || rawRange === "month" ? rawRange : "day";
  const tzOffsetRaw = Number(url.searchParams.get("tzOffset") ?? 0);
  const tzOffsetMinutes = Number.isFinite(tzOffsetRaw)
    ? Math.max(-840, Math.min(840, Math.trunc(tzOffsetRaw)))
    : 0;
  const conversationId = url.searchParams.get("conversationId")?.trim() || undefined;

  const now = new Date();
  const since =
    range === "hour"
      ? new Date(now.getTime() - 24 * 3600_000)
      : range === "day"
        ? new Date(now.getTime() - 31 * 86400_000)
        : new Date(now.getTime() - 370 * 86400_000);

  const rows = await prisma.messageWordStat.findMany({
    where: {
      userId: session.user.id,
      createdAt: { gte: since },
      ...(conversationId ? { conversationId } : {}),
    },
    select: {
      direction: true,
      wordCount: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  const buckets = buildEmptyBuckets(range, now, tzOffsetMinutes);
  const bucketMap = new Map(buckets.map((b) => [b.key, b]));

  let sentWords = 0;
  let receivedWords = 0;
  let sentMessages = 0;
  let receivedMessages = 0;

  for (const row of rows) {
    const key = getBucketKey(row.createdAt, range, tzOffsetMinutes);
    const bucket = bucketMap.get(key);
    if (!bucket) continue;
    if (row.direction === "SENT") {
      bucket.sentWords += row.wordCount;
      bucket.sentMessages += 1;
      sentWords += row.wordCount;
      sentMessages += 1;
    } else {
      bucket.receivedWords += row.wordCount;
      bucket.receivedMessages += 1;
      receivedWords += row.wordCount;
      receivedMessages += 1;
    }
  }

  return Response.json({
    range,
    totals: {
      sentWords,
      receivedWords,
      totalWords: sentWords + receivedWords,
      sentMessages,
      receivedMessages,
      totalMessages: sentMessages + receivedMessages,
    },
    buckets,
    updatedAt: now.toISOString(),
  });
}
