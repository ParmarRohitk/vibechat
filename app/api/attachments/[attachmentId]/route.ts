import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { auth } from "@/lib/auth";
import { isConversationMember } from "@/lib/conversations";
import { errorResponse } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { getStorage } from "@/lib/storage";

type RouteContext = { params: Promise<{ attachmentId: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { attachmentId } = await params;
  const attachment = await prisma.attachment.findUnique({
    where: { id: attachmentId },
    select: {
      storageKey: true,
      fileName: true,
      contentType: true,
      message: { select: { conversationId: true, deletedAt: true } },
    },
  });
  if (
    !attachment ||
    attachment.message.deletedAt ||
    !(await isConversationMember(attachment.message.conversationId, session.user.id))
  ) {
    return errorResponse("File not found.", 404);
  }
  try {
    const { client, bucket } = getStorage();
    const url = await getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: bucket,
        Key: attachment.storageKey,
        ResponseContentDisposition: `attachment; filename="${attachment.fileName.replace(/["\\\r\n]/g, "_")}"`,
        ResponseContentType: attachment.contentType,
      }),
      { expiresIn: 60 },
    );
    return Response.redirect(url, 302);
  } catch (error) {
    console.error("Could not create attachment download URL", error);
    return errorResponse("File downloads are currently unavailable.", 503);
  }
}
