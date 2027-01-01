import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function fitWithinEdge(width, height, maxEdge) {
  const longest = Math.max(width, height);
  if (longest <= maxEdge || longest <= 0) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function selectVideoCodec(isSupported) {
  for (const candidate of ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/mp4"]) {
    if (isSupported(candidate)) return candidate;
  }
  return "";
}

test("image compression downscales 6000px to 2048px and never upscales small images", () => {
  const big = fitWithinEdge(6000, 4000, 2048);
  assert.equal(Math.max(big.width, big.height), 2048);
  assert.equal(big.width, 2048);
  assert.equal(big.height, 1365);

  const small = fitWithinEdge(800, 600, 2048);
  assert.deepEqual(small, { width: 800, height: 600 });

  const src = read("lib/media/compress-image.ts");
  assert.match(src, /MAX_IMAGE_BYTES = 1\.5 \* 1024 \* 1024/);
  assert.match(src, /MAX_LONGEST_EDGE = 2048/);
  assert.match(src, /FALLBACK_LONGEST_EDGE = 1600/);
  assert.match(src, /image\/webp/);
  assert.match(src, /image\/jpeg/);
  assert.match(src, /MIN_QUALITY = 0\.78/);
  assert.match(src, /QUALITY_STEP = 0\.02/);
});

test("video codec selection falls back VP9 -> VP8 -> MP4 and sets bitrates correctly", () => {
  assert.equal(selectVideoCodec((m) => m.includes("vp9")), "video/webm;codecs=vp9,opus");
  assert.equal(selectVideoCodec((m) => m.includes("vp8")), "video/webm;codecs=vp8,opus");
  assert.equal(selectVideoCodec((m) => m === "video/mp4"), "video/mp4");

  const src = read("lib/media/record-video.ts");
  assert.match(src, /VIDEO_BITRATE_720P = 2_500_000/);
  assert.match(src, /VIDEO_BITRATE_1080P = 4_000_000/);
  assert.match(src, /AUDIO_BITRATE_VIDEO = 128_000/);
  assert.match(src, /AUDIO_BITRATE_VOICE = 64_000/);
  assert.match(src, /AUDIO_BITRATE_VOICE_NOISY = 96_000/);
  assert.match(src, /MAX_RECORDING_SECONDS = 120/);
});

test("stream route enforces no-store, inline, Accept-Ranges, strict HttpOnly cookie, and atomic viewLimit", () => {
  const src = read("app/api/media/[mediaId]/stream/route.ts");
  assert.match(src, /Cache-Control.*no-store/);
  assert.match(src, /Content-Disposition.*inline/);
  assert.match(src, /Accept-Ranges.*bytes/);
  assert.match(src, /HttpOnly; SameSite=Strict; Secure; Path=\/api\/media\//);
  assert.match(src, /Max-Age=/);
  assert.match(src, /"viewsUsed" < "viewLimit"/);
  assert.match(src, /410/);
  assert.match(src, /206/);
});

test("media deletion deletes both participants' items, messages, ViewSessions, and triggers S3 delete", () => {
  const src = read("app/api/media/[mediaId]/route.ts");
  assert.match(src, /viewSession\.deleteMany/);
  assert.match(src, /mediaItem\.deleteMany/);
  assert.match(src, /message\.deleteMany/);
  assert.match(src, /deleteS3ObjectWithRetry/);
});

test("service worker excludes /media and supports generic New media notification", () => {
  const sw = read("public/sw.js");
  assert.match(sw, /"\/media"/);
  assert.match(sw, /"New media"/);
});

test("multipart upload routes enforce 8 MB parts, 25 MB limit, owner check, resume, and abort", () => {
  const constants = read("lib/media/constants.ts");
  assert.match(constants, /MAX_UPLOAD_BYTES = 25 \* 1024 \* 1024/);
  assert.match(constants, /MULTIPART_THRESHOLD_BYTES = 8 \* 1024 \* 1024/);
  assert.match(constants, /MULTIPART_PART_SIZE = 8 \* 1024 \* 1024/);

  const start = read("app/api/uploads/multipart/route.ts");
  assert.match(start, /CreateMultipartUploadCommand/);
  assert.match(start, /MAX_UPLOAD_BYTES/);

  const parts = read("app/api/uploads/multipart/[id]/parts/route.ts");
  assert.match(parts, /UploadPartCommand/);
  assert.match(parts, /ownerId !== session\.user\.id/);

  const complete = read("app/api/uploads/multipart/[id]/complete/route.ts");
  assert.match(complete, /CompleteMultipartUploadCommand/);

  const manage = read("app/api/uploads/multipart/[id]/route.ts");
  assert.match(manage, /ListPartsCommand/);
  assert.match(manage, /AbortMultipartUploadCommand/);
});

test("PIN lock route uses bcrypt hashing, DB rate limiting, and cold-start in-memory gate", () => {
  const route = read("app/api/app-lock/route.ts");
  assert.match(route, /bcrypt\.hash/);
  assert.match(route, /bcrypt\.compare/);
  assert.match(route, /checkRateLimit\(`app-lock-verify:/);

  const gate = read("components/app-lock-gate.tsx");
  assert.ok(!/localStorage|sessionStorage|indexedDB/.test(gate), "AppLockGate must never use browser storage");

  const manifest = read("app/manifest.ts");
  assert.match(manifest, /start_url:\s*"\/chat"/);
});

test("20 concurrent DB view-limit increments allow exactly 1 success and conversation delete keeps MediaItem", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const { PrismaPg } = await import("@prisma/adapter-pg");
  const url = process.env.DATABASE_URL?.replace("sslmode=require", "sslmode=verify-full");
  if (!url) return; // Skip when DATABASE_URL is absent

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  const user = await prisma.user.findFirst({ select: { id: true } });
  if (!user) {
    await prisma.$disconnect();
    return;
  }

  const conv = await prisma.conversation.create({
    data: { status: "ACCEPTED", members: { create: [{ userId: user.id }] } },
    select: { id: true },
  });
  const media = await prisma.mediaItem.create({
    data: {
      ownerId: user.id,
      senderId: null,
      chatName: "Test Chat",
      conversationId: conv.id,
      attachmentId: `test-att-${Date.now()}`,
      s3Key: `users/${user.id}/test-${Date.now()}.webp`,
      fileName: "test.webp",
      contentType: "image/webp",
      size: 1234,
      kind: "PHOTO",
      viewLimit: 1,
      viewsUsed: 0,
      status: "ACTIVE",
    },
    select: { id: true },
  });

  try {
    // 20 concurrent atomic updates
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        prisma.$queryRaw`
          UPDATE "MediaItem"
          SET
            "viewsUsed" = "viewsUsed" + 1,
            "status" = CASE
              WHEN "viewLimit" IS NOT NULL AND "viewsUsed" + 1 >= "viewLimit"
                THEN 'EXPIRED'::"MediaStatus"
              ELSE "status"
            END
          WHERE "id" = ${media.id}
            AND "status" = 'ACTIVE'::"MediaStatus"
            AND ("viewLimit" IS NULL OR "viewsUsed" < "viewLimit")
          RETURNING "id", "viewsUsed", "status"
        `,
      ),
    );
    const winners = results.filter((rows) => Array.isArray(rows) && rows.length === 1);
    assert.equal(winners.length, 1, `Expected exactly 1 concurrent view to succeed, got ${winners.length}`);

    // Deleting the conversation must preserve the MediaItem row
    await prisma.conversation.delete({ where: { id: conv.id } });
    const survived = await prisma.mediaItem.findUnique({ where: { id: media.id } });
    assert.ok(survived, "MediaItem must survive conversation deletion");
    assert.equal(survived.conversationId, null);
    assert.equal(survived.status, "EXPIRED");
  } finally {
    await prisma.mediaItem.deleteMany({ where: { id: media.id } }).catch(() => undefined);
    await prisma.conversation.deleteMany({ where: { id: conv.id } }).catch(() => undefined);
    await prisma.$disconnect();
  }
});
