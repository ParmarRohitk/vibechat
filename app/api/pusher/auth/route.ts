import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { errorResponse } from "@/lib/http";
import { getPusher } from "@/lib/realtime";

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);

  const form = await request.formData();
  const socketId = form.get("socket_id");
  const channelName = form.get("channel_name");
  if (typeof socketId !== "string" || typeof channelName !== "string") {
    return errorResponse("Invalid realtime channel request.");
  }

  const privateUserChannel = `private-user-${session.user.id}`;
  if (channelName !== privateUserChannel) {
    const match = /^(?:private|presence)-conversation-([a-zA-Z0-9_-]+)$/.exec(channelName);
    if (!match) return errorResponse("Unknown realtime channel.", 403);
    const member = await prisma.conversationMember.findUnique({
      where: {
        userId_conversationId: { userId: session.user.id, conversationId: match[1] },
      },
      select: { id: true },
    });
    if (!member) return errorResponse("You are not a member of this conversation.", 403);
    if (channelName.startsWith("presence-")) {
      try {
        return Response.json(
          getPusher().authorizeChannel(socketId, channelName, {
            user_id: session.user.id,
            user_info: { name: session.user.name ?? "VibeChat member" },
          }),
        );
      } catch (error) {
        console.error("Could not authorize presence channel", error);
        return errorResponse("Realtime is unavailable.", 503);
      }
    }
  }

  try {
    return Response.json(getPusher().authorizeChannel(socketId, channelName));
  } catch (error) {
    console.error("Could not authorize realtime channel", error);
    return errorResponse("Realtime is unavailable.", 503);
  }
}
