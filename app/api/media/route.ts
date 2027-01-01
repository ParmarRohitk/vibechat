import { randomUUID } from "node:crypto";
import { HeadObjectCommand } from "@aws-sdk/client-s3";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import {
  ALLOWED_MEDIA_MIME_TYPES,
  inferMediaKind,
  MAX_UPLOAD_BYTES,
  normalizeMimeType,
} from "@/lib/media/constants";
import { prisma } from "@/lib/prisma";
import { getStorage } from "@/lib/storage";

const createSchema = z.object({
  key: z.string().min(1).max(500),
  fileName: z.string().trim().min(1).max(180),
  contentType: z.string().min(1).max(120),
  size: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  caption: z.string().trim().max(500).default(""),
  viewLimit: z.union([z.literal(1), z.literal(2), z.literal(3), z.null()]).default(null),
  conversationId: z.string().cuid().nullable().optional(),
});

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);

  const url = new URL(request.url);
  const onlyBookmarked = url.searchParams.get("bookmarked") === "1";

  const items = await prisma.mediaItem.findMany({
    where: {
      ownerId: session.user.id,
      bookmarkedAt: onlyBookmarked ? { not: null } : null,
    },
    orderBy: onlyBookmarked ? { bookmarkedAt: "desc" } : { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      ownerId: true,
      senderId: true,
      chatName: true,
      conversationId: true,
      messageId: true,
      attachmentId: true,
      fileName: true,
      contentType: true,
      size: true,
      kind: true,
      caption: true,
      createdAt: true,
      viewLimit: true,
      viewsUsed: true,
      status: true,
      bookmarkedAt: true,
    },
  });

  // Group by chatName, then by YYYY-MM-DD date string
  const groupedMap = new Map<string, { chatName: string; conversationId: string | null; dates: Map<string, typeof items> }>();
  for (const item of items) {
    const groupKey = item.chatName || (item.conversationId ? "Direct chat" : "Saved Media");
    let group = groupedMap.get(groupKey);
    if (!group) {
      group = { chatName: groupKey, conversationId: item.conversationId, dates: new Map() };
      groupedMap.set(groupKey, group);
    }
    const dayKey = item.createdAt.toISOString().slice(0, 10);
    const list = group.dates.get(dayKey) ?? [];
    list.push(item);
    group.dates.set(dayKey, list);
  }

  const groups = Array.from(groupedMap.values()).map((group) => ({
    chatName: group.chatName,
    conversationId: group.conversationId,
    days: Array.from(group.dates.entries()).map(([date, dayItems]) => ({
      date,
      items: dayItems,
    })),
  }));

  return Response.json({ items, groups });
}

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(parsed.error.issues[0]?.message ?? "Invalid media item.", 400);
  }

  if (!parsed.data.key.startsWith(`users/${session.user.id}/`)) {
    return errorResponse("Invalid media key.", 403);
  }

  const contentType = normalizeMimeType(parsed.data.contentType);
  if (!ALLOWED_MEDIA_MIME_TYPES.has(contentType)) {
    return errorResponse("Unsupported media type.", 400);
  }
  const kind = inferMediaKind(contentType);
  if (!kind) {
    return errorResponse("Only photo, video, and audio items can be saved to Media.", 400);
  }

  try {
    const { client, bucket } = getStorage();
    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: parsed.data.key }));
    const headType = normalizeMimeType(head.ContentType ?? "");
    if (head.ContentLength !== parsed.data.size || (headType && headType !== contentType)) {
      return errorResponse("Uploaded file did not match declared metadata.", 400);
    }
  } catch {
    return errorResponse("Uploaded file could not be verified.", 400);
  }

  const item = await prisma.mediaItem.create({
    data: {
      ownerId: session.user.id,
      senderId: session.user.id,
      chatName: "Saved Media",
      conversationId: parsed.data.conversationId ?? null,
      messageId: null,
      attachmentId: randomUUID(),
      s3Key: parsed.data.key,
      fileName: parsed.data.fileName,
      contentType,
      size: parsed.data.size,
      kind,
      caption: parsed.data.caption,
      viewLimit: parsed.data.viewLimit,
    },
    select: {
      id: true,
      ownerId: true,
      senderId: true,
      chatName: true,
      conversationId: true,
      messageId: true,
      attachmentId: true,
      fileName: true,
      contentType: true,
      size: true,
      kind: true,
      caption: true,
      createdAt: true,
      viewLimit: true,
      viewsUsed: true,
      status: true,
    },
  });

  return Response.json({ item }, { status: 201 });
}
