-- AlterTable
ALTER TABLE "MediaItem" ADD COLUMN "bookmarkedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "MediaItem_ownerId_bookmarkedAt_idx" ON "MediaItem"("ownerId", "bookmarkedAt");
