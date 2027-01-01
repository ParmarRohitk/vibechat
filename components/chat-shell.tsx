"use client";

import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Bell,
  BellRing,
  Bookmark,
  Camera,
  Check,
  CheckCheck,
  Clock,
  Download,
  FileText,
  ImagePlus,
  LoaderCircle,
  LogOut,
  MessageCircle,
  Mic,
  MoreHorizontal,
  Paperclip,
  Phone,
  Plus,
  Search,
  Send,
  Settings,
  Share2,
  Smile,
  Smartphone,
  Trash2,
  UserPlus,
  Video,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import { ChangeEvent, FormEvent, KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EmojiGifStickerPicker } from "./emoji-gif-sticker-picker";
import { InviteFriendModal } from "./invite-friend-modal";
import { CallOverlay, type CallState } from "./call-overlay";
import { AnalyticsModal } from "./analytics-modal";
import { MediaRecorderModal } from "./media-recorder-modal";
import { CameraFilterModal, type ViewLimitOption } from "./camera-filter-modal";
import { MediaGridPanel } from "./media-grid-panel";
import { ProtectedMediaViewer, type ProtectedMediaMeta } from "./protected-media-viewer";
import { ConfirmDialog } from "./confirm-dialog";
import { compressImage } from "@/lib/media/compress-image";
import { uploadFileSmart } from "@/lib/media/upload-client";
import {
  formatGifToken,
  formatStickerToken,
  getMediaPreviewLabel,
  parseMediaToken,
  type GifItem,
  type StickerItem,
} from "@/lib/media-picker";

const DELETION_REASONS = [
  "Privacy or security concerns",
  "Not using VibeChat anymore",
  "Created a duplicate account",
  "Too many notifications or messages",
  "Switching to another account",
  "Other reason",
] as const;

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const RealtimeBridge = dynamic(() => import("./realtime-bridge"), { ssr: false });

type User = {
  id: string;
  name: string | null;
  username?: string | null;
  email?: string | null;
  bio?: string | null;
  image?: string | null;
  lastSeenAt?: string | null;
  conversationId?: string | null;
  status?: "PENDING" | "ACCEPTED" | "DECLINED" | null;
  requestedById?: string | null;
};
type Attachment = {
  id: string;
  fileName: string;
  contentType: string;
  size: number;
  mediaItem?: ProtectedMediaMeta | null;
};
type Reaction = { id: string; emoji: string; userId: string };
type Receipt = { userId: string; deliveredAt: string | null; readAt: string | null };
type Message = {
  id: string;
  conversationId: string;
  body: string;
  senderId: string;
  sender: User;
  createdAt: string;
  editedAt?: string | null;
  deletedAt?: string | null;
  expiresAt?: string | null;
  replyTo?: { id: string; body: string; sender: { name: string | null } } | null;
  attachments: Attachment[];
  reactions: Reaction[];
  receipts: Receipt[];
  pending?: boolean;
};
type Conversation = {
  id: string;
  status: "PENDING" | "ACCEPTED" | "DECLINED";
  requestedById: string | null;
  disappearMode?: "OFF" | "AFTER_SEEN" | "TIMER";
  disappearSeconds?: number | null;
  updatedAt: string;
  member: User | null;
  lastMessage: { id: string; body: string; senderId: string; senderName: string | null; createdAt: string; attachments: { id: string; fileName: string }[] } | null;
  unreadCount: number;
  blockedByMe: boolean;
  blockedMe: boolean;
};
type NotificationItem = {
  id: string;
  type: string;
  payload: { conversationId?: string; username?: string };
  createdAt: string;
  readAt: string | null;
  actor: { name: string | null; username?: string | null; image: string | null } | null;
};
type Props = { user: { id: string; name: string; username: string | null; email: string; image: string | null } };

let optimisticSeq = 0;
let callSeq = 0;

function buildIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
  ];
  const turnUrl = process.env.NEXT_PUBLIC_TURN_URL?.trim();
  if (turnUrl) {
    servers.push({
      urls: turnUrl,
      username: process.env.NEXT_PUBLIC_TURN_USERNAME?.trim() || undefined,
      credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL?.trim() || undefined,
    });
  }
  return servers;
}

async function acquireCallMedia(callType: "voice" | "video"): Promise<MediaStream> {
  const audioConstraints: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: 1,
    sampleRate: 48000,
  };
  if (callType === "voice") {
    return navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: {
        width: { ideal: 720, max: 1080 },
        height: { ideal: 1280, max: 1920 },
        frameRate: { ideal: 30, max: 30 },
        facingMode: "user",
      },
    });
  } catch {
    return navigator.mediaDevices.getUserMedia({ audio: true, video: true });
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? "Something went wrong. Please try again.");
  return result as T;
}

function initials(name?: string | null) {
  return (name || "?")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function formatTime(date: string) {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(date));
}

function formatDay(date: string) {
  const value = new Date(date);
  const today = new Date();
  if (value.toDateString() === today.toDateString()) return "Today";
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (value.toDateString() === yesterday.toDateString()) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(value);
}

export function ChatShell({ user: initialUser }: Props) {
  const [user, setUser] = useState(initialUser);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [messagesConversationId, setMessagesConversationId] = useState("");
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [searchResults, setSearchResults] = useState<{ key: string; messages: Message[] } | null>(null);
  const [loadingChats, setLoadingChats] = useState(true);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [messageSearch, setMessageSearch] = useState("");
  const [typing, setTyping] = useState("");
  const [online, setOnline] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [messageError, setMessageError] = useState<{ conversationId: string; message: string } | null>(null);
  const [modal, setModal] = useState<"new" | "profile" | "notifications" | "settings" | "shared-profile" | "delete-account" | "invite" | "analytics" | "voice-recorder" | "video-recorder" | "camera-filter" | null>(null);
  const [analyticsRefreshKey, setAnalyticsRefreshKey] = useState(0);
  const [mediaRefreshKey, setMediaRefreshKey] = useState(0);
  const [mediaInitialView, setMediaInitialView] = useState<"all" | "bookmarked">("all");
  const [recorderBusy, setRecorderBusy] = useState(false);
  const [viewingMedia, setViewingMedia] = useState<ProtectedMediaMeta | null>(null);
  const [appLockEnabled, setAppLockEnabled] = useState(false);
  const [appLockPin, setAppLockPin] = useState("");
  const [appLockBusy, setAppLockBusy] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [settingsMode, setSettingsMode] = useState<"OFF" | "AFTER_SEEN" | "TIMER">("OFF");
  const [settingsSeconds, setSettingsSeconds] = useState<number>(60);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [sharedProfile, setSharedProfile] = useState<User | null>(null);
  const [sharedProfileLoading, setSharedProfileLoading] = useState(false);
  const [deletionReason, setDeletionReason] = useState<string>(DELETION_REASONS[0]);
  const [deletionMessage, setDeletionMessage] = useState("");
  const [deletionBusy, setDeletionBusy] = useState(false);
  const [callState, setCallState] = useState<CallState | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [callElapsed, setCallElapsed] = useState(0);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const callRef = useRef<CallState | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | "unsupported">("unsupported");
  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);
  const [newQuery, setNewQuery] = useState("");
  const [users, setUsers] = useState<User[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [sendingRequestTo, setSendingRequestTo] = useState("");
  const [reply, setReply] = useState<Message | null>(null);
  const [editing, setEditing] = useState("");
  const [editDraft, setEditDraft] = useState("");
  const [messageMenu, setMessageMenu] = useState("");
  const [chatMenu, setChatMenu] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [themeMode, setThemeMode] = useState<"system" | "light" | "dark">("system");
  const [dark, setDark] = useState(false);
  const [mobileChat, setMobileChat] = useState(false);
  const [toast, setToast] = useState("");
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [profileName, setProfileName] = useState(initialUser.name);
  const [profileUsername, setProfileUsername] = useState(initialUser.username ?? "");
  const [profileBio, setProfileBio] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<"chats" | "requests" | "media">("chats");
  const [requestBusyId, setRequestBusyId] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const messageScrollRef = useRef<HTMLDivElement>(null);
  const preserveScroll = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentAt = useRef(0);
  const acceptedConversations = useMemo(
    () => conversations.filter((conversation) => conversation.status === "ACCEPTED"),
    [conversations],
  );
  const requestConversations = useMemo(
    () =>
      conversations.filter(
        (conversation) =>
          conversation.status === "PENDING" ||
          (conversation.status === "DECLINED" && conversation.requestedById === user.id),
      ),
    [conversations, user.id],
  );
  const incomingRequestCount = useMemo(
    () =>
      conversations.filter(
        (conversation) => conversation.status === "PENDING" && conversation.requestedById !== user.id,
      ).length,
    [conversations, user.id],
  );
  const visibleSidebarItems = sidebarTab === "chats" ? acceptedConversations : requestConversations;
  const active = conversations.find((conversation) => conversation.id === activeId) ?? null;
  const partner = active?.member ?? null;
  const activeApproved = active?.status === "ACCEPTED";
  const loadingMessages = Boolean(activeId && activeApproved && messagesConversationId !== activeId);

  const refreshConversations = useCallback(async (query = "") => {
    const data = await requestJson<{ conversations: Conversation[] }>(
      `/api/conversations${query ? `?search=${encodeURIComponent(query)}` : ""}`,
    );
    setConversations(data.conversations);
    setActiveId((current) =>
      current && data.conversations.some((conversation) => conversation.id === current)
        ? current
        : data.conversations.find((conversation) => conversation.status === "ACCEPTED")?.id ??
        data.conversations[0]?.id ??
        "",
    );
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = (mode: "system" | "light" | "dark") => {
      const resolvedDark = mode === "dark" || (mode === "system" && mq.matches);
      setDark(resolvedDark);
      const root = document.documentElement;
      root.classList.toggle("theme-dark", resolvedDark);
      root.classList.toggle("theme-light", !resolvedDark);
      root.style.colorScheme = resolvedDark ? "dark" : "light";
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", resolvedDark ? "#171a22" : "#6375dc");
    };
    apply(themeMode);
    const onSchemeChange = () => {
      if (themeMode === "system") apply("system");
    };
    mq.addEventListener("change", onSchemeChange);
    return () => mq.removeEventListener("change", onSchemeChange);
  }, [themeMode]);

  useEffect(() => {
    let activeEffect = true;
    const themeFrame = requestAnimationFrame(() => {
      const saved = window.localStorage.getItem("vibe-theme");
      if (saved === "light" || saved === "dark" || saved === "system") {
        setThemeMode(saved);
      } else {
        setThemeMode("system");
      }
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        Boolean((window.navigator as { standalone?: boolean }).standalone);
      setIsInstalled(standalone);
      const ua = window.navigator.userAgent;
      setIsIos(/iPad|iPhone|iPod/.test(ua) && !(window as unknown as { MSStream?: unknown }).MSStream);
      if ("Notification" in window) {
        setNotificationPermission(window.Notification.permission);
      }
      const params = new URLSearchParams(window.location.search);
      if (params.get("tab") === "requests") setSidebarTab("requests");
      if (params.get("action") === "new") setModal("new");
      const profileParam = params.get("profile")?.trim().replace(/^@+/, "").toLowerCase();
      if (profileParam && profileParam.length >= 3) {
        if (initialUser.username && profileParam === initialUser.username.toLowerCase()) {
          setProfileName(initialUser.name);
          setProfileUsername(initialUser.username);
          setModal("profile");
        } else {
          setSharedProfileLoading(true);
          setSharedProfile(null);
          setModal("shared-profile");
          requestJson<{ users: User[] }>(`/api/users/search?q=${encodeURIComponent(profileParam)}`)
            .then(({ users: found }) => {
              setSharedProfile(found[0] ?? null);
            })
            .catch(() => {
              setSharedProfile(null);
            })
            .finally(() => {
              setSharedProfileLoading(false);
            });
        }
        window.history.replaceState({}, "", "/chat");
      }
    });

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then((reg) => {
          swRegRef.current = reg;
        })
        .catch(() => undefined);
    }

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
      setShowIosGuide(false);
      showToast("VibeChat installed on your device!");
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);

    requestJson<{ conversations: Conversation[] }>("/api/conversations")
      .then(({ conversations: loaded }) => {
        if (!activeEffect) return;
        setConversations(loaded);
        setActiveId(
          loaded.find((conversation) => conversation.status === "ACCEPTED")?.id ??
          loaded[0]?.id ??
          "",
        );
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load conversations."))
      .finally(() => activeEffect && setLoadingChats(false));
    requestJson<{ unreadCount: number }>("/api/notifications")
      .then(({ unreadCount }) => activeEffect && setUnreadNotifications(unreadCount))
      .catch((cause: unknown) => activeEffect && setError(cause instanceof Error ? cause.message : "Could not load notifications."));
    return () => {
      activeEffect = false;
      cancelAnimationFrame(themeFrame);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, [initialUser.name, initialUser.username]);

  useEffect(() => {
    if (!activeId || !activeApproved) return;
    let cancelled = false;
    requestJson<{ messages: Message[]; hasMore: boolean }>(`/api/conversations/${activeId}/messages`)
      .then(({ messages: loaded, hasMore }) => {
        if (!cancelled) {
          setMessages(loaded);
          setMessagesConversationId(activeId);
          setHasMoreMessages(hasMore);
          setMessageError(null);
          void requestJson(`/api/conversations/${activeId}/read`, { method: "POST" }).catch(() => undefined);
          setConversations((items) => items.map((item) => item.id === activeId ? { ...item, unreadCount: 0 } : item));
        }
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setMessages([]);
        setMessagesConversationId(activeId);
        setMessageError({
          conversationId: activeId,
          message: cause instanceof Error ? cause.message : "Could not load messages.",
        });
      });
    return () => { cancelled = true; };
  }, [activeApproved, activeId]);

  useEffect(() => {
    if (preserveScroll.current) {
      preserveScroll.current = false;
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, typing, activeId]);

  useEffect(() => {
    const cleaned = newQuery.trim().replace(/^@+/, "");
    if (cleaned.length < 3) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearchingUsers(true);
      requestJson<{ users: User[] }>(`/api/users/search?q=${encodeURIComponent(newQuery)}`)
        .then(({ users: results }) => {
          if (!cancelled) setUsers(results);
        })
        .catch((cause: unknown) => {
          if (!cancelled) setError(cause instanceof Error ? cause.message : "User search failed.");
        })
        .finally(() => {
          if (!cancelled) setSearchingUsers(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [newQuery]);

  const messageSearchKey = `${activeId}:${messageSearch.trim().toLowerCase()}`;
  useEffect(() => {
    if (!activeId || !messageSearch.trim()) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      requestJson<{ messages: Message[] }>(
        `/api/conversations/${activeId}/messages?search=${encodeURIComponent(messageSearch.trim())}`,
      )
        .then(({ messages: results }) => {
          if (!cancelled) setSearchResults({ key: messageSearchKey, messages: results });
        })
        .catch((cause: unknown) => {
          if (cancelled) return;
          setSearchResults({ key: messageSearchKey, messages: [] });
          setError(cause instanceof Error ? cause.message : "Message search failed.");
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeId, messageSearch, messageSearchKey]);

  const showPushNotification = useCallback((conversationId?: string, tag = "vibechat-msg") => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (window.Notification.permission !== "granted") return;
    const safeTag = conversationId ? `msg-${conversationId}` : tag;
    const reg = swRegRef.current;
    if (reg && "showNotification" in reg) {
      void reg.showNotification("VibeChat", {
        body: "New message",
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: safeTag,
        data: { url: "/chat", conversationId },
      } as NotificationOptions).catch(() => undefined);
    } else {
      try {
        new window.Notification("VibeChat", {
          body: "New message",
          icon: "/icon-192.png",
          tag: safeTag,
        });
      } catch {
        // Ignore browser notification restrictions
      }
    }
  }, []);

  const handleRealtimeEvent = useCallback((event: string, payload: Record<string, unknown>) => {
    if (event === "message:new") {
      const incoming = payload as unknown as Message;
      if (incoming.senderId === user.id) return;
      setMessages((items) => items.some((item) => item.id === incoming.id) ? items : [...items, incoming]);
      if (incoming.conversationId === activeId) {
        void requestJson(`/api/conversations/${incoming.conversationId}/read`, { method: "POST" }).catch(() => undefined);
      }
      if (document.hidden || incoming.conversationId !== activeId) {
        showPushNotification(incoming.conversationId);
      }
      setConversations((items) => items.map((item) => item.id === incoming.conversationId
        ? {
          ...item,
          lastMessage: { id: incoming.id, body: incoming.body, senderId: incoming.senderId, senderName: incoming.sender.name ?? "Someone", createdAt: incoming.createdAt, attachments: incoming.attachments.map(({ id, fileName }) => ({ id, fileName })) },
          unreadCount: item.id === activeId ? 0 : item.unreadCount + 1,
        }
        : item));
    } else if (event === "conversation:deleted") {
      if (payload.conversationId === activeId) {
        setMessages([]);
        setMessagesConversationId("");
        setActiveId("");
        setMobileChat(false);
        void refreshConversations();
      }
    } else if (event === "message:updated") {
      const updated = payload as unknown as Message;
      setMessages((items) => items.map((item) => item.id === updated.id ? { ...item, ...updated } : item));
    } else if (event === "message:deleted") {
      setMessages((items) => items.filter((item) => item.id !== payload.id));
    } else if (event === "messages:purged") {
      const ids = Array.isArray(payload.messageIds) ? (payload.messageIds as string[]) : [];
      if (ids.length) {
        const idSet = new Set(ids);
        setMessages((items) => items.filter((item) => !idSet.has(item.id)));
        void refreshConversations();
      }
    } else if (event === "conversation:settings") {
      const convId = String(payload.conversationId ?? "");
      const mode = payload.disappearMode as "OFF" | "AFTER_SEEN" | "TIMER";
      const seconds = typeof payload.disappearSeconds === "number" ? payload.disappearSeconds : null;
      if (convId && mode) {
        setConversations((items) =>
          items.map((item) =>
            item.id === convId
              ? { ...item, disappearMode: mode, disappearSeconds: seconds }
              : item,
          ),
        );
      }
    } else if (event === "receipt:read" || event === "receipt:delivered") {
      const receipt = payload as { userId: string; readAt?: string; deliveredAt?: string; messageIds?: string[] };
      setMessages((items) => items.map((item) => {
        if (item.senderId !== user.id) return item;
        const already = item.receipts.find((entry) => entry.userId === receipt.userId);
        if (receipt.messageIds && !receipt.messageIds.includes(item.id)) return item;
        const updated: Receipt = {
          userId: receipt.userId,
          deliveredAt: receipt.deliveredAt ?? already?.deliveredAt ?? null,
          readAt: receipt.readAt ?? already?.readAt ?? null,
        };
        return { ...item, receipts: [...item.receipts.filter((entry) => entry.userId !== receipt.userId), updated] };
      }));
    } else if (event === "typing") {
      if (payload.userId === user.id) return;
      setTyping(payload.typing ? String(payload.name ?? "Someone") : "");
      if (payload.typing) {
        if (typingTimer.current) clearTimeout(typingTimer.current);
        typingTimer.current = setTimeout(() => setTyping(""), 2500);
      }
    } else if (event === "reaction:changed") {
      const reaction = payload as { messageId: string; userId: string; emoji: string; added: boolean };
      setMessages((items) => items.map((item) => {
        if (item.id !== reaction.messageId) return item;
        const matches = item.reactions.find((entry) => entry.userId === reaction.userId && entry.emoji === reaction.emoji);
        if (reaction.added && !matches) return { ...item, reactions: [...item.reactions, { id: `${reaction.messageId}-${reaction.userId}-${reaction.emoji}`, userId: reaction.userId, emoji: reaction.emoji }] };
        return { ...item, reactions: item.reactions.filter((entry) => !(entry.userId === reaction.userId && entry.emoji === reaction.emoji)) };
      }));
    }
  }, [activeId, refreshConversations, showPushNotification, user.id]);

  const handleNotification = useCallback(() => {
    setUnreadNotifications((count) => count + 1);
    if (document.hidden) {
      showPushNotification(undefined, "vibechat-notif");
    }
    void refreshConversations();
  }, [refreshConversations, showPushNotification]);

  const handleRequestChange = useCallback(() => {
    void refreshConversations();
  }, [refreshConversations]);

  const handleMessageHidden = useCallback((payload: Record<string, unknown>) => {
    const hiddenId = String(payload.messageId ?? "");
    if (!hiddenId) return;
    setMessages((items) => items.filter((item) => item.id !== hiddenId));
    void refreshConversations();
  }, [refreshConversations]);

  const handleAnalyticsUpdated = useCallback(() => {
    setAnalyticsRefreshKey((n) => n + 1);
  }, []);

  useEffect(() => {
    callRef.current = callState;
  }, [callState]);

  useEffect(() => {
    if (callState?.status !== "connected") {
      return;
    }
    const timer = setInterval(() => {
      setCallElapsed((sec) => sec + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [callState?.status]);

  const cleanupCall = useCallback(() => {
    if (peerRef.current) {
      peerRef.current.onicecandidate = null;
      peerRef.current.ontrack = null;
      peerRef.current.onconnectionstatechange = null;
      peerRef.current.close();
      peerRef.current = null;
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    pendingCandidatesRef.current = [];
    callRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setMicMuted(false);
    setCameraOff(false);
    setCallElapsed(0);
    setCallState(null);
  }, []);

  useEffect(() => () => cleanupCall(), [cleanupCall]);

  const sendCallSignal = useCallback(
    async (
      conversationId: string,
      payload: {
        callId: string;
        type: "offer" | "answer" | "ice" | "reject" | "end" | "busy";
        callType?: "voice" | "video";
        sdp?: RTCSessionDescriptionInit;
        candidate?: RTCIceCandidateInit;
      },
    ) => {
      const response = await fetch(`/api/conversations/${conversationId}/call`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error ?? "Call signaling failed.");
      }
    },
    [],
  );

  const createPeerConnection = useCallback(
    (conversationId: string, callId: string, callType: "voice" | "video") => {
      const pc = new RTCPeerConnection({
        iceServers: buildIceServers(),
        iceCandidatePoolSize: 4,
        bundlePolicy: "max-bundle",
      });
      const remote = new MediaStream();

      pc.ontrack = (event) => {
        const incomingTracks = event.streams[0]?.getTracks() ?? [event.track];
        let added = false;
        for (const track of incomingTracks) {
          if (!remote.getTracks().some((existing) => existing.id === track.id)) {
            remote.addTrack(track);
            added = true;
          }
        }
        if (added) {
          setRemoteStream(new MediaStream(remote.getTracks()));
        }
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        void sendCallSignal(conversationId, {
          callId,
          type: "ice",
          callType,
          candidate: event.candidate.toJSON(),
        }).catch(() => undefined);
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          setCallState((prev) =>
            prev && prev.callId === callId ? { ...prev, status: "connected" } : prev,
          );
        } else if (pc.connectionState === "disconnected") {
          setCallState((prev) =>
            prev && prev.callId === callId ? { ...prev, status: "reconnecting" } : prev,
          );
        } else if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          if (callRef.current?.callId === callId) {
            cleanupCall();
            showToast("Call connection lost.");
          }
        }
      };

      peerRef.current = pc;
      return pc;
    },
    [cleanupCall, sendCallSignal],
  );

  const drainPendingCandidates = useCallback(async (pc: RTCPeerConnection) => {
    const queued = pendingCandidatesRef.current.splice(0);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale ICE candidates
      }
    }
  }, []);

  async function startCall(callType: "voice" | "video") {
    if (!activeId || !partner || !activeApproved || active?.blockedByMe || active?.blockedMe) return;
    if (callRef.current) {
      showToast("You are already in a call.");
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Voice and video calling require a modern browser over HTTPS or localhost.");
      return;
    }
    setError("");
    const callId = `call_${++callSeq}_${Date.now()}`;
    let stream: MediaStream;
    try {
      stream = await acquireCallMedia(callType);
    } catch {
      setError(
        callType === "video"
          ? "Camera or microphone permission was denied."
          : "Microphone permission was denied.",
      );
      return;
    }

    localStreamRef.current = stream;
    setLocalStream(stream);
    setMicMuted(false);
    setCameraOff(false);
    setCallElapsed(0);

    const nextState: CallState = {
      callId,
      conversationId: activeId,
      callType,
      status: "outgoing",
      partner: {
        id: partner.id,
        name: partner.name,
        username: partner.username,
        image: partner.image,
      },
    };
    callRef.current = nextState;
    setCallState(nextState);

    try {
      const pc = createPeerConnection(activeId, callId, callType);
      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await sendCallSignal(activeId, {
        callId,
        type: "offer",
        callType,
        sdp: { type: offer.type, sdp: offer.sdp },
      });
    } catch {
      cleanupCall();
      setError("Could not start the call. Please try again.");
    }
  }

  async function acceptIncomingCall() {
    const incoming = callRef.current;
    if (!incoming || incoming.status !== "incoming" || !incoming.offerSdp) return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Calling requires HTTPS or localhost.");
      return;
    }

    let stream: MediaStream;
    try {
      stream = await acquireCallMedia(incoming.callType);
    } catch {
      setError(
        incoming.callType === "video"
          ? "Camera or microphone permission was denied."
          : "Microphone permission was denied.",
      );
      return;
    }

    localStreamRef.current = stream;
    setLocalStream(stream);
    setMicMuted(false);
    setCameraOff(false);
    setCallElapsed(0);

    const connecting: CallState = { ...incoming, status: "connecting" };
    callRef.current = connecting;
    setCallState(connecting);

    try {
      const pc = createPeerConnection(incoming.conversationId, incoming.callId, incoming.callType);
      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }
      await pc.setRemoteDescription(new RTCSessionDescription(incoming.offerSdp));
      await drainPendingCandidates(pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await sendCallSignal(incoming.conversationId, {
        callId: incoming.callId,
        type: "answer",
        callType: incoming.callType,
        sdp: { type: answer.type, sdp: answer.sdp },
      });
      setCallState((prev) => (prev && prev.callId === incoming.callId ? { ...prev, status: "connected" } : prev));
    } catch {
      cleanupCall();
      setError("Could not answer the call.");
    }
  }

  function rejectIncomingCall() {
    const incoming = callRef.current;
    if (incoming) {
      void sendCallSignal(incoming.conversationId, {
        callId: incoming.callId,
        type: "reject",
        callType: incoming.callType,
      }).catch(() => undefined);
    }
    cleanupCall();
  }

  function hangupCall() {
    const current = callRef.current;
    if (current) {
      void sendCallSignal(current.conversationId, {
        callId: current.callId,
        type: "end",
        callType: current.callType,
      }).catch(() => undefined);
    }
    cleanupCall();
  }

  function toggleMic() {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !micMuted;
    for (const track of stream.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    setMicMuted(nextMuted);
  }

  function toggleCamera() {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextOff = !cameraOff;
    for (const track of stream.getVideoTracks()) {
      track.enabled = !nextOff;
    }
    setCameraOff(nextOff);
  }

  const handleCallSignal = useCallback(
    (payload: Record<string, unknown>) => {
      const type = String(payload.type ?? "");
      const callId = String(payload.callId ?? "");
      const conversationId = String(payload.conversationId ?? "");
      const callType = payload.callType === "video" ? "video" : "voice";
      const from = payload.from as CallState["partner"] | undefined;
      if (!callId || !conversationId) return;

      if (type === "offer") {
        if (callRef.current && callRef.current.callId !== callId) {
          void sendCallSignal(conversationId, { callId, type: "busy", callType }).catch(() => undefined);
          return;
        }
        const offerSdp = payload.sdp as RTCSessionDescriptionInit | undefined;
        if (!from || !offerSdp) return;
        const incoming: CallState = {
          callId,
          conversationId,
          callType,
          status: "incoming",
          partner: from,
          offerSdp,
        };
        callRef.current = incoming;
        setCallState(incoming);
        if (document.hidden) {
          showPushNotification(conversationId, `call-${callId}`);
        }
        return;
      }

      const activeCall = callRef.current;
      if (!activeCall || activeCall.callId !== callId) return;

      if (type === "answer") {
        const answerSdp = payload.sdp as RTCSessionDescriptionInit | undefined;
        const pc = peerRef.current;
        if (pc && answerSdp) {
          void pc
            .setRemoteDescription(new RTCSessionDescription(answerSdp))
            .then(() => drainPendingCandidates(pc))
            .then(() => {
              setCallState((prev) =>
                prev && prev.callId === callId ? { ...prev, status: "connected" } : prev,
              );
            })
            .catch(() => {
              cleanupCall();
              showToast("Could not connect call.");
            });
        }
      } else if (type === "ice") {
        const candidate = payload.candidate as RTCIceCandidateInit | undefined;
        if (!candidate) return;
        const pc = peerRef.current;
        if (pc && pc.remoteDescription) {
          void pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => undefined);
        } else {
          pendingCandidatesRef.current.push(candidate);
        }
      } else if (type === "reject") {
        cleanupCall();
        showToast("Call declined.");
      } else if (type === "busy") {
        cleanupCall();
        showToast("User is busy on another call.");
      } else if (type === "end") {
        cleanupCall();
        showToast("Call ended.");
      }
    },
    [cleanupCall, drainPendingCandidates, sendCallSignal, showPushNotification],
  );

  async function enablePushNotifications() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      showToast("Push notifications are not supported on this browser.");
      return;
    }
    try {
      const perm = await window.Notification.requestPermission();
      setNotificationPermission(perm);
      if (perm === "granted") {
        showPushNotification(undefined, "vibechat-welcome");
        showToast("Push notifications enabled!");
      } else if (perm === "denied") {
        showToast("Notifications blocked. Enable them in browser settings.");
      }
    } catch {
      showToast("Could not request notification permission.");
    }
  }

  async function triggerInstallApp() {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setInstallPrompt(null);
      }
      return;
    }
    if (isIos) {
      setShowIosGuide((value) => !value);
      return;
    }
    showToast("Use your browser menu → Add to Home screen to create a shortcut.");
  }

  async function sendMediaToken(tokenBody: string) {
    const targetConversationId = activeId;
    if (!targetConversationId || !activeApproved || active?.blockedByMe || active?.blockedMe) return;
    setEmojiOpen(false);
    const tempId = `temp-${++optimisticSeq}`;
    const nowIso = new Date().toISOString();
    const optimisticMessage: Message = {
      id: tempId,
      conversationId: targetConversationId,
      body: tokenBody,
      senderId: user.id,
      sender: { id: user.id, name: user.name, username: user.username, image: user.image },
      createdAt: nowIso,
      attachments: [],
      reactions: [],
      receipts: [],
      pending: true,
    };
    setMessages((items) => [...items, optimisticMessage]);
    setMessagesConversationId(targetConversationId);
    setConversations((items) =>
      items.map((item) =>
        item.id === targetConversationId
          ? {
            ...item,
            lastMessage: {
              id: tempId,
              body: tokenBody,
              senderId: user.id,
              senderName: user.name,
              createdAt: nowIso,
              attachments: [],
            },
          }
          : item,
      ),
    );
    try {
      const result = await requestJson<{ message: Message }>(
        `/api/conversations/${targetConversationId}/messages`,
        {
          method: "POST",
          body: JSON.stringify({ body: tokenBody, attachments: [] }),
        },
      );
      setMessages((items) => {
        const exists = items.some((item) => item.id === result.message.id);
        return items
          .map((item) => (item.id === tempId ? (exists ? null : result.message) : item))
          .filter((item): item is Message => Boolean(item));
      });
    } catch (cause) {
      setMessages((items) => items.filter((item) => item.id !== tempId));
      setError(cause instanceof Error ? cause.message : "Could not send.");
    }
  }

  const filteredMessages = useMemo(() => {
    if (!activeApproved) return [];
    if (messageSearch.trim()) {
      return searchResults?.key === messageSearchKey ? searchResults.messages : [];
    }
    const currentMessages = messagesConversationId === activeId ? messages : [];
    return currentMessages;
  }, [activeApproved, activeId, messageSearch, messageSearchKey, messages, messagesConversationId, searchResults]);
  const searchingMessages = Boolean(activeApproved && messageSearch.trim() && searchResults?.key !== messageSearchKey);

  async function sendMessage(event?: FormEvent) {
    event?.preventDefault();
    const targetConversationId = activeId;
    const text = draft.trim();
    const filesToUpload = pendingFiles;
    const replyTarget = reply;
    if (!targetConversationId || !activeApproved || active?.blockedByMe || active?.blockedMe || sending || (!text && !filesToUpload.length)) return;

    setError("");
    let uploadedAttachments: { key: string; fileName: string; contentType: string; size: number }[] = [];
    if (filesToUpload.length) {
      setSending(true);
      try {
        uploadedAttachments = await Promise.all(filesToUpload.map(uploadFile));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Could not upload attachment.");
        setSending(false);
        return;
      }
      setSending(false);
    }

    const tempId = `temp-${++optimisticSeq}`;
    const nowIso = new Date().toISOString();
    const optimisticMessage: Message = {
      id: tempId,
      conversationId: targetConversationId,
      body: text,
      senderId: user.id,
      sender: { id: user.id, name: user.name, username: user.username, image: user.image },
      createdAt: nowIso,
      replyTo: replyTarget ? { id: replyTarget.id, body: replyTarget.body, sender: { name: replyTarget.sender.name } } : null,
      attachments: uploadedAttachments.map((file, index) => ({
        id: `${tempId}-att-${index}`,
        fileName: file.fileName,
        contentType: file.contentType,
        size: file.size,
      })),
      reactions: [],
      receipts: [],
      pending: true,
    };

    setMessages((items) => [...items, optimisticMessage]);
    setMessagesConversationId(targetConversationId);
    setConversations((items) =>
      items.map((item) =>
        item.id === targetConversationId
          ? {
            ...item,
            lastMessage: {
              id: tempId,
              body: text,
              senderId: user.id,
              senderName: user.name,
              createdAt: nowIso,
              attachments: optimisticMessage.attachments.map(({ id, fileName }) => ({ id, fileName })),
            },
          }
          : item,
      ),
    );
    setDraft("");
    setPendingFiles([]);
    setReply(null);
    setEmojiOpen(false);
    lastTypingSentAt.current = 0;
    if (typingTimer.current) {
      clearTimeout(typingTimer.current);
      typingTimer.current = null;
    }
    inputRef.current?.focus();

    try {
      const result = await requestJson<{ message: Message; realtimeUnavailable?: boolean }>(
        `/api/conversations/${targetConversationId}/messages`,
        {
          method: "POST",
          body: JSON.stringify({
            body: text,
            replyToId: replyTarget?.id,
            attachments: uploadedAttachments,
          }),
        },
      );
      setMessages((items) => {
        const exists = items.some((item) => item.id === result.message.id);
        return items
          .map((item) => (item.id === tempId ? (exists ? null : result.message) : item))
          .filter((item): item is Message => Boolean(item));
      });
      setConversations((items) =>
        items.map((item) =>
          item.id === targetConversationId
            ? {
              ...item,
              lastMessage: {
                id: result.message.id,
                body: result.message.body,
                senderId: user.id,
                senderName: user.name,
                createdAt: result.message.createdAt,
                attachments: result.message.attachments.map(({ id, fileName }) => ({ id, fileName })),
              },
            }
            : item,
        ),
      );
      if (result.realtimeUnavailable) showToast("Message sent. Realtime delivery is temporarily unavailable.");
    } catch (cause) {
      setMessages((items) => items.filter((item) => item.id !== tempId));
      setDraft((current) => current || text);
      setError(cause instanceof Error ? cause.message : "Could not send this message.");
    }
  }

  async function loadEarlierMessages() {
    if (!activeId || !hasMoreMessages || !messages.length) return;
    const scrollElement = messageScrollRef.current;
    const previousHeight = scrollElement?.scrollHeight ?? 0;
    const previousTop = scrollElement?.scrollTop ?? 0;
    preserveScroll.current = true;
    try {
      const before = encodeURIComponent(messages[0].createdAt);
      const result = await requestJson<{ messages: Message[]; hasMore: boolean }>(
        `/api/conversations/${activeId}/messages?before=${before}`,
      );
      setMessages((items) => [...result.messages, ...items]);
      setHasMoreMessages(result.hasMore);
      requestAnimationFrame(() => {
        if (scrollElement) scrollElement.scrollTop = previousTop + scrollElement.scrollHeight - previousHeight;
      });
    } catch (cause) {
      preserveScroll.current = false;
      setError(cause instanceof Error ? cause.message : "Could not load earlier messages.");
    }
  }

  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  async function uploadFile(file: File) {
    const prepared = file.type.startsWith("image/") && file.type !== "image/gif"
      ? await compressImage(file).catch(() => file)
      : file;
    return uploadFileSmart(prepared);
  }

  async function saveCapturedToMedia(file: File, viewLimit: ViewLimitOption) {
    const uploaded = await uploadFile(file);
    await requestJson("/api/media", {
      method: "POST",
      body: JSON.stringify({
        key: uploaded.key,
        fileName: uploaded.fileName,
        contentType: uploaded.contentType,
        size: uploaded.size,
        viewLimit,
        conversationId: activeId || null,
      }),
    });
    setMediaRefreshKey((n) => n + 1);
    setModal(null);
    showToast("Saved to Media.");
  }

  async function sendRecordedMedia(file: File, viewLimit: ViewLimitOption = null) {
    const targetConversationId = activeId;
    if (!targetConversationId || !activeApproved || active?.blockedByMe || active?.blockedMe) return;
    setRecorderBusy(true);
    setError("");
    try {
      const uploaded = await uploadFile(file);
      const result = await requestJson<{ message: Message }>(
        `/api/conversations/${targetConversationId}/messages`,
        {
          method: "POST",
          body: JSON.stringify({ body: "", attachments: [{ ...uploaded, viewLimit }] }),
        },
      );
      setMessages((items) => (items.some((item) => item.id === result.message.id) ? items : [...items, result.message]));
      setAnalyticsRefreshKey((n) => n + 1);
      setMediaRefreshKey((n) => n + 1);
      setModal(null);
      void refreshConversations();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send recording.");
    } finally {
      setRecorderBusy(false);
    }
  }

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (pendingFiles.length + selected.length > 5) {
      setError("You can attach up to five files to a message.");
      return;
    }
    if (selected.some((file) => file.size > 25 * 1024 * 1024)) {
      setError("Each attachment must be 25 MB or smaller.");
      return;
    }
    setPendingFiles((files) => [...files, ...selected]);
    setError("");
  }

  function showToast(message: string) {
    setToast(message);
    setTimeout(() => setToast(""), 3000);
  }

  async function startConversation(username: string) {
    setSendingRequestTo(username);
    setError("");
    try {
      const result = await requestJson<{ id: string; status: "PENDING" | "ACCEPTED" | "DECLINED"; requestedById: string | null }>("/api/conversations", {
        method: "POST",
        body: JSON.stringify({ username }),
      });
      await refreshConversations();
      setActiveId(result.id);
      setSidebarTab(result.status === "ACCEPTED" ? "chats" : "requests");
      setMobileChat(true);
      setModal(null);
      setNewQuery("");
      setUsers([]);
      if (result.status === "PENDING") {
        showToast(
          result.requestedById === user.id
            ? `Message request sent to @${username}.`
            : `@${username} already sent you a request.`,
        );
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send chat request.");
    } finally {
      setSendingRequestTo("");
    }
  }

  async function respondToRequest(conversationId: string, action: "accept" | "decline" | "cancel") {
    setRequestBusyId(conversationId);
    setError("");
    try {
      await requestJson<{ status: string }>(`/api/conversations/${conversationId}/request`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      if (action === "cancel" && activeId === conversationId) {
        setActiveId("");
        setMobileChat(false);
      }
      await refreshConversations();
      if (action === "accept") {
        setSidebarTab("chats");
        setActiveId(conversationId);
        showToast("Request approved. You can now send messages.");
      } else if (action === "decline") {
        showToast("Message request declined.");
      } else {
        showToast("Message request cancelled.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update chat request.");
    } finally {
      setRequestBusyId("");
    }
  }

  async function searchConversations(value: string) {
    setSearch(value);
    try {
      await refreshConversations(value);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Search failed.");
    }
  }

  async function sendTyping(typingNow: boolean) {
    if (!activeId || !activeApproved) return;
    try {
      await fetch(`/api/conversations/${activeId}/typing`, {
        method: "POST",
        headers: { "x-typing": String(typingNow) },
      });
    } catch {
      // Typing indicators are best effort; message delivery remains unaffected.
    }
  }

  function onDraftChange(value: string) {
    setDraft(value);
    const now = Date.now();
    if (value.length > 0 && now - lastTypingSentAt.current > 1500) {
      lastTypingSentAt.current = now;
      void sendTyping(true);
    } else if (value.length === 0) {
      lastTypingSentAt.current = 0;
      void sendTyping(false);
    }
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      lastTypingSentAt.current = 0;
      void sendTyping(false);
    }, 1800);
  }

  async function toggleReaction(message: Message, emoji: string) {
    try {
      const result = await requestJson<{ added: boolean }>(`/api/messages/${message.id}/reactions`, {
        method: "POST",
        body: JSON.stringify({ emoji }),
      });
      setMessages((items) => items.map((item) => {
        if (item.id !== message.id) return item;
        const found = item.reactions.find((reaction) => reaction.userId === user.id && reaction.emoji === emoji);
        if (result.added && !found) return { ...item, reactions: [...item.reactions, { id: `${item.id}-${user.id}-${emoji}`, userId: user.id, emoji }] };
        return { ...item, reactions: item.reactions.filter((reaction) => !(reaction.userId === user.id && reaction.emoji === emoji)) };
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your reaction.");
    }
  }

  function deleteConversation() {
    if (!activeId) return;
    const targetId = activeId;
    setChatMenu(false);
    setConfirmState({
      title: "Delete conversation?",
      description: "This will permanently delete this conversation and all of its messages for everyone.",
      confirmLabel: "Delete conversation",
      onConfirm: async () => {
        await requestJson(`/api/conversations/${targetId}`, { method: "DELETE" });
        setActiveId("");
        setMessages([]);
        await refreshConversations();
        showToast("Conversation deleted.");
      },
    });
  }

  async function saveMessageSettings(event: FormEvent) {
    event.preventDefault();
    if (!activeId) return;
    setSettingsBusy(true);
    setError("");
    try {
      const updated = await requestJson<{
        id: string;
        disappearMode: "OFF" | "AFTER_SEEN" | "TIMER";
        disappearSeconds: number | null;
      }>(`/api/conversations/${activeId}/settings`, {
        method: "PATCH",
        body: JSON.stringify({
          disappearMode: settingsMode,
          disappearSeconds: settingsMode === "TIMER" ? Number(settingsSeconds) : null,
        }),
      });
      setConversations((items) =>
        items.map((item) =>
          item.id === activeId
            ? {
              ...item,
              disappearMode: updated.disappearMode,
              disappearSeconds: updated.disappearSeconds,
            }
            : item,
        ),
      );
      setModal(null);
      showToast(
        updated.disappearMode === "OFF"
          ? "Auto-delete turned off."
          : updated.disappearMode === "AFTER_SEEN"
            ? "Messages will delete after being seen."
            : `Messages will delete after ${formatDuration(updated.disappearSeconds ?? 60)}.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save message settings.");
    } finally {
      setSettingsBusy(false);
    }
  }

  useEffect(() => {
    if (!activeId || !activeApproved) return;
    const hasExpiring = messages.some((m) => !m.deletedAt && Boolean(m.expiresAt));
    if (!hasExpiring) return;
    const timer = setInterval(() => {
      const now = Date.now();
      const expired = messages.filter(
        (m) => !m.deletedAt && m.expiresAt && new Date(m.expiresAt).getTime() <= now,
      );
      if (expired.length) {
        const idSet = new Set(expired.map((m) => m.id));
        setMessages((items) => items.filter((item) => !idSet.has(item.id)));
        void requestJson(`/api/conversations/${activeId}/purge`, { method: "POST" })
          .then(() => refreshConversations())
          .catch(() => undefined);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [activeApproved, activeId, messages, refreshConversations]);

  async function submitDeletionRequest(event: FormEvent) {
    event.preventDefault();
    const trimmed = deletionMessage.trim();
    if (!trimmed || deletionBusy) return;
    setDeletionBusy(true);
    setError("");
    try {
      await requestJson("/api/account/deletion-request", {
        method: "POST",
        body: JSON.stringify({ reason: deletionReason, message: trimmed }),
      });
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not submit deletion request.");
      setDeletionBusy(false);
    }
  }

  async function toggleBlock() {
    if (!partner) return;
    const wasBlocked = active?.blockedByMe ?? false;
    try {
      await requestJson(`/api/users/${partner.id}/block`, {
        method: wasBlocked ? "DELETE" : "POST",
      });
      await refreshConversations();
      setChatMenu(false);
      showToast(wasBlocked ? "This person has been unblocked." : "This person has been blocked.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update your block list.");
    }
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setProfileBusy(true);
    setError("");
    try {
      const result = await requestJson<{ user: { name: string; username: string | null; image: string | null } }>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name: profileName,
          ...(profileUsername.trim() ? { username: profileUsername } : {}),
          bio: profileBio,
          image: user.image,
        }),
      });
      setUser((current) => ({
        ...current,
        name: result.user.name,
        username: result.user.username,
        image: result.user.image,
      }));
      setProfileUsername(result.user.username ?? "");
      showToast("Your profile is up to date.");
      setModal(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update your profile.");
    } finally {
      setProfileBusy(false);
    }
  }

  function changeThemeMode(next: "system" | "light" | "dark") {
    setThemeMode(next);
    window.localStorage.setItem("vibe-theme", next);
  }

  async function editMessage(message: Message) {
    if (!editDraft.trim()) return;
    try {
      const result = await requestJson<{ message: Message }>(`/api/messages/${message.id}`, {
        method: "PATCH",
        body: JSON.stringify({ body: editDraft }),
      });
      setMessages((items) => items.map((item) => item.id === message.id ? { ...item, ...result.message } : item));
      setEditing("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not edit message.");
    }
  }

  function deleteMessage(message: Message, scope: "me" | "everyone") {
    setConfirmState({
      title: scope === "everyone" ? "Delete for everyone?" : "Delete for you?",
      description:
        scope === "everyone"
          ? "This message will be permanently removed for both participants."
          : "This message will be hidden only for you across your devices.",
      confirmLabel: scope === "everyone" ? "Delete for everyone" : "Delete for me",
      onConfirm: async () => {
        await requestJson(`/api/messages/${message.id}?scope=${scope}`, { method: "DELETE" });
        setMessages((items) => items.filter((item) => item.id !== message.id));
        void refreshConversations();
        showToast(scope === "everyone" ? "Deleted for everyone." : "Deleted for you.");
      },
    });
  }

  function handleSignOut(targetPath: "/login" | "/register" = "/login") {
    void fetch("/api/auth/signout", { method: "POST" }).finally(() => {
      window.location.replace(targetPath);
    });
  }

  function handleComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  }

  const groupedMessages = useMemo(() => {
    const groups: { date: string; messages: Message[] }[] = [];
    for (const message of filteredMessages) {
      const day = new Date(message.createdAt).toDateString();
      const current = groups[groups.length - 1];
      if (current && new Date(current.messages[0].createdAt).toDateString() === day) current.messages.push(message);
      else groups.push({ date: message.createdAt, messages: [message] });
    }
    return groups;
  }, [filteredMessages]);

  return (
    <main className={`chat-app${dark ? " theme-dark" : ""}`}>
      <aside className={`sidebar${mobileChat ? " sidebar-hidden-mobile" : ""}`}>
        <div className="sidebar-top">
          <a className="brand-lockup chat-brand" href="/chat"><span className="brand-mark"><MessageCircle size={19} fill="currentColor" /></span><span>vibe<span className="brand-light">chat</span></span></a>
          <div className="sidebar-top-actions">
            <button className="icon-button subtle" onClick={() => { setError(""); setModal("analytics"); }} aria-label="Word analytics" title="Word-count analytics"><BarChart3 size={18} /></button>
            <button className="icon-button subtle" onClick={() => {
              setModal("notifications");
              void requestJson<{ notifications: NotificationItem[]; unreadCount: number }>("/api/notifications")
                .then(({ notifications: items }) => setNotifications(items))
                .then(() => requestJson("/api/notifications", { method: "POST" }))
                .then(() => setUnreadNotifications(0))
                .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load notifications."));
            }} aria-label="Notifications"><Bell size={18} />{unreadNotifications > 0 ? <i className="notification-dot" /> : null}</button>
          </div>
        </div>
        <div className="profile-strip">
          <Avatar name={handleLabel(user)} image={user.image} />
          <div className="profile-strip-copy">
            <strong>{handleLabel(user)}</strong>
            <span>{user.username ? "Tap settings to share" : "Set a username"}</span>
          </div>
          <button className="icon-button subtle" aria-label="Profile settings" onClick={() => {
            setProfileName(user.name);
            setProfileUsername(user.username ?? "");
            setModal("profile");
            void requestJson<{ user: { bio: string | null; username: string | null } }>("/api/profile")
              .then(({ user: profile }) => {
                setProfileBio(profile.bio ?? "");
                setProfileUsername(profile.username ?? "");
              })
              .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load your profile."));
            void requestJson<{ enabled: boolean }>("/api/app-lock")
              .then(({ enabled }) => setAppLockEnabled(enabled))
              .catch(() => undefined);
          }}><Settings size={17} /></button>
        </div>
        {!user.username ? (
          <button
            type="button"
            className="username-banner"
            onClick={() => {
              setProfileName(user.name);
              setProfileUsername("");
              setModal("profile");
            }}
          >
            <span>Choose your unique <strong>@username</strong> to send &amp; receive requests</span>
            <ArrowRight size={14} />
          </button>
        ) : null}
        <div className="sidebar-quick-row">
          {!isInstalled ? (
            <button type="button" className="quick-action-btn" onClick={() => void triggerInstallApp()} title="Install VibeChat">
              <Download size={13} />
              <span>Install</span>
            </button>
          ) : null}
          <button
            type="button"
            className="quick-action-btn quick-action-icon"
            onClick={() => {
              const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
              const isMac = /Mac|iPhone|iPad|iPod/i.test(ua);
              const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);
              showToast(
                isMobile
                  ? "Open your browser menu → Add bookmark to save VibeChat."
                  : `Press ${isMac ? "⌘ + D" : "Ctrl + D"} to bookmark VibeChat.`,
              );
            }}
            aria-label="Bookmark VibeChat in browser"
            title="Bookmark VibeChat"
          >
            <Bookmark size={14} />
          </button>
          {notificationPermission === "default" ? (
            <button type="button" className="quick-action-btn" onClick={() => void enablePushNotifications()} title="Enable push notifications">
              <BellRing size={13} />
              <span>Alerts</span>
            </button>
          ) : null}
        </div>
        {showIosGuide ? (
          <div className="ios-guide">
            Tap <strong>Share</strong> in Safari, then choose <strong>Add to Home Screen</strong> to install VibeChat.
          </div>
        ) : null}
        <div className="conversations-heading">
          <div>
            <span className="section-eyebrow">YOUR SPACE</span>
            <h2>{sidebarTab === "chats" ? "Messages" : sidebarTab === "media" ? "Media" : "Requests"} <span>{sidebarTab === "media" ? "" : visibleSidebarItems.length || ""}</span></h2>
          </div>
          <div className="heading-actions">
            <button className="invite-header-btn" onClick={() => { setError(""); setModal("invite"); }} aria-label="Invite friends" title="Invite friends"><Share2 size={15} /></button>
            <button className="new-chat-button" onClick={() => setModal("new")} aria-label="Send chat request"><Plus size={19} /></button>
          </div>
        </div>
        <div className="sidebar-tabs" role="tablist" aria-label="Conversation views">
          <button
            type="button"
            role="tab"
            aria-selected={sidebarTab === "chats"}
            className={`sidebar-tab${sidebarTab === "chats" ? " sidebar-tab-active" : ""}`}
            onClick={() => setSidebarTab("chats")}
          >
            Chats <span>{acceptedConversations.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sidebarTab === "requests"}
            className={`sidebar-tab${sidebarTab === "requests" ? " sidebar-tab-active" : ""}`}
            onClick={() => setSidebarTab("requests")}
          >
            Requests {incomingRequestCount > 0 ? <em className="tab-badge">{incomingRequestCount}</em> : <span>{requestConversations.length}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sidebarTab === "media"}
            className={`sidebar-tab${sidebarTab === "media" ? " sidebar-tab-active" : ""}`}
            onClick={() => setSidebarTab("media")}
          >
            Media
          </button>
        </div>
        {sidebarTab === "media" ? (
          <div className="conversation-list">
            <MediaGridPanel
              key={mediaInitialView}
              refreshKey={mediaRefreshKey}
              initialView={mediaInitialView}
              onOpenMedia={(item) => setViewingMedia(item)}
              onNotify={showToast}
            />
          </div>
        ) : (
          <>
            <div className="conversation-search"><Search size={16} /><input placeholder="Filter by name or @username" value={search} onChange={(event) => void searchConversations(event.target.value)} /><kbd>⌘ K</kbd></div>
            <div className="conversation-list">
              {loadingChats ? <div className="conversation-skeletons">{[1, 2, 3, 4].map((item) => <div className="skeleton-row" key={item}><i /><span><b /><b /></span></div>)}</div> : visibleSidebarItems.length ? visibleSidebarItems.map((conversation) => {
                const isIncomingRequest = conversation.status === "PENDING" && conversation.requestedById !== user.id;
                const isOutgoingRequest = conversation.status === "PENDING" && conversation.requestedById === user.id;
                const previewText =
                  conversation.status === "ACCEPTED"
                    ? getMediaPreviewLabel(conversation.lastMessage?.body) || (conversation.lastMessage?.attachments.length ? "Shared a file" : "Start the conversation")
                    : isIncomingRequest
                      ? `@${conversation.member?.username ?? "user"} wants to chat`
                      : isOutgoingRequest
                        ? "Waiting for approval"
                        : "Request declined";
                return (
                  <div key={conversation.id} className={`conversation-row-wrap${conversation.id === activeId ? " conversation-active" : ""}`}>
                    <button className="conversation-row" onClick={() => { setActiveId(conversation.id); setMobileChat(true); setMessageSearch(""); }}>
                      <span className="avatar-wrap"><Avatar name={conversation.member?.name} image={conversation.member?.image} />{conversation.status === "ACCEPTED" ? <i className={`presence-dot${conversation.member && online.includes(conversation.member.id) ? " is-online" : ""}`} /> : null}</span>
                      <span className="conversation-copy">
                        <span className="conversation-name-line">
                          <strong>{handleLabel(conversation.member)}</strong>
                          <time>{conversation.lastMessage ? formatTime(conversation.lastMessage.createdAt) : ""}</time>
                        </span>
                        <span className="conversation-preview">{previewText}</span>
                      </span>
                      {conversation.status === "ACCEPTED" && conversation.unreadCount > 0 ? <span className="unread-pill">{conversation.unreadCount}</span> : null}
                    </button>
                    {isIncomingRequest ? (
                      <div className="request-inline-actions">
                        <button
                          type="button"
                          className="request-approve-btn"
                          disabled={requestBusyId === conversation.id}
                          onClick={() => void respondToRequest(conversation.id, "accept")}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="request-decline-btn"
                          disabled={requestBusyId === conversation.id}
                          onClick={() => void respondToRequest(conversation.id, "decline")}
                        >
                          Decline
                        </button>
                      </div>
                    ) : null}
                  </div>
                );
              }) : <div className="empty-sidebar"><span className="empty-icon"><MessageCircle size={19} /></span><strong>{search ? "No matches" : sidebarTab === "requests" ? "No message requests" : "It's quiet in here"}</strong><p>{search ? "Try another name or username." : sidebarTab === "requests" ? "Send a request using someone's exact @username." : "Send a request by exact username to start chatting."}</p>{!search ? <button onClick={() => setModal("new")}>Find by username <ArrowUp size={14} /></button> : null}</div>}
            </div>
          </>
        )}
        <div className="sidebar-bottom">
          <div className="sidebar-tip"><span>✦</span><p><strong>A little kindness goes a long way.</strong><br />Make this a good corner of the internet.</p></div>
          <div className="sidebar-account-actions">
            <button type="button" className="add-account-button" onClick={() => handleSignOut("/login")}>
              <UserPlus size={15} />Add account
            </button>
            <button type="button" className="logout-button" onClick={() => handleSignOut("/login")}>
              <LogOut size={15} />Log out
            </button>
          </div>
        </div>
      </aside>

      <section className={`chat-panel${mobileChat ? " chat-visible-mobile" : ""}`}>
        {active && partner ? <>
          <header className="chat-header">
            <button className="icon-button back-mobile" onClick={() => setMobileChat(false)} aria-label="Back to conversations"><ArrowLeft size={19} /></button>
            <Avatar name={partner.name} image={partner.image} />
            <div className="chat-header-info">
              <strong>{handleLabel(partner)}</strong>
              <span className={activeApproved && online.includes(partner.id) ? "online-label" : ""}>
                {!activeApproved
                  ? active.status === "PENDING"
                    ? active.requestedById === user.id
                      ? "Waiting for request approval"
                      : "Pending your approval"
                    : "Request declined"
                  : online.includes(partner.id)
                    ? "online now"
                : partner.lastSeenAt
                ? `Last online ${formatLastSeen(partner.lastSeenAt)}`
                        : "Offline"}
              </span>
            </div>
            <div className="chat-header-actions">
              {activeApproved && !active.blockedByMe && !active.blockedMe ? (
                <>
                  <button
                    type="button"
                    className="icon-button call-header-btn"
                    onClick={() => void startCall("voice")}
                    aria-label="Start voice call"
                    title="Voice call"
                  >
                    <Phone size={17} />
                  </button>
                  <button
                    type="button"
                    className="icon-button call-header-btn"
                    onClick={() => void startCall("video")}
                    aria-label="Start video call"
                    title="Video call"
                  >
                    <Video size={18} />
                  </button>
                </>
              ) : null}
              {activeApproved ? (
                <button
                  type="button"
                  className={`disappear-badge${active.disappearMode && active.disappearMode !== "OFF" ? " disappear-badge-active" : ""}`}
                  title="Message auto-delete settings"
                  onClick={() => {
                    setSettingsMode(active.disappearMode ?? "OFF");
                    setSettingsSeconds(active.disappearSeconds ?? 60);
                    setError("");
                    setModal("settings");
                  }}
                >
                  <Clock size={13} />
                  <span>
                    {active.disappearMode === "AFTER_SEEN"
                      ? "After seen"
                      : active.disappearMode === "TIMER" && active.disappearSeconds
                        ? formatDuration(active.disappearSeconds)
                        : "Timer off"}
                  </span>
                </button>
              ) : null}
              {activeApproved ? <label className="header-search"><Search size={17} /><input placeholder="Search in chat" value={messageSearch} onChange={(event) => setMessageSearch(event.target.value)} /></label> : null}
              <div className="menu-anchor"><button className="icon-button" aria-label="Conversation options" onClick={() => setChatMenu((value) => !value)}><MoreHorizontal size={20} /></button>{chatMenu ? <div className="action-menu chat-action-menu">{activeApproved ? <button onClick={() => { setSettingsMode(active.disappearMode ?? "OFF"); setSettingsSeconds(active.disappearSeconds ?? 60); setChatMenu(false); setError(""); setModal("settings"); }}><Clock size={14} />Message settings</button> : null}<button onClick={() => void toggleBlock()} disabled={active.blockedMe}>{active.blockedByMe ? "Unblock person" : active.blockedMe ? "This person blocked you" : "Block person"}</button><button className="danger-menu-item" onClick={() => void deleteConversation()}><Trash2 size={14} />Delete conversation</button></div> : null}</div>
            </div>
          </header>
          {!activeApproved ? (
            <div className="chat-content request-gate">
              {error ? <div className="inline-error" role="alert"><span>{error}</span><button onClick={() => setError("")} aria-label="Dismiss error"><X size={15} /></button></div> : null}
              <div className="request-gate-card">
                <Avatar name={partner.name} image={partner.image} />
                <span className="section-eyebrow">
                  {active.status === "PENDING"
                    ? active.requestedById === user.id
                      ? "REQUEST SENT"
                      : "MESSAGE REQUEST"
                    : "REQUEST DECLINED"}
                </span>
                <h2>
                  {active.status === "PENDING"
                    ? active.requestedById === user.id
                      ? `Waiting for ${handleLabel(partner)} to approve`
                      : `${handleLabel(partner)} wants to connect`
                    : "Request was declined"}
                </h2>
                <p>
                  {active.status === "PENDING"
                    ? active.requestedById === user.id
                      ? `Your request to @${partner.username ?? "user"} is pending. You can send messages once they approve.`
                      : `@${partner.username ?? "user"} matched your exact username and sent a message request. Approve to start chatting.`
                    : `Your request to @${partner.username ?? "user"} was declined.`}
                </p>
                <div className="request-gate-actions">
                  {active.status === "PENDING" && active.requestedById !== user.id ? (
                    <>
                      <button
                        type="button"
                        className="primary-button"
                        disabled={requestBusyId === active.id}
                        onClick={() => void respondToRequest(active.id, "accept")}
                      >
                        {requestBusyId === active.id ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />} Approve &amp; chat
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        disabled={requestBusyId === active.id}
                        onClick={() => void respondToRequest(active.id, "decline")}
                      >
                        Decline
                      </button>
                    </>
                  ) : active.status === "PENDING" ? (
                    <button
                      type="button"
                      className="text-button"
                      disabled={requestBusyId === active.id}
                      onClick={() => void respondToRequest(active.id, "cancel")}
                    >
                      Cancel request
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="primary-button"
                        disabled={!partner.username}
                        onClick={() => partner.username && void startConversation(partner.username)}
                      >
                        Send request again
                      </button>
                      <button type="button" className="text-button" onClick={() => void deleteConversation()}>
                        Remove
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="chat-content">
                <div className="conversation-note"><span className="note-line" /><span><MessageCircle size={13} /> JUST BETWEEN YOU TWO</span><span className="note-line" /></div>
                {active.blockedByMe || active.blockedMe ? <div className="blocked-notice">{active.blockedByMe ? "You blocked this person." : "This person has blocked you."} {active.blockedByMe ? <button onClick={() => void toggleBlock()}>Unblock</button> : null}</div> : null}
                {messageError?.conversationId === activeId || error ? <div className="inline-error" role="alert"><span>{messageError?.conversationId === activeId ? messageError.message : error}</span><button onClick={() => { setMessageError(null); setError(""); }} aria-label="Dismiss error"><X size={15} /></button></div> : null}
                <div className="message-scroll" ref={messageScrollRef}>
                  {loadingMessages || searchingMessages ? <div className="message-loading"><i /><i /><i /></div> : groupedMessages.length ? <>
                    {!messageSearch && hasMoreMessages ? <button className="load-earlier-button" onClick={() => void loadEarlierMessages()}>Load earlier messages</button> : null}
                    {groupedMessages.map((group) => (
                      <div className="message-day" key={group.date}>
                        <span className="day-divider">{formatDay(group.date)}</span>
                        {group.messages.map((message) => {
                          const mine = message.senderId === user.id;
                          const receipt = message.receipts.find((item) => item.userId !== user.id);
                          return <article className={`message-row${mine ? " message-mine" : ""}`} key={message.id}>
                            {!mine ? <Avatar name={message.sender.name} image={message.sender.image} small /> : null}
                            <div className="message-stack">
                              {message.replyTo && !message.deletedAt ? <div className="reply-quote"><span>{message.replyTo.sender.name ?? "Someone"}</span>{message.replyTo.body}</div> : null}
                              {editing === message.id ? <div className="edit-message"><textarea value={editDraft} onChange={(event) => setEditDraft(event.target.value)} /><div><button onClick={() => setEditing("")}>Cancel</button><button onClick={() => void editMessage(message)}>Save</button></div></div> : (() => {
                                const media = !message.deletedAt ? parseMediaToken(message.body) : null;
                                if (media?.kind === "sticker") {
                                  return (
                                    <div
                                      className="message-sticker-card"
                                      style={{ background: media.item.bg, color: media.item.accent, borderColor: `${media.item.accent}33` }}
                                    >
                                      <span className="sticker-card-emoji">{media.item.emoji}</span>
                                      <strong>{media.item.label}</strong>
                                    </div>
                                  );
                                }
                                if (media?.kind === "gif") {
                                  return (
                                    <div
                                      className="message-gif-card"
                                      style={{ background: `linear-gradient(135deg, ${media.item.from}, ${media.item.to})` }}
                                    >
                                      <span className={`gif-card-emoji gif-anim-${media.item.animation}`}>{media.item.emoji}</span>
                                      <strong>{media.item.label}</strong>
                                      <em>GIF</em>
                                    </div>
                                  );
                                }
                                return (
                                  <div className={`message-bubble${message.deletedAt ? " message-deleted" : ""}`}>
                                    {message.body ? <p>{message.body}</p> : null}
                                    {!message.deletedAt ? message.attachments.map((file) => {
                                      const isMedia =
                                        file.contentType.startsWith("image/") ||
                                        file.contentType.startsWith("video/") ||
                                        file.contentType.startsWith("audio/");
                                      if (isMedia && file.mediaItem) {
                                        const mediaMeta = file.mediaItem;
                                        const isExpired = mediaMeta.status === "EXPIRED";
                                        return (
                                          <button
                                            type="button"
                                            key={file.id}
                                            className={`media-placeholder${isExpired ? " is-expired" : ""}`}
                                            disabled={isExpired}
                                            onClick={() => setViewingMedia(mediaMeta)}
                                          >
                                            {mediaMeta.kind === "VIDEO" ? <Video size={16} /> : mediaMeta.kind === "AUDIO" ? <Mic size={16} /> : <ImagePlus size={16} />}
                                            <span>
                                              <strong>{isExpired ? "Expired" : `Tap to view ${mediaMeta.kind.toLowerCase()}`}</strong>
                                              <small>
                                                {isExpired
                                                  ? "View limit reached"
                                                  : mediaMeta.viewLimit === null
                                                    ? "Unlimited views"
                                                    : `${mediaMeta.viewsUsed}/${mediaMeta.viewLimit} views`}
                                              </small>
                                            </span>
                                          </button>
                                        );
                                      }
                                      return (
                                        <a className="attachment-card" href={`/api/attachments/${file.id}`} key={file.id} target="_blank" rel="noreferrer"><FileText size={17} /><span><strong>{file.fileName}</strong><small>{(file.size / 1024 / 1024).toFixed(1)} MB</small></span><ArrowDown size={15} /></a>
                                      );
                                    }) : null}
                                    {message.deletedAt ? <p className="deleted-copy">This message was deleted</p> : null}
                                  </div>
                                );
                              })()}
                              {!message.deletedAt ? <div className="message-meta"><time>{formatTime(message.createdAt)}</time>{message.editedAt ? <span>edited</span> : null}{mine ? <span className="receipt-icon" title={message.pending ? "Sending" : receipt?.readAt ? "Read" : receipt?.deliveredAt ? "Delivered" : "Sent"}>{message.pending ? <Clock size={12} /> : receipt?.readAt ? <CheckCheck size={14} /> : receipt?.deliveredAt ? <CheckCheck size={14} /> : <Check size={14} />}</span> : null}</div> : null}
                              {message.reactions.length ? <div className="reaction-list">{Array.from(new Set(message.reactions.map((reaction) => reaction.emoji))).map((emoji) => {
                                const reactions = message.reactions.filter((reaction) => reaction.emoji === emoji);
                                return <button className={reactions.some((reaction) => reaction.userId === user.id) ? "reaction-active" : ""} key={emoji} onClick={() => void toggleReaction(message, emoji)}>{emoji} <span>{reactions.length}</span></button>;
                              })}</div> : null}
                            </div>
                            <div className="message-actions">
                              {!message.deletedAt && !message.pending ? <>
                                <button aria-label="React with a heart" onClick={() => void toggleReaction(message, "❤️")}>♥</button>
                                <button aria-label="Reply to message" onClick={() => { setReply(message); inputRef.current?.focus(); }}><ArrowLeft size={14} /></button>
                                <div className="menu-anchor"><button aria-label="More message actions" onClick={() => setMessageMenu((current) => current === message.id ? "" : message.id)}><MoreHorizontal size={15} /></button>{messageMenu === message.id ? <div className="action-menu message-action-menu">{mine ? <button onClick={() => { setEditing(message.id); setEditDraft(message.body); setMessageMenu(""); }}>Edit message</button> : null}<button onClick={() => { setMessageMenu(""); void deleteMessage(message, "me"); }}><Trash2 size={13} />Delete for me</button>{mine ? <button className="danger-menu-item" onClick={() => { setMessageMenu(""); void deleteMessage(message, "everyone"); }}><Trash2 size={13} />Delete for everyone</button> : null}</div> : null}</div>
                              </> : null}
                            </div>
                          </article>;
                        })}
                      </div>
                    ))}</> : <div className="empty-messages"><div className="empty-illustration"><MessageCircle size={29} /></div><h2>{messageSearch ? "No messages found" : "The best conversations start somewhere."}</h2><p>{messageSearch ? "Try another word or phrase." : `Send ${partner.name?.split(" ")[0] ?? "them"} a little hello.`}</p>{!messageSearch ? <button onClick={() => inputRef.current?.focus()}>Say hello <ArrowRight size={15} /></button> : null}</div>}
                  <div ref={bottomRef} />
                </div>
              </div>
              <div className="composer-wrap">
                {typing ? <div className="typing-indicator"><span className="typing-dots"><i /><i /><i /></span>{typing} is typing</div> : null}
                {reply ? <div className="reply-composer"><span><strong>Replying to {reply.sender.name}</strong>{reply.body}</span><button onClick={() => setReply(null)} aria-label="Cancel reply"><X size={16} /></button></div> : null}
                {pendingFiles.length ? <div className="pending-files">{pendingFiles.map((file, index) => <span key={`${file.name}-${index}`}><Paperclip size={13} />{file.name}<button onClick={() => setPendingFiles((items) => items.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove ${file.name}`}><X size={13} /></button></span>)}</div> : null}
                <form className={`composer${active.blockedByMe || active.blockedMe ? " composer-disabled" : ""}`} onSubmit={(event) => void sendMessage(event)}>
                  <label className="composer-icon" aria-label="Attach files"><Paperclip size={19} /><input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,audio/webm,audio/mp4,audio/ogg,audio/wav,audio/mpeg,audio/aac,video/webm,video/mp4,video/quicktime,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => void handleFiles(event)} /></label>
                  <textarea ref={inputRef} rows={1} disabled={active.blockedByMe || active.blockedMe} placeholder={active.blockedByMe || active.blockedMe ? "Messaging is unavailable" : `Write something to ${partner.name?.split(" ")[0] ?? "them"}...`} value={draft} onChange={(event) => onDraftChange(event.target.value)} onKeyDown={handleComposerKey} maxLength={5000} />
                  <div className="composer-tools">
                    <button type="button" className="composer-icon" disabled={active.blockedByMe || active.blockedMe} onClick={() => { setError(""); setModal("voice-recorder"); }} aria-label="Record voice note" title="Record voice note"><Mic size={18} /></button>
                    <button type="button" className="composer-icon" disabled={active.blockedByMe || active.blockedMe} onClick={() => { setError(""); setModal("camera-filter"); }} aria-label="Camera with filters" title="Camera with filters"><Camera size={18} /></button>
                    <div className="emoji-anchor">
                      <button type="button" className={`composer-icon${emojiOpen ? " active-tool" : ""}`} onClick={() => setEmojiOpen((value) => !value)} aria-label="Emoji, GIFs, and Stickers"><Smile size={19} /></button>
                      {emojiOpen ? (
                        <EmojiGifStickerPicker
                          onSelectEmoji={(emoji) => {
                            setDraft((value) => `${value}${emoji}`);
                            inputRef.current?.focus();
                          }}
                          onSelectSticker={(sticker: StickerItem) => {
                            void sendMediaToken(formatStickerToken(sticker.id));
                          }}
                          onSelectGif={(gif: GifItem) => {
                            void sendMediaToken(formatGifToken(gif.id));
                          }}
                        />
                      ) : null}
                    </div>
                    <button className={`send-button${draft.trim() || pendingFiles.length ? " send-ready" : ""}`} type="submit" disabled={sending || active.blockedByMe || active.blockedMe || (!draft.trim() && !pendingFiles.length)} aria-label="Send message">{sending ? <LoaderCircle className="spin" size={17} /> : <Send size={17} />}</button>
                  </div>
                </form>
                <div className="composer-footnote">Press <kbd>Enter</kbd> to send <span>·</span> <kbd>Shift + Enter</kbd> for a new line</div>
              </div>
            </>
          )}
        </> : <div className="no-chat">
          <div className="no-chat-top"><MessageCircle size={18} /> good things happen here</div>
          <div className="no-chat-center"><div className="no-chat-art"><span>✳</span><MessageCircle size={39} /></div><span className="section-eyebrow">A LITTLE SPACE FOR YOUR PEOPLE</span><h1>Your conversations,<br />all in one place.</h1><p>Choose someone from your list or send a request using their exact @username. Once approved, you can chat freely.</p><div className="no-chat-buttons"><button className="primary-button" onClick={() => setModal("new")}><Plus size={17} /> Send a chat request</button><button className="text-button no-chat-invite-btn" onClick={() => { setError(""); setModal("invite"); }}><Share2 size={15} /> Invite friends</button></div><div className="no-chat-caption"><span /> private by design <span /> made for real life <span /></div></div>
          <div className="no-chat-bottom"><span>VibeChat</span><span>A quieter corner of the internet.</span></div>
        </div>}
      </section>

      {modal ? <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setModal(null)}>
        <section className={`modal-card${modal === "analytics" ? " modal-card-wide" : ""}`} role="dialog" aria-modal="true" aria-label={modal === "new" ? "Send message request" : modal === "profile" ? "Profile settings" : modal === "settings" ? "Message settings" : modal === "shared-profile" ? "Shared profile" : modal === "delete-account" ? "Delete account request" : modal === "invite" ? "Invite friends" : modal === "analytics" ? "Word-count analytics" : modal === "voice-recorder" ? "Record voice note" : modal === "video-recorder" ? "Record video note" : modal === "camera-filter" ? "Camera with filters" : "Notifications"}>
          <div className="modal-heading"><div><span className="section-eyebrow">{modal === "new" ? "EXACT USERNAME MATCH" : modal === "profile" ? "MAKE IT YOURS" : modal === "settings" ? "AUTO-DELETE MESSAGES" : modal === "shared-profile" ? "PROFILE LINK" : modal === "delete-account" ? "ACCOUNT REMOVAL" : modal === "invite" ? "SHARE VIBECHAT" : modal === "analytics" ? "LIVE ANALYTICS" : modal === "voice-recorder" ? "VOICE MESSAGE" : modal === "video-recorder" ? "VIDEO MESSAGE" : "STAY IN THE LOOP"}</span><h2>{modal === "new" ? "Send chat request" : modal === "profile" ? "Your profile" : modal === "settings" ? "Message settings" : modal === "shared-profile" ? "Connect on VibeChat" : modal === "delete-account" ? "Request account deletion" : modal === "invite" ? "Invite friends" : modal === "analytics" ? "Word-count analytics" : modal === "voice-recorder" ? "Record voice note" : modal === "video-recorder" ? "Record video note" : modal === "camera-filter" ? "Camera with filters" : "Notifications"}</h2></div><button className="icon-button" onClick={() => setModal(null)} aria-label="Close dialog"><X size={19} /></button></div>
          {error ? <div className="inline-error modal-error" role="alert"><span>{error}</span><button onClick={() => setError("")} aria-label="Dismiss error"><X size={15} /></button></div> : null}
          {modal === "new" ? <div className="new-conversation"><p>Enter someone&apos;s exact VibeChat username to find their account and click <strong>Add</strong> to send a request.</p><div className="modal-search"><Search size={17} /><input autoFocus value={newQuery} onChange={(event) => {
            const val = event.target.value;
            setNewQuery(val);
            if (val.trim().replace(/^@+/, "").length < 3) {
              setUsers([]);
              setSearchingUsers(false);
            } else {
              setSearchingUsers(true);
            }
          }} placeholder="Exact username (e.g. parmarrohitk)" /></div><div className="user-results">{newQuery.trim() ? users.map((person) => {
            const actionText =
              person.status === "ACCEPTED"
                ? "Open chat"
                : person.status === "PENDING"
                  ? person.requestedById === user.id
                    ? "Pending"
                    : "Review"
                  : "Add";
            const busyAdding = sendingRequestTo === person.username;
            return (
              <div className="user-result-row" key={person.id}>
                <Avatar name={handleLabel(person)} image={person.image} />
                <div className="user-result-info">
                  <strong>{handleLabel(person)}</strong>
                </div>
                <button
                  type="button"
                  className={person.status === "PENDING" && person.requestedById === user.id ? "request-decline-btn" : "request-approve-btn"}
                  disabled={busyAdding}
                  onClick={() => {
                    if (person.status === "ACCEPTED" && person.conversationId) {
                      setActiveId(person.conversationId);
                      setSidebarTab("chats");
                      setMobileChat(true);
                      setModal(null);
                    } else if (person.status === "PENDING" && person.conversationId) {
                      setActiveId(person.conversationId);
                      setSidebarTab("requests");
                      setMobileChat(true);
                      setModal(null);
                    } else {
                      void startConversation(person.username ?? "");
                    }
                  }}
                >
                  {busyAdding ? "Sending..." : actionText}
                </button>
              </div>
            );
          }) : null}{searchingUsers ? <div className="result-empty">Looking up @{newQuery.trim().replace(/^@+/, "")}...</div> : newQuery.trim().replace(/^@+/, "").length >= 3 && !users.length ? <div className="result-empty">No user found with that exact username. Check spelling and try again.</div> : null}</div><div className="invite-divider-action"><button type="button" className="text-button" onClick={() => { setError(""); setModal("invite"); }}><Share2 size={14} /> Or invite a friend with a shareable link</button></div></div>
            : modal === "invite" ? (
              <InviteFriendModal
                username={user.username}
                onNotify={showToast}
                onOpenProfile={() => {
                  setProfileName(user.name);
                  setProfileUsername(user.username ?? "");
                  setModal("profile");
                }}
              />
            )
              : modal === "analytics" ? (
                <AnalyticsModal refreshKey={analyticsRefreshKey} />
              )
                : modal === "voice-recorder" || modal === "video-recorder" ? (
                  <MediaRecorderModal
                    mode={modal === "voice-recorder" ? "voice" : "video"}
                    busy={recorderBusy}
                    onCancel={() => setModal(null)}
                    onSend={(file) => void sendRecordedMedia(file)}
                  />
                )
                  : modal === "camera-filter" ? (
                    <CameraFilterModal
                      busy={recorderBusy}
                      canSendToChat={Boolean(activeId && activeApproved && !active?.blockedByMe && !active?.blockedMe)}
                      onCancel={() => setModal(null)}
                      onSaveToMedia={(file, viewLimit) => saveCapturedToMedia(file, viewLimit)}
                      onSendToChat={(file, viewLimit) => sendRecordedMedia(file, viewLimit)}
                    />
                  )
                    : modal === "profile" ? <form className="profile-form" onSubmit={(event) => void saveProfile(event)}><div className="profile-preview"><Avatar name={handleLabel(user)} image={user.image} /><span><strong>{handleLabel(user)}</strong><small>{user.username ? `/u/${user.username}` : "Choose a username so people can find you"}</small></span></div><label htmlFor="profile-name">Display name</label><input id="profile-name" minLength={2} maxLength={60} required value={profileName} onChange={(event) => setProfileName(event.target.value)} /><label htmlFor="profile-username">Username</label><input id="profile-username" minLength={3} maxLength={24} required pattern="^@?[a-zA-Z0-9_]{3,24}$" title="3–24 characters: letters, numbers, or underscores" placeholder="your_username" value={profileUsername} onChange={(event) => setProfileUsername(event.target.value)} /><label htmlFor="profile-bio">A little about you</label><textarea id="profile-bio" maxLength={240} value={profileBio} onChange={(event) => setProfileBio(event.target.value)} placeholder="What are you into lately?" /><div className="profile-options"><span><span className="theme-option-icon"><Bookmark size={15} /></span><span><strong>Bookmarked media</strong><small>View hidden &amp; saved items</small></span></span><button type="button" className="text-button" onClick={() => { setMediaInitialView("bookmarked"); setSidebarTab("media"); setMobileChat(false); setModal(null); }}><Bookmark size={13} /> Open</button></div><div className="profile-options"><span><span className="theme-option-icon"><Share2 size={15} /></span><span><strong>Invite &amp; share profile</strong><small>{user.username ? `/u/${user.username}` : "Generate invite link"}</small></span></span><button type="button" className="text-button" onClick={() => { setError(""); setModal("invite"); }}><Share2 size={13} /> Invite</button></div><div className="profile-options"><span><span className="theme-option-icon">◐</span><span><strong>Appearance</strong><small>{themeMode === "system" ? `Auto (${dark ? "Dark" : "Light"})` : themeMode === "dark" ? "Dark mode" : "Light mode"}</small></span></span><div className="theme-segmented" role="radiogroup" aria-label="Appearance theme">{(["system", "light", "dark"] as const).map((mode) => (<button key={mode} type="button" role="radio" aria-checked={themeMode === mode} className={`theme-seg-btn${themeMode === mode ? " theme-seg-active" : ""}`} onClick={() => changeThemeMode(mode)}>{mode === "system" ? "Auto" : mode === "light" ? "Light" : "Dark"}</button>))}</div></div><div className="profile-options"><span><span className="theme-option-icon"><BellRing size={15} /></span><span><strong>Push notifications</strong><small>{notificationPermission === "granted" ? "Enabled" : notificationPermission === "denied" ? "Blocked in browser" : "Off"}</small></span></span><button type="button" className="text-button" onClick={() => { if (notificationPermission === "granted") { showPushNotification(undefined, "vibechat-test"); showToast("Test notification sent."); } else { void enablePushNotifications(); } }}>{notificationPermission === "granted" ? "Test" : "Enable"}</button></div>{!isInstalled ? <div className="profile-options"><span><span className="theme-option-icon"><Smartphone size={15} /></span><span><strong>Install on mobile</strong><small>Create home screen shortcut</small></span></span><button type="button" className="text-button" onClick={() => void triggerInstallApp()}><Download size={13} /> Install</button></div> : null}<div className="profile-options"><span><span className="theme-option-icon"><Clock size={15} /></span><span><strong>App PIN lock</strong><small>{appLockEnabled ? "On launch (enabled)" : "Off"}</small></span></span><div className="applock-inline-controls"><input type="password" inputMode="numeric" maxLength={8} placeholder="4–8 digits" value={appLockPin} onChange={(event) => setAppLockPin(event.target.value.replace(/\D/g, "").slice(0, 8))} className="applock-mini-input" /><button type="button" className="text-button" disabled={appLockBusy || appLockPin.length < 4} onClick={() => { setAppLockBusy(true); void requestJson("/api/app-lock", { method: "POST", body: JSON.stringify({ action: "set", pin: appLockPin }) }).then(() => { setAppLockEnabled(true); setAppLockPin(""); showToast("PIN lock enabled on every launch."); }).catch((c: unknown) => setError(c instanceof Error ? c.message : "Could not save PIN.")).finally(() => setAppLockBusy(false)); }}>Save PIN</button>{appLockEnabled ? <button type="button" className="text-button" disabled={appLockBusy} onClick={() => { setAppLockBusy(true); void requestJson("/api/app-lock", { method: "DELETE" }).then(() => { setAppLockEnabled(false); showToast("PIN lock removed."); }).catch(() => undefined).finally(() => setAppLockBusy(false)); }}>Off</button> : null}</div></div><button className="submit-button" disabled={profileBusy}>{profileBusy ? <LoaderCircle className="spin" size={17} /> : "Save changes"}<ArrowRight size={17} /></button><div className="profile-account-actions"><button type="button" className="add-account-button" onClick={() => handleSignOut("/login")}><UserPlus size={14} /> Add account</button><button type="button" className="logout-button" onClick={() => handleSignOut("/login")}><LogOut size={14} /> Log out</button></div><div className="danger-zone-row"><button type="button" className="admin-danger-btn" onClick={() => { setError(""); setModal("delete-account"); }}><Trash2 size={13} /> Request account deletion</button></div></form>
                      : modal === "shared-profile" ? (
                        <div className="shared-profile-card">
                          {sharedProfileLoading ? (
                            <div className="result-empty"><LoaderCircle className="spin" size={18} /> Loading profile...</div>
                          ) : sharedProfile ? (
                            <>
                              <Avatar name={handleLabel(sharedProfile)} image={sharedProfile.image} />
                              <strong>{handleLabel(sharedProfile)}</strong>
                              {sharedProfile.bio ? <p>{sharedProfile.bio}</p> : <p>VibeChat member</p>}
                              <button
                                type="button"
                                className="primary-button"
                                disabled={sendingRequestTo === sharedProfile.username}
                                onClick={() => {
                                  if (sharedProfile.status === "ACCEPTED" && sharedProfile.conversationId) {
                                    setActiveId(sharedProfile.conversationId);
                                    setSidebarTab("chats");
                                    setMobileChat(true);
                                    setModal(null);
                                  } else if (sharedProfile.status === "PENDING" && sharedProfile.conversationId) {
                                    setActiveId(sharedProfile.conversationId);
                                    setSidebarTab("requests");
                                    setMobileChat(true);
                                    setModal(null);
                                  } else if (sharedProfile.username) {
                                    void startConversation(sharedProfile.username);
                                  }
                                }}
                              >
                                {sharedProfile.status === "ACCEPTED"
                                  ? "Open chat"
                                  : sharedProfile.status === "PENDING"
                                    ? sharedProfile.requestedById === user.id
                                      ? "Request pending"
                                      : "Review request"
                                    : "Add & send request"}
                              </button>
                            </>
                          ) : (
                            <div className="result-empty">This profile link is invalid or the user was not found.</div>
                          )}
                        </div>
                      )
                        : modal === "delete-account" ? (
                          <form className="profile-form" onSubmit={(event) => void submitDeletionRequest(event)}>
                            <p className="auth-description" style={{ marginBottom: 8 }}>
                              Choose a reason and send a message. After submitting, your account will be paused until your request is reviewed.
                            </p>
                            <div className="deletion-radio-group" role="radiogroup" aria-label="Reason for deleting account">
                              {DELETION_REASONS.map((reason) => (
                                <label key={reason} className={`deletion-radio-option${deletionReason === reason ? " deletion-radio-active" : ""}`}>
                                  <input
                                    type="radio"
                                    name="deletion-reason"
                                    value={reason}
                                    checked={deletionReason === reason}
                                    onChange={() => setDeletionReason(reason)}
                                  />
                                  <span>{reason}</span>
                                </label>
                              ))}
                            </div>
                            <label htmlFor="deletion-message">Message</label>
                            <textarea
                              id="deletion-message"
                              rows={3}
                              maxLength={1000}
                              required
                              placeholder="Tell us why you want to delete your account..."
                              value={deletionMessage}
                              onChange={(event) => setDeletionMessage(event.target.value)}
                            />
                            <button className="submit-button" disabled={deletionBusy || !deletionMessage.trim()} style={{ background: "var(--red)" }}>
                              {deletionBusy ? <LoaderCircle className="spin" size={17} /> : "Submit deletion request"}
                              <ArrowRight size={17} />
                            </button>
                            <button type="button" className="text-button" style={{ justifyContent: "center" }} onClick={() => setModal("profile")}>
                              Cancel
                            </button>
                          </form>
                        )
                          : modal === "settings" ? (
                            <form className="profile-form" onSubmit={(event) => void saveMessageSettings(event)}>
                              <p className="auth-description" style={{ marginBottom: 8 }}>
                                Choose when messages in this conversation are automatically removed for both people.
                              </p>
                              <div className="disappear-options">
                                <button
                                  type="button"
                                  className={`disappear-option${settingsMode === "OFF" ? " disappear-option-active" : ""}`}
                                  onClick={() => setSettingsMode("OFF")}
                                >
                                  <strong>Off</strong>
                                  <small>Keep messages until manually deleted.</small>
                                </button>
                                <button
                                  type="button"
                                  className={`disappear-option${settingsMode === "AFTER_SEEN" ? " disappear-option-active" : ""}`}
                                  onClick={() => setSettingsMode("AFTER_SEEN")}
                                >
                                  <strong>Delete after seen</strong>
                                  <small>Remove messages immediately after the recipient reads them.</small>
                                </button>
                                <button
                                  type="button"
                                  className={`disappear-option${settingsMode === "TIMER" ? " disappear-option-active" : ""}`}
                                  onClick={() => setSettingsMode("TIMER")}
                                >
                                  <strong>Delete after timer</strong>
                                  <small>Set how long new messages stay before auto-deleting.</small>
                                </button>
                              </div>
                              {settingsMode === "TIMER" ? (
                                <div className="timer-picker">
                                  <div className="timer-presets">
                                    {[
                                      { label: "10s", value: 10 },
                                      { label: "30s", value: 30 },
                                      { label: "1m", value: 60 },
                                      { label: "5m", value: 300 },
                                      { label: "1h", value: 3600 },
                                      { label: "24h", value: 86400 },
                                      { label: "7d", value: 604800 },
                                    ].map((preset) => (
                                      <button
                                        key={preset.value}
                                        type="button"
                                        className={`timer-preset${settingsSeconds === preset.value ? " timer-preset-active" : ""}`}
                                        onClick={() => setSettingsSeconds(preset.value)}
                                      >
                                        {preset.label}
                                      </button>
                                    ))}
                                  </div>
                                  <label htmlFor="custom-seconds">Custom time (seconds, 5 – 604800)</label>
                                  <input
                                    id="custom-seconds"
                                    type="number"
                                    min={5}
                                    max={604800}
                                    required
                                    value={settingsSeconds}
                                    onChange={(event) => setSettingsSeconds(Math.max(5, Math.min(604800, Number(event.target.value) || 5)))}
                                  />
                                </div>
                              ) : null}
                              <button className="submit-button" disabled={settingsBusy}>
                                {settingsBusy ? <LoaderCircle className="spin" size={17} /> : "Save message settings"}
                                <ArrowRight size={17} />
                              </button>
                            </form>
                          )
                            : <div className="notification-panel">{notifications.length ? notifications.map((notification) => {
                              const label =
                                notification.type === "chat_request"
                                  ? "sent you a message request"
                                  : notification.type === "request_accepted"
                                    ? "approved your message request"
                                    : "sent you a message";
                              return (
                                <button className="notification-row" key={notification.id} onClick={() => {
                                  const conversationId = notification.payload.conversationId;
                                  if (conversationId) {
                                    setSidebarTab(notification.type === "chat_request" ? "requests" : "chats");
                                    setActiveId(conversationId);
                                    setMobileChat(true);
                                  }
                                  setModal(null);
                                }}><Avatar name={handleLabel(notification.actor)} image={notification.actor?.image} small /><span><strong>{handleLabel(notification.actor)} {label}</strong><small>{formatTime(notification.createdAt)}</small></span><i className={!notification.readAt ? "unread-mark" : ""} /></button>
                              );
                            }) : <><Bell size={22} /><strong>You&apos;re all caught up.</strong><span>New messages and requests will show up here.</span></>}<button className="text-button" onClick={() => setModal(null)}>Back to your conversations</button></div>}
        </section>
      </div > : null
      }
      {viewingMedia ? (
        <ProtectedMediaViewer
          media={viewingMedia}
          viewerUsername={handleLabel(user)}
          onClose={() => {
            setViewingMedia(null);
            setMediaRefreshKey((n) => n + 1);
          }}
          onExpired={(expiredId) => {
            setMessages((items) =>
              items.map((msg) => ({
                ...msg,
                attachments: msg.attachments.map((att) =>
                  att.mediaItem?.id === expiredId
                    ? { ...att, mediaItem: { ...att.mediaItem, status: "EXPIRED" } }
                    : att,
                ),
              })),
            );
            setMediaRefreshKey((n) => n + 1);
          }}
          onBookmarked={(_, bookmarked) => {
            setMediaRefreshKey((n) => n + 1);
            showToast(bookmarked ? "Bookmarked and hidden from Media." : "Moved back to Media.");
          }}
        />
      ) : null}
      {callState ? (
        <CallOverlay
          call={callState}
          localStream={localStream}
          remoteStream={remoteStream}
          micMuted={micMuted}
          cameraOff={cameraOff}
          elapsedSeconds={callElapsed}
          onAccept={() => void acceptIncomingCall()}
          onReject={rejectIncomingCall}
          onHangup={hangupCall}
          onToggleMic={toggleMic}
          onToggleCamera={toggleCamera}
        />
      ) : null}
      {toast ? <div className="toast-message"><CheckCircle2Icon />{toast}</div> : null}
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ""}
        description={confirmState?.description ?? ""}
        confirmLabel={confirmState?.confirmLabel ?? "Confirm"}
        danger
        busy={confirmBusy}
        onCancel={() => {
          if (!confirmBusy) setConfirmState(null);
        }}
        onConfirm={() => {
          if (!confirmState || confirmBusy) return;
          setConfirmBusy(true);
          void confirmState
            .onConfirm()
            .then(() => setConfirmState(null))
            .catch((cause: unknown) =>
              setError(cause instanceof Error ? cause.message : "Action failed. Please try again."),
            )
            .finally(() => setConfirmBusy(false));
        }}
      />
      <RealtimeBridge conversationId={activeApproved ? activeId : null} userId={user.id} onEvent={handleRealtimeEvent} onOnlineChange={setOnline} onNotification={handleNotification} onRequestChange={handleRequestChange} onCallSignal={handleCallSignal} onMessageHidden={handleMessageHidden} onAnalyticsUpdated={handleAnalyticsUpdated} />
    </main >
  );
}

function Avatar({ name, image, small = false }: { name?: string | null; image?: string | null; small?: boolean }) {
  return image
    ? <span className={`avatar${small ? " avatar-small" : ""}`} style={{ backgroundImage: `url("${image}")` }} aria-label={name ?? "User"} />
    : <span className={`avatar avatar-initials${small ? " avatar-small" : ""}`} aria-label={name ?? "User"}>{initials(name)}</span>;
}

function CheckCircle2Icon() {
  return <CheckCheck size={17} />;
}

function formatDuration(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h`;
  return `${Math.round(seconds / 86400)}d`;
}

function formatLastSeen(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const day = date.getDate();
  const suffix =
    day >= 11 && day <= 13
      ? "th"
      : day % 10 === 1
        ? "st"
        : day % 10 === 2
          ? "nd"
          : day % 10 === 3
            ? "rd"
            : "th";
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const month = months[date.getMonth()];
  const year = date.getFullYear();
  const hours24 = date.getHours();
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = String(hours24 % 12 || 12).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${day}${suffix} ${month} ${year} ${hours12}:${minutes}${period}`;
}

function handleLabel(person?: { username?: string | null; name?: string | null } | null) {
  if (!person) return "member";
  if (person.username) return `@${person.username}`;
  return person.name ?? "member";
}
