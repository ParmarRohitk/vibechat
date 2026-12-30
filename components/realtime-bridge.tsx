"use client";

import { useEffect, useRef } from "react";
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
  onMessageHidden?: (payload: Record<string, unknown>) => void;
  onAnalyticsUpdated?: () => void;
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
  onMessageHidden,
  onAnalyticsUpdated,
}: Props) {
  const pusherRef = useRef<Pusher | null>(null);
  const onEventRef = useRef(onEvent);
  const onOnlineChangeRef = useRef(onOnlineChange);
  const onNotificationRef = useRef(onNotification);
  const onRequestChangeRef = useRef(onRequestChange);
  const onCallSignalRef = useRef(onCallSignal);
  const onMessageHiddenRef = useRef(onMessageHidden);
  const onAnalyticsUpdatedRef = useRef(onAnalyticsUpdated);

  useEffect(() => {
    onEventRef.current = onEvent;
    onOnlineChangeRef.current = onOnlineChange;
    onNotificationRef.current = onNotification;
    onRequestChangeRef.current = onRequestChange;
    onCallSignalRef.current = onCallSignal;
    onMessageHiddenRef.current = onMessageHidden;
    onAnalyticsUpdatedRef.current = onAnalyticsUpdated;
  });

  // Persistent user-level Pusher connection (never drops when switching chats)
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
    pusherRef.current = pusher;

    const userChannel = pusher.subscribe(`private-user-${userId}`);
    userChannel.bind("notification:new", () => onNotificationRef.current());
    userChannel.bind("request:new", () => onRequestChangeRef.current());
    userChannel.bind("request:updated", () => onRequestChangeRef.current());
    userChannel.bind("call:signal", (payload: Record<string, unknown>) => {
      onCallSignalRef.current?.(payload);
    });
    userChannel.bind("message:hidden", (payload: Record<string, unknown>) => {
      onMessageHiddenRef.current?.(payload);
    });
    userChannel.bind("analytics:updated", () => {
      onAnalyticsUpdatedRef.current?.();
    });

    return () => {
      userChannel.unbind_all();
      pusher.unsubscribe(`private-user-${userId}`);
      pusher.disconnect();
      pusherRef.current = null;
    };
  }, [userId]);

  // Conversation-specific subscriptions on the shared Pusher connection
  useEffect(() => {
    const pusher = pusherRef.current;
    if (!pusher || !conversationId) {
      onOnlineChangeRef.current([]);
      return;
    }

    const conversation = pusher.subscribe(`private-conversation-${conversationId}`);
    for (const event of events) {
      conversation.bind(event, (payload: Record<string, unknown>) => {
        onEventRef.current(event, payload);
      });
    }

    const presence = pusher.subscribe(`presence-conversation-${conversationId}`);
    presence.bind("pusher:subscription_succeeded", (members: Members) => {
      const online: string[] = [];
      members.each((member: { id: string }) => {
        if (member.id !== userId) online.push(member.id);
      });
      onOnlineChangeRef.current(online);
    });
    presence.bind("pusher:member_added", (member: { id: string }) => {
      if (member.id !== userId) {
        onOnlineChangeRef.current((users) => (users.includes(member.id) ? users : [...users, member.id]));
      }
    });
    presence.bind("pusher:member_removed", (member: { id: string }) => {
      onOnlineChangeRef.current((users) => users.filter((id) => id !== member.id));
    });

    return () => {
      conversation.unbind_all();
      presence.unbind_all();
      pusher.unsubscribe(`private-conversation-${conversationId}`);
      pusher.unsubscribe(`presence-conversation-${conversationId}`);
      onOnlineChangeRef.current([]);
    };
  }, [conversationId, userId]);

  return null;
}
