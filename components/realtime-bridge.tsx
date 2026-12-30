"use client";

import { useEffect } from "react";
import Pusher, { type Members } from "pusher-js";
import type { Dispatch, SetStateAction } from "react";

type Props = {
  conversationId: string | null;
  userId: string;
  onEvent: (event: string, payload: Record<string, unknown>) => void;
  onOnlineChange: Dispatch<SetStateAction<string[]>>;
  onNotification: () => void;
  onRequestChange: () => void;
  onCallSignal?: (payload: Record<string, unknown>) => void;
};

const events = [
  "message:new",
  "message:updated",
  "message:deleted",
  "messages:purged",
  "conversation:deleted",
  "conversation:settings",
  "receipt:read",
  "receipt:delivered",
  "typing",
  "reaction:changed",
];

export default function RealtimeBridge({
  conversationId,
  userId,
  onEvent,
  onOnlineChange,
  onNotification,
  onRequestChange,
  onCallSignal,
}: Props) {
  useEffect(() => {
    const key = process.env.NEXT_PUBLIC_PUSHER_KEY;
    const cluster = process.env.NEXT_PUBLIC_PUSHER_CLUSTER;
    if (!key || !cluster) return;

    const pusher = new Pusher(key, {
      cluster,
      channelAuthorization: {
        endpoint: "/api/pusher/auth",
        transport: "ajax",
      },
    });
    const conversation = conversationId ? pusher.subscribe(`private-conversation-${conversationId}`) : null;
    if (conversation) {
      for (const event of events) conversation.bind(event, (payload: Record<string, unknown>) => onEvent(event, payload));
    }

    const presence = conversationId ? pusher.subscribe(`presence-conversation-${conversationId}`) : null;
    if (presence) {
      presence.bind("pusher:subscription_succeeded", (members: Members) => {
        const online: string[] = [];
        members.each((member: { id: string }) => {
          if (member.id !== userId) online.push(member.id);
        });
        onOnlineChange(online);
      });
      presence.bind("pusher:member_added", (member: { id: string }) => {
        if (member.id !== userId) onOnlineChange((users) => users.includes(member.id) ? users : [...users, member.id]);
      });
      presence.bind("pusher:member_removed", (member: { id: string }) => {
        onOnlineChange((users) => users.filter((id) => id !== member.id));
      });
    }

    const notifications = pusher.subscribe(`private-user-${userId}`);
    notifications.bind("notification:new", onNotification);
    notifications.bind("request:new", onRequestChange);
    notifications.bind("request:updated", onRequestChange);
    if (onCallSignal) {
      notifications.bind("call:signal", onCallSignal);
    }

    return () => {
      if (conversation) {
        for (const event of events) conversation.unbind(event);
        conversation.unbind_all();
      }
      if (presence) presence.unbind_all();
      notifications.unbind_all();
      if (conversationId) {
        pusher.unsubscribe(`private-conversation-${conversationId}`);
        pusher.unsubscribe(`presence-conversation-${conversationId}`);
      }
      pusher.unsubscribe(`private-user-${userId}`);
      pusher.disconnect();
      onOnlineChange([]);
    };
  }, [conversationId, onCallSignal, onEvent, onNotification, onOnlineChange, onRequestChange, userId]);

  return null;
}
