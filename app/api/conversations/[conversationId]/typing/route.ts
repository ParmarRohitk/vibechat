import { auth } from "@/lib/auth";
import { isConversationMember } from "@/lib/conversations";
import { errorResponse } from "@/lib/http";
import { conversationChannel, getPusher } from "@/lib/realtime";

type RouteContext = { params: Promise<{ conversationId: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  const session = await auth();
  if (!session?.user?.id) return errorResponse("Sign in required.", 401);
  const { conversationId } = await params;
  if (!(await isConversationMember(conversationId, session.user.id))) {
    return errorResponse("Conversation not found.", 404);
  }
  try {
    await getPusher().trigger(conversationChannel(conversationId), "typing", {
      userId: session.user.id,
      name: session.user.name,
      typing: request.headers.get("x-typing") !== "false",
    });
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Could not send typing event", error);
    return errorResponse("Realtime is unavailable.", 503);
  }
}
