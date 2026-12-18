-- CreateEnum
CREATE TYPE "ConversationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "requestedById" TEXT,
ADD COLUMN     "status" "ConversationStatus" NOT NULL DEFAULT 'ACCEPTED';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "username" TEXT;

-- CreateIndex
CREATE INDEX "Conversation_status_updatedAt_idx" ON "Conversation"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
