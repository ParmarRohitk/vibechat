"use client";

import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bell,
  Check,
  CheckCheck,
  FileText,
  ImagePlus,
  LoaderCircle,
  LogOut,
  MessageCircle,
  MoreHorizontal,
  Paperclip,
  Plus,
  Search,
  Send,
  Settings,
  Smile,
  Trash2,
  X,
} from "lucide-react";
import { signOut } from "next-auth/react";
import dynamic from "next/dynamic";
import { ChangeEvent, FormEvent, KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

const RealtimeBridge = dynamic(() => import("./realtime-bridge"), { ssr: false });

type User = { id: string; name: string | null; email?: string | null; image?: string | null; lastSeenAt?: string | null };
type Attachment = { id: string; fileName: string; contentType: string; size: number };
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
  replyTo?: { id: string; body: string; sender: { name: string | null } } | null;
  attachments: Attachment[];
  reactions: Reaction[];
  receipts: Receipt[];
};
type Conversation = {
  id: string;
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
  payload: { conversationId?: string };
  createdAt: string;
  readAt: string | null;
  actor: { name: string | null; image: string | null } | null;
};
type Props = { user: { id: string; name: string; email: string; image: string | null } };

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
  const [modal, setModal] = useState<"new" | "profile" | "notifications" | null>(null);
  const [newQuery, setNewQuery] = useState("");
  const [users, setUsers] = useState<User[]>([]);
  const [reply, setReply] = useState<Message | null>(null);
  const [editing, setEditing] = useState("");
  const [editDraft, setEditDraft] = useState("");
  const [messageMenu, setMessageMenu] = useState("");
  const [chatMenu, setChatMenu] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [mobileChat, setMobileChat] = useState(false);
  const [toast, setToast] = useState("");
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [profileName, setProfileName] = useState(initialUser.name);
  const [profileBio, setProfileBio] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const messageScrollRef = useRef<HTMLDivElement>(null);
  const preserveScroll = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = conversations.find((conversation) => conversation.id === activeId) ?? null;
  const partner = active?.member ?? null;
  const loadingMessages = Boolean(activeId && messagesConversationId !== activeId);

  const refreshConversations = useCallback(async (query = "") => {
    const data = await requestJson<{ conversations: Conversation[] }>(
      `/api/conversations${query ? `?search=${encodeURIComponent(query)}` : ""}`,
    );
    setConversations(data.conversations);
    setActiveId((current) =>
      current && data.conversations.some((conversation) => conversation.id === current)
        ? current
        : data.conversations[0]?.id ?? "",
    );
  }, []);

  useEffect(() => {
    let activeEffect = true;
    const themeFrame = requestAnimationFrame(() => setDark(window.localStorage.getItem("vibe-theme") === "dark"));
    requestJson<{ conversations: Conversation[] }>("/api/conversations")
      .then(({ conversations: loaded }) => {
        if (!activeEffect) return;
        setConversations(loaded);
        setActiveId(loaded[0]?.id ?? "");
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load conversations."))
      .finally(() => activeEffect && setLoadingChats(false));
    requestJson<{ unreadCount: number }>("/api/notifications")
      .then(({ unreadCount }) => activeEffect && setUnreadNotifications(unreadCount))
      .catch((cause: unknown) => activeEffect && setError(cause instanceof Error ? cause.message : "Could not load notifications."));
    return () => {
      activeEffect = false;
      cancelAnimationFrame(themeFrame);
    };
  }, []);

  useEffect(() => {
    if (!activeId) return;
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
  }, [activeId]);

  useEffect(() => {
    if (preserveScroll.current) {
      preserveScroll.current = false;
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, typing, activeId]);

  useEffect(() => {
    if (!newQuery.trim()) return;
    const timer = setTimeout(() => {
      requestJson<{ users: User[] }>(`/api/users/search?q=${encodeURIComponent(newQuery)}`)
        .then(({ users: results }) => setUsers(results))
        .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "User search failed."));
    }, 250);
    return () => clearTimeout(timer);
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

  const handleRealtimeEvent = useCallback((event: string, payload: Record<string, unknown>) => {
    if (event === "message:new") {
      const incoming = payload as unknown as Message;
      if (incoming.senderId === user.id) return;
      setMessages((items) => items.some((item) => item.id === incoming.id) ? items : [...items, incoming]);
      if (incoming.conversationId === activeId) {
        void requestJson(`/api/conversations/${incoming.conversationId}/read`, { method: "POST" }).catch(() => undefined);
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
      setMessages((items) => items.map((item) => item.id === payload.id ? { ...item, body: "", deletedAt: new Date().toISOString(), attachments: [] } : item));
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
  }, [activeId, refreshConversations, user.id]);

  const handleNotification = useCallback(() => {
    setUnreadNotifications((count) => count + 1);
    void refreshConversations();
  }, [refreshConversations]);

  const filteredMessages = useMemo(() => {
    if (messageSearch.trim()) {
      return searchResults?.key === messageSearchKey ? searchResults.messages : [];
    }
    const currentMessages = messagesConversationId === activeId ? messages : [];
    return currentMessages;
  }, [activeId, messageSearch, messageSearchKey, messages, messagesConversationId, searchResults]);
  const searchingMessages = Boolean(messageSearch.trim() && searchResults?.key !== messageSearchKey);

  async function sendMessage(event?: FormEvent) {
    event?.preventDefault();
    if (!activeId || active?.blockedByMe || active?.blockedMe || sending || (!draft.trim() && !pendingFiles.length)) return;
    setSending(true);
    setError("");
    try {
      const attachments = await Promise.all(pendingFiles.map(uploadFile));
      const result = await requestJson<{ message: Message; realtimeUnavailable?: boolean }>(
        `/api/conversations/${activeId}/messages`,
        { method: "POST", body: JSON.stringify({ body: draft.trim(), replyToId: reply?.id, attachments }) },
      );
      setMessages((items) => items.some((item) => item.id === result.message.id) ? items : [...items, result.message]);
      setMessagesConversationId(activeId);
      setConversations((items) => items.map((item) => item.id === activeId
        ? { ...item, lastMessage: { id: result.message.id, body: result.message.body, senderId: user.id, senderName: user.name, createdAt: result.message.createdAt, attachments: result.message.attachments.map(({ id, fileName }) => ({ id, fileName })) } }
        : item));
      setDraft("");
      setPendingFiles([]);
      setReply(null);
      setEmojiOpen(false);
      if (result.realtimeUnavailable) showToast("Message sent. Realtime delivery is temporarily unavailable.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send this message.");
    } finally {
      setSending(false);
      inputRef.current?.focus();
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
  function resolveFileContentType(file: File) {
    if (file.type) return file.type;
    const ext = file.name.split(".").pop()?.toLowerCase();
    const fallbackTypes: Record<string, string> = {
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      gif: "image/gif",
      pdf: "application/pdf",
      txt: "text/plain",
      docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    };
    return (ext && fallbackTypes[ext]) || "application/octet-stream";
  }

  async function uploadFile(file: File) {
    const contentType = resolveFileContentType(file);
    const signed = await requestJson<{ uploadUrl: string; key: string; fileName: string; contentType: string; size: number }>(
      "/api/uploads/sign",
      { method: "POST", body: JSON.stringify({ fileName: file.name, contentType, size: file.size }) },
    );
    const response = await fetch(signed.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": contentType },
      body: file,
    });
    if (!response.ok) throw new Error(`Could not upload ${file.name}.`);
    return { key: signed.key, fileName: signed.fileName, contentType: signed.contentType, size: signed.size };
  }

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (pendingFiles.length + selected.length > 5) {
      setError("You can attach up to five files to a message.");
      return;
    }
    if (selected.some((file) => file.size > 15 * 1024 * 1024)) {
      setError("Each attachment must be 15 MB or smaller.");
      return;
    }
    setPendingFiles((files) => [...files, ...selected]);
    setError("");
  }

  function showToast(message: string) {
    setToast(message);
    setTimeout(() => setToast(""), 3000);
  }

  async function startConversation(email: string) {
    try {
      const result = await requestJson<{ id: string }>("/api/conversations", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      await refreshConversations();
      setActiveId(result.id);
      setMobileChat(true);
      setModal(null);
      setNewQuery("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start this conversation.");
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
    if (!activeId) return;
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
    void sendTyping(value.length > 0);
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => void sendTyping(false), 1800);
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

  async function deleteConversation() {
    if (!activeId || !window.confirm("Delete this conversation and all of its messages for everyone?")) return;
    try {
      await requestJson(`/api/conversations/${activeId}`, { method: "DELETE" });
      setActiveId("");
      setMessages([]);
      await refreshConversations();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete the conversation.");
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
    try {
      const result = await requestJson<{ user: { name: string; image: string | null } }>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({ name: profileName, bio: profileBio, image: user.image }),
      });
      setUser((current) => ({ ...current, name: result.user.name, image: result.user.image }));
      showToast("Your profile is up to date.");
      setModal(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update your profile.");
    } finally {
      setProfileBusy(false);
    }
  }

  function changeTheme() {
    setDark((value) => {
      const next = !value;
      window.localStorage.setItem("vibe-theme", next ? "dark" : "light");
      return next;
    });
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

  async function deleteMessage(message: Message) {
    if (!window.confirm("Delete this message for everyone?")) return;
    try {
      await requestJson(`/api/messages/${message.id}`, { method: "DELETE" });
      setMessages((items) => items.map((item) => item.id === message.id ? { ...item, body: "", deletedAt: new Date().toISOString(), attachments: [] } : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete message.");
    }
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
              <button className="icon-button subtle" onClick={() => {
                setModal("notifications");
                void requestJson<{ notifications: NotificationItem[]; unreadCount: number }>("/api/notifications")
                  .then(({ notifications: items }) => setNotifications(items))
                  .then(() => requestJson("/api/notifications", { method: "POST" }))
                  .then(() => setUnreadNotifications(0))
                  .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load notifications."));
              }} aria-label="Notifications"><Bell size={18} />{unreadNotifications > 0 ? <i className="notification-dot" /> : null}</button>
        </div>
        <div className="profile-strip">
          <Avatar name={user.name} image={user.image} />
          <div className="profile-strip-copy"><strong>{user.name}</strong><span>My account</span></div>
          <button className="icon-button subtle" aria-label="Profile settings" onClick={() => {
            setProfileName(user.name);
            setModal("profile");
            void requestJson<{ user: { bio: string | null } }>("/api/profile")
              .then(({ user: profile }) => setProfileBio(profile.bio ?? ""))
              .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load your profile."));
          }}><Settings size={17} /></button>
        </div>
        <div className="conversations-heading"><div><span className="section-eyebrow">YOUR SPACE</span><h2>Messages <span>{conversations.length || ""}</span></h2></div><button className="new-chat-button" onClick={() => setModal("new")} aria-label="Start a conversation"><Plus size={19} /></button></div>
        <div className="conversation-search"><Search size={16} /><input placeholder="Find a conversation" value={search} onChange={(event) => void searchConversations(event.target.value)} /><kbd>⌘ K</kbd></div>
        <div className="conversation-list">
          {loadingChats ? <div className="conversation-skeletons">{[1, 2, 3, 4].map((item) => <div className="skeleton-row" key={item}><i /><span><b /><b /></span></div>)}</div> : conversations.length ? conversations.map((conversation) => (
            <button key={conversation.id} className={`conversation-row${conversation.id === activeId ? " conversation-active" : ""}`} onClick={() => { setActiveId(conversation.id); setMobileChat(true); setMessageSearch(""); }}>
              <span className="avatar-wrap"><Avatar name={conversation.member?.name} image={conversation.member?.image} /><i className={`presence-dot${conversation.member && online.includes(conversation.member.id) ? " is-online" : ""}`} /></span>
              <span className="conversation-copy"><span className="conversation-name-line"><strong>{conversation.member?.name ?? "Conversation"}</strong><time>{conversation.lastMessage ? formatTime(conversation.lastMessage.createdAt) : ""}</time></span><span className="conversation-preview">{conversation.lastMessage?.body || (conversation.lastMessage?.attachments.length ? "Shared a file" : "Start the conversation")}</span></span>
              {conversation.unreadCount > 0 ? <span className="unread-pill">{conversation.unreadCount}</span> : null}
            </button>
          )) : <div className="empty-sidebar"><span className="empty-icon"><MessageCircle size={19} /></span><strong>{search ? "No matches" : "It's quiet in here"}</strong><p>{search ? "Try another name." : "Start a conversation with someone you know."}</p>{!search ? <button onClick={() => setModal("new")}>Find someone <ArrowUp size={14} /></button> : null}</div>}
        </div>
        <div className="sidebar-bottom">
          <div className="sidebar-tip"><span>✦</span><p><strong>A little kindness goes a long way.</strong><br />Make this a good corner of the internet.</p></div>
          <button className="logout-button" onClick={() => void signOut({ redirectTo: "/login" })}><LogOut size={16} />Sign out</button>
        </div>
      </aside>

      <section className={`chat-panel${mobileChat ? " chat-visible-mobile" : ""}`}>
        {active && partner ? <>
          <header className="chat-header">
            <button className="icon-button back-mobile" onClick={() => setMobileChat(false)} aria-label="Back to conversations"><ArrowLeft size={19} /></button>
            <Avatar name={partner.name} image={partner.image} />
            <div className="chat-header-info"><strong>{partner.name}</strong><span className={online.includes(partner.id) ? "online-label" : ""}>{online.includes(partner.id) ? "online now" : "A conversation with your person"}</span></div>
            <div className="chat-header-actions">
              <label className="header-search"><Search size={17} /><input placeholder="Search in chat" value={messageSearch} onChange={(event) => setMessageSearch(event.target.value)} /></label>
              <div className="menu-anchor"><button className="icon-button" aria-label="Conversation options" onClick={() => setChatMenu((value) => !value)}><MoreHorizontal size={20} /></button>{chatMenu ? <div className="action-menu chat-action-menu"><button onClick={() => void toggleBlock()} disabled={active.blockedMe}>{active.blockedByMe ? "Unblock person" : active.blockedMe ? "This person blocked you" : "Block person"}</button><button className="danger-menu-item" onClick={() => void deleteConversation()}><Trash2 size={14} />Delete conversation</button></div> : null}</div>
            </div>
          </header>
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
                        {editing === message.id ? <div className="edit-message"><textarea value={editDraft} onChange={(event) => setEditDraft(event.target.value)} /><div><button onClick={() => setEditing("")}>Cancel</button><button onClick={() => void editMessage(message)}>Save</button></div></div> : <div className={`message-bubble${message.deletedAt ? " message-deleted" : ""}`}>
                          {message.body ? <p>{message.body}</p> : null}
                          {!message.deletedAt ? message.attachments.map((file) => <a className="attachment-card" href={`/api/attachments/${file.id}`} key={file.id} target="_blank" rel="noreferrer">{file.contentType.startsWith("image/") ? <ImagePlus size={17} /> : <FileText size={17} />}<span><strong>{file.fileName}</strong><small>{(file.size / 1024 / 1024).toFixed(1)} MB</small></span><ArrowDown size={15} /></a>) : null}
                          {message.deletedAt ? <p className="deleted-copy">This message was deleted</p> : null}
                        </div>}
                        {!message.deletedAt ? <div className="message-meta"><time>{formatTime(message.createdAt)}</time>{message.editedAt ? <span>edited</span> : null}{mine ? <span className="receipt-icon" title={receipt?.readAt ? "Read" : receipt?.deliveredAt ? "Delivered" : "Sent"}>{receipt?.readAt ? <CheckCheck size={14} /> : receipt?.deliveredAt ? <CheckCheck size={14} /> : <Check size={14} />}</span> : null}</div> : null}
                        {message.reactions.length ? <div className="reaction-list">{Array.from(new Set(message.reactions.map((reaction) => reaction.emoji))).map((emoji) => {
                          const reactions = message.reactions.filter((reaction) => reaction.emoji === emoji);
                          return <button className={reactions.some((reaction) => reaction.userId === user.id) ? "reaction-active" : ""} key={emoji} onClick={() => void toggleReaction(message, emoji)}>{emoji} <span>{reactions.length}</span></button>;
                        })}</div> : null}
                      </div>
                      <div className="message-actions">
                        {!message.deletedAt ? <>
                          <button aria-label="React with a heart" onClick={() => void toggleReaction(message, "❤️")}>♥</button>
                          <button aria-label="Reply to message" onClick={() => { setReply(message); inputRef.current?.focus(); }}><ArrowLeft size={14} /></button>
                          {mine ? <div className="menu-anchor"><button aria-label="More message actions" onClick={() => setMessageMenu((current) => current === message.id ? "" : message.id)}><MoreHorizontal size={15} /></button>{messageMenu === message.id ? <div className="action-menu message-action-menu"><button onClick={() => { setEditing(message.id); setEditDraft(message.body); setMessageMenu(""); }}>Edit message</button><button className="danger-menu-item" onClick={() => { setMessageMenu(""); void deleteMessage(message); }}><Trash2 size={13} />Delete message</button></div> : null}</div> : null}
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
              <label className="composer-icon" aria-label="Attach files"><Paperclip size={19} /><input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => void handleFiles(event)} /></label>
              <textarea ref={inputRef} rows={1} disabled={active.blockedByMe || active.blockedMe} placeholder={active.blockedByMe || active.blockedMe ? "Messaging is unavailable" : `Write something to ${partner.name?.split(" ")[0] ?? "them"}...`} value={draft} onChange={(event) => onDraftChange(event.target.value)} onKeyDown={handleComposerKey} maxLength={5000} />
              <div className="composer-tools">
                <div className="emoji-anchor"><button type="button" className={`composer-icon${emojiOpen ? " active-tool" : ""}`} onClick={() => setEmojiOpen((value) => !value)} aria-label="Choose an emoji"><Smile size={19} /></button>{emojiOpen ? <div className="emoji-picker">{["😊", "😂", "🥰", "❤️", "👍", "✨", "🎉", "👀"].map((emoji) => <button key={emoji} type="button" onClick={() => { setDraft((value) => `${value}${emoji}`); inputRef.current?.focus(); }}>{emoji}</button>)}</div> : null}</div>
                  <button className={`send-button${draft.trim() || pendingFiles.length ? " send-ready" : ""}`} type="submit" disabled={sending || active.blockedByMe || active.blockedMe || (!draft.trim() && !pendingFiles.length)} aria-label="Send message">{sending ? <LoaderCircle className="spin" size={17} /> : <Send size={17} />}</button>
              </div>
            </form>
            <div className="composer-footnote">Press <kbd>Enter</kbd> to send <span>·</span> <kbd>Shift + Enter</kbd> for a new line</div>
          </div>
        </> : <div className="no-chat">
          <div className="no-chat-top"><MessageCircle size={18} /> good things happen here</div>
          <div className="no-chat-center"><div className="no-chat-art"><span>✳</span><MessageCircle size={39} /></div><span className="section-eyebrow">A LITTLE SPACE FOR YOUR PEOPLE</span><h1>Your conversations,<br />all in one place.</h1><p>Choose someone from your list or start a fresh conversation. The good stuff starts with a hello.</p><button className="primary-button" onClick={() => setModal("new")}><Plus size={17} /> Start a conversation</button><div className="no-chat-caption"><span /> private by design <span /> made for real life <span /></div></div>
          <div className="no-chat-bottom"><span>VibeChat</span><span>A quieter corner of the internet.</span></div>
        </div>}
      </section>

      {modal ? <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setModal(null)}>
        <section className="modal-card" role="dialog" aria-modal="true" aria-label={modal === "new" ? "New conversation" : modal === "profile" ? "Profile settings" : "Notifications"}>
          <div className="modal-heading"><div><span className="section-eyebrow">{modal === "new" ? "FIND YOUR PEOPLE" : modal === "profile" ? "MAKE IT YOURS" : "STAY IN THE LOOP"}</span><h2>{modal === "new" ? "New conversation" : modal === "profile" ? "Your profile" : "Notifications"}</h2></div><button className="icon-button" onClick={() => setModal(null)} aria-label="Close dialog"><X size={19} /></button></div>
          {modal === "new" ? <div className="new-conversation"><p>Look up a VibeChat member by name or email to start a private chat.</p><div className="modal-search"><Search size={17} /><input autoFocus value={newQuery} onChange={(event) => { setNewQuery(event.target.value); if (!event.target.value) setUsers([]); }} placeholder="Search people..." /></div><div className="user-results">{newQuery.trim() ? users.map((person) => <button key={person.id} onClick={() => void startConversation(person.email ?? "")}><Avatar name={person.name} image={person.image} /><span><strong>{person.name}</strong><small>{person.email}</small></span><ArrowRight size={17} /></button>) : null}{newQuery.length > 1 && !users.length ? <div className="result-empty">No people found yet. Check the spelling and try again.</div> : null}</div></div>
            : modal === "profile" ? <form className="profile-form" onSubmit={(event) => void saveProfile(event)}><div className="profile-preview"><Avatar name={user.name} image={user.image} /><span><strong>{user.email}</strong><small>Your profile is visible to people you chat with.</small></span></div><label htmlFor="profile-name">Display name</label><input id="profile-name" minLength={2} maxLength={60} required value={profileName} onChange={(event) => setProfileName(event.target.value)} /><label htmlFor="profile-bio">A little about you</label><textarea id="profile-bio" maxLength={240} value={profileBio} onChange={(event) => setProfileBio(event.target.value)} placeholder="What are you into lately?" /><div className="profile-options"><span><span className="theme-option-icon">◐</span><span><strong>Appearance</strong><small>{dark ? "Dark mode" : "Light mode"}</small></span></span><button type="button" className={`toggle-switch${dark ? " toggle-on" : ""}`} onClick={changeTheme} aria-label="Toggle dark mode"><i /></button></div><button className="submit-button" disabled={profileBusy}>{profileBusy ? <LoaderCircle className="spin" size={17} /> : "Save changes"}<ArrowRight size={17} /></button></form>
            : <div className="notification-panel">{notifications.length ? notifications.map((notification) => <button className="notification-row" key={notification.id} onClick={() => {
              const conversationId = notification.payload.conversationId;
              if (conversationId) {
                setActiveId(conversationId);
                setMobileChat(true);
              }
              setModal(null);
            }}><Avatar name={notification.actor?.name} image={notification.actor?.image} small /><span><strong>{notification.actor?.name ?? "Someone"} sent you a message</strong><small>{formatTime(notification.createdAt)}</small></span><i className={!notification.readAt ? "unread-mark" : ""} /></button>) : <><Bell size={22} /><strong>You&apos;re all caught up.</strong><span>New messages from your people will show up here.</span></>}<button className="text-button" onClick={() => setModal(null)}>Back to your conversations</button></div>}
        </section>
      </div> : null}
      {toast ? <div className="toast-message"><CheckCircle2Icon />{toast}</div> : null}
      <RealtimeBridge conversationId={activeId || null} userId={user.id} onEvent={handleRealtimeEvent} onOnlineChange={setOnline} onNotification={handleNotification} />
    </main>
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
