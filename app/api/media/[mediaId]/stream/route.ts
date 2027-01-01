import { createHash, randomBytes } from "node:crypto";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { after } from "next/server";
import { auth } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { deleteS3ObjectWithRetry } from "@/lib/media/constants";
import { prisma } from "@/lib/prisma";
import { getStorage } from "@/lib/storage";

const COOKIE_NAME = "vibechat_vs";
const SESSION_TTL_SECONDS = 600; // 10 minutes

function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return rest.join("=") || null;
  }
  return null;
}

function isNewViewRange(rangeHeader: string | null): boolean {
  if (!rangeHeader) return true;
  const trimmed = rangeHeader.trim().toLowerCase();
  return trimmed === "bytes=0-" || trimmed === "bytes=0";
}

function buildStreamHeaders(contentType: string, contentLength?: number, contentRange?: string, cookieHeader?: string): Headers {
  const headers = new Headers();
  headers.set("Content-Type", contentType);
  headers.set("Content-Disposition", "inline");
  headers.set("Cache-Control", "no-store");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Accept-Ranges", "bytes");
  if (typeof contentLength === "number") headers.set("Content-Length", String(contentLength));
  if (contentRange) headers.set("Content-Range", contentRange);
  if (cookieHeader) headers.set("Set-Cookie", cookieHeader);
  return headers;
}

type RouteContext = { params: Promise<{ mediaId: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { mediaId } = await params;

  const item = await prisma.mediaItem.findUnique({
    where: { id: mediaId },
    select: {
      id: true,
      ownerId: true,
      senderId: true,
      s3Key: true,
      contentType: true,
      size: true,
      viewLimit: true,
      viewsUsed: true,
      status: true,
    },
  });
  if (!item || item.ownerId !== session.user.id) {
    return errorResponse("Media item not found.", 404);
  }

  const rangeHeader = request.headers.get("range");
  const isSender = !item.senderId || item.senderId === session.user.id;
  const rawCookieToken = readCookie(request, COOKIE_NAME);

  let validSession = false;
  if (rawCookieToken) {
    const found = await prisma.viewSession.findUnique({
      where: { tokenHash: hashToken(rawCookieToken) },
      select: { id: true, mediaItemId: true, viewerId: true, expiresAt: true },
    });
    if (
      found &&
      found.mediaItemId === mediaId &&
      found.viewerId === session.user.id &&
      found.expiresAt > new Date()
    ) {
      validSession = true;
    }
  }

  let newCookieHeader: string | undefined;
  let becameExpired = false;

  if (isNewViewRange(rangeHeader)) {
    // New playback attempt.
    if (item.status === "EXPIRED") {
      return errorResponse("This media has expired.", 410);
    }

    if (!isSender) {
      // Single atomic update enforcing viewLimit under concurrency.
      const updatedRows = await prisma.$queryRaw<
        Array<{ id: string; viewsUsed: number; viewLimit: number | null; status: string }>
      >`
        UPDATE "MediaItem"
        SET
          "viewsUsed" = "viewsUsed" + 1,
          "status" = CASE
            WHEN "viewLimit" IS NOT NULL AND "viewsUsed" + 1 >= "viewLimit"
              THEN 'EXPIRED'::"MediaStatus"
            ELSE "status"
          END
        WHERE "id" = ${mediaId}
          AND "status" = 'ACTIVE'::"MediaStatus"
          AND ("viewLimit" IS NULL OR "viewsUsed" < "viewLimit")
        RETURNING "id", "viewsUsed", "viewLimit", "status"
      `;

      if (updatedRows.length === 0) {
        return errorResponse("This media has expired.", 410);
      }

      const row = updatedRows[0];
      becameExpired = row.status === "EXPIRED";

      // Mirror view status to the sender's copy (same s3Key) so sender always sees current status.
      await prisma.mediaItem.updateMany({
        where: { s3Key: item.s3Key, id: { not: mediaId } },
        data: {
          viewsUsed: row.viewsUsed,
          status: becameExpired ? "EXPIRED" : "ACTIVE",
        },
      });
    }

    const rawToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
    await prisma.viewSession.create({
      data: {
        tokenHash: hashToken(rawToken),
        mediaItemId: mediaId,
        viewerId: session.user.id,
        expiresAt,
      },
    });
    newCookieHeader = `${COOKIE_NAME}=${rawToken}; HttpOnly; SameSite=Strict; Secure; Path=/api/media/${mediaId}; Max-Age=${SESSION_TTL_SECONDS}`;
  } else {
    // Seeking range request: must have a valid ViewSession cookie; does NOT increment viewsUsed.
    if (!validSession) {
      return errorResponse("View session expired or missing.", 403);
    }
  }

  try {
    const { client, bucket } = getStorage();
    const command = new GetObjectCommand({
      Bucket: bucket,
      Key: item.s3Key,
      ...(rangeHeader ? { Range: rangeHeader } : {}),
    });
    const s3Res = await client.send(command);
    if (!s3Res.Body) {
      return errorResponse("Media unavailable.", 404);
    }

    if (becameExpired) {
      // Schedule S3 deletion after this playback finishes streaming.
      const s3Key = item.s3Key;
      after(async () => {
        await deleteS3ObjectWithRetry(s3Key, 3);
      });
    }

    const status = rangeHeader && s3Res.ContentRange ? 206 : 200;
    const headers = buildStreamHeaders(
      item.contentType,
      s3Res.ContentLength,
      s3Res.ContentRange,
      newCookieHeader,
    );

    const webStream = s3Res.Body.transformToWebStream();
    return new Response(webStream, { status, headers });
  } catch (error) {
    console.error("Could not stream media object", error);
    return errorResponse("Media could not be loaded.", 404);
  }
}
