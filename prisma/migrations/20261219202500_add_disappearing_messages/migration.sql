-- CreateEnum
CREATE TYPE "DisappearMode" AS ENUM ('OFF', 'AFTER_SEEN', 'TIMER');

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "disappearMode" "DisappearMode" NOT NULL DEFAULT 'OFF',
ADD COLUMN     "disappearSeconds" INTEGER;

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "expiresAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Message_expiresAt_idx" ON "Message"("expiresAt");
