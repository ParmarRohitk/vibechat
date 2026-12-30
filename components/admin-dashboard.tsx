"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  LoaderCircle,
  LogOut,
  Mail,
  MessageSquare,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";

type AdminStats = {
  totalUsers: number;
  verifiedUsers: number;
  totalConversations: number;
  pendingRequests: number;
  acceptedConversations: number;
  declinedRequests: number;
  totalMessages: number;
  totalNotifications: number;
  totalAttachments: number;
  totalBlocks: number;
  pendingDeletionRequests: number;
};

type AdminDeletionMessage = {
  id: string;
  senderRole: string;
  body: string;
  createdAt: string;
};

type AdminDeletionRequest = {
  id: string;
  userId: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
  user: { id: string; name: string | null; username: string | null; email: string | null };
  messages: AdminDeletionMessage[];
};

type AdminUser = {
  id: string;
  name: string | null;
  username: string | null;
  email: string | null;
  emailVerified: string | null;
  image: string | null;
  bio: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  providers: string[];
  counts: {
    memberships: number;
    messages: number;
    blocks: number;
    notifications: number;
  };
};

type AdminConversation = {
  id: string;
  status: "PENDING" | "ACCEPTED" | "DECLINED";
  requestedById: string | null;
  createdAt: string;
  updatedAt: string;
  members: { user: { id: string; name: string | null; username: string | null; email: string | null } }[];
  _count: { messages: number };
};

type AdminMessage = {
  id: string;
  conversationId: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  sender: { id: string; name: string | null; username: string | null; email: string | null };
  _count: { attachments: number; reactions: number };
};

type AdminBlock = {
  blockerId: string;
  blockedId: string;
  createdAt: string;
  blocker: { id: string; name: string | null; username: string | null; email: string | null };
  blocked: { id: string; name: string | null; username: string | null; email: string | null };
};

type Overview = {
  adminEmail: string;
  stats: AdminStats;
  users: AdminUser[];
  conversations: AdminConversation[];
  messages: AdminMessage[];
  blocks: AdminBlock[];
  deletionRequests: AdminDeletionRequest[];
};

type Tab = "users" | "conversations" | "messages" | "blocks" | "deletions";

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error ?? "Request failed. Please try again.");
  }
  return data as T;
}

function fmtDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function AdminDashboard({
  adminEmail,
  initialAuthenticated,
}: {
  adminEmail: string;
  initialAuthenticated: boolean;
}) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [email, setEmail] = useState(adminEmail);
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const [overview, setOverview] = useState<Overview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [tab, setTab] = useState<Tab>("users");
  const [search, setSearch] = useState("");
  const [actionBusyKey, setActionBusyKey] = useState("");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    setError("");
    try {
      const data = await jsonRequest<Overview>("/api/admin/overview");
      setOverview(data);
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : "Could not load admin data.";
      if (msg.toLowerCase().includes("authentication")) {
        setAuthenticated(false);
        setOverview(null);
      }
      setError(msg);
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    let cancelled = false;
    jsonRequest<Overview>("/api/admin/overview")
      .then((data) => {
        if (!cancelled) setOverview(data);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        const msg = cause instanceof Error ? cause.message : "Could not load admin data.";
        if (msg.toLowerCase().includes("authentication")) {
          setAuthenticated(false);
          setOverview(null);
        }
        setError(msg);
      });
    return () => {
      cancelled = true;
    };
  }, [authenticated]);

  async function sendOtp(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const res = await jsonRequest<{ message: string }>("/api/admin/auth/send-otp", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setOtpSent(true);
      setStatus(res.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send OTP.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyOtp(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await jsonRequest<{ authenticated: boolean }>("/api/admin/auth/verify-otp", {
        method: "POST",
        body: JSON.stringify({ email, otp }),
      });
      setAuthenticated(true);
      setOtp("");
      setOtpSent(false);
      setStatus("Admin verified.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Invalid OTP.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    try {
      await jsonRequest("/api/admin/auth/logout", { method: "POST" });
      setAuthenticated(false);
      setOverview(null);
      setOtp("");
      setOtpSent(false);
      setStatus("Signed out of admin console.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteUser(user: AdminUser) {
    const label = user.username ? `@${user.username}` : user.email || user.id;
    if (!window.confirm(`Permanently remove user ${label} and all of their conversations and messages?`)) return;
    setActionBusyKey(`user:${user.id}`);
    setError("");
    try {
      await jsonRequest(`/api/admin/users/${user.id}`, { method: "DELETE" });
      setStatus(`Removed user ${label}.`);
      await loadOverview();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove user.");
    } finally {
      setActionBusyKey("");
    }
  }

  async function updateConversationStatus(id: string, nextStatus: "ACCEPTED" | "DECLINED") {
    setActionBusyKey(`conv-status:${id}`);
    setError("");
    try {
      await jsonRequest(`/api/admin/conversations/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setStatus(`Updated conversation status to ${nextStatus}.`);
      await loadOverview();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update conversation.");
    } finally {
      setActionBusyKey("");
    }
  }

  async function deleteConversation(id: string) {
    if (!window.confirm("Delete this conversation and all messages in it?")) return;
    setActionBusyKey(`conv-del:${id}`);
    setError("");
    try {
      await jsonRequest(`/api/admin/conversations/${id}`, { method: "DELETE" });
      setStatus("Conversation deleted.");
      await loadOverview();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete conversation.");
    } finally {
      setActionBusyKey("");
    }
  }

  async function deleteMessage(id: string) {
    if (!window.confirm("Permanently delete this message?")) return;
    setActionBusyKey(`msg:${id}`);
    setError("");
    try {
      await jsonRequest(`/api/admin/messages/${id}`, { method: "DELETE" });
      setStatus("Message deleted.");
      await loadOverview();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete message.");
    } finally {
      setActionBusyKey("");
    }
  }

  async function handleDeletionAction(
    req: AdminDeletionRequest,
    action: "message" | "approve" | "reject",
  ) {
    const draftMsg = (replyDrafts[req.id] ?? "").trim();
    if (action === "message" && !draftMsg) return;
    const label = req.user.username ? `@${req.user.username}` : req.user.email || req.userId;
    if (action === "approve" && !window.confirm(`Approve deletion and permanently remove ${label} and all of their data?`)) {
      return;
    }
    setActionBusyKey(`delreq:${req.id}:${action}`);
    setError("");
    try {
      await jsonRequest(`/api/admin/deletion-requests/${req.id}`, {
        method: "POST",
        body: JSON.stringify({
          action,
          ...(draftMsg ? { message: draftMsg } : {}),
        }),
      });
      if (action === "message" || action === "reject") {
        setReplyDrafts((prev) => ({ ...prev, [req.id]: "" }));
      }
      setStatus(
        action === "approve"
          ? `Approved deletion & removed ${label}.`
          : action === "reject"
            ? `Rejected request & restored access for ${label}.`
            : `Sent support message to ${label}.`,
      );
      await loadOverview();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not process deletion request.");
    } finally {
      setActionBusyKey("");
    }
  }

  async function removeBlock(block: AdminBlock) {
    setActionBusyKey(`block:${block.blockerId}:${block.blockedId}`);
    setError("");
    try {
      await jsonRequest("/api/admin/blocks", {
        method: "DELETE",
        body: JSON.stringify({ blockerId: block.blockerId, blockedId: block.blockedId }),
      });
      setStatus("Block removed.");
      await loadOverview();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove block.");
    } finally {
      setActionBusyKey("");
    }
  }

  const normalizedQuery = search.trim().toLowerCase();

  const filteredUsers = useMemo(() => {
    if (!overview) return [];
    if (!normalizedQuery) return overview.users;
    return overview.users.filter((u) =>
      [u.name, u.username, u.email, u.id]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(normalizedQuery)),
    );
  }, [overview, normalizedQuery]);

  const filteredConversations = useMemo(() => {
    if (!overview) return [];
    if (!normalizedQuery) return overview.conversations;
    return overview.conversations.filter((c) => {
      const memberText = c.members
        .map((m) => [m.user.name, m.user.username, m.user.email].filter(Boolean).join(" "))
        .join(" ");
      return `${c.id} ${c.status} ${memberText}`.toLowerCase().includes(normalizedQuery);
    });
  }, [overview, normalizedQuery]);

  const filteredMessages = useMemo(() => {
    if (!overview) return [];
    if (!normalizedQuery) return overview.messages;
    return overview.messages.filter((m) =>
      `${m.body} ${m.sender.name ?? ""} ${m.sender.username ?? ""} ${m.sender.email ?? ""}`
        .toLowerCase()
        .includes(normalizedQuery),
    );
  }, [overview, normalizedQuery]);

  const filteredBlocks = useMemo(() => {
    if (!overview) return [];
    if (!normalizedQuery) return overview.blocks;
    return overview.blocks.filter((b) =>
      `${b.blocker.name ?? ""} ${b.blocker.username ?? ""} ${b.blocker.email ?? ""} ${b.blocked.name ?? ""} ${b.blocked.username ?? ""} ${b.blocked.email ?? ""}`
        .toLowerCase()
        .includes(normalizedQuery),
    );
  }, [overview, normalizedQuery]);

  const filteredDeletionRequests = useMemo(() => {
    if (!overview) return [];
    if (!normalizedQuery) return overview.deletionRequests;
    return overview.deletionRequests.filter((r) => {
      const msgText = r.messages.map((m) => m.body).join(" ");
      return `${r.user.name ?? ""} ${r.user.username ?? ""} ${r.user.email ?? ""} ${r.reason} ${r.status} ${msgText}`
        .toLowerCase()
        .includes(normalizedQuery);
    });
  }, [overview, normalizedQuery]);

  if (!authenticated) {
    return (
      <main className="admin-auth-page">
        <section className="admin-auth-card">
          <div className="admin-auth-header">
            <span className="brand-mark"><Shield size={20} /></span>
            <div>
              <span className="section-eyebrow">VIBECHAT ADMINISTRATION</span>
              <h1>Admin OTP Sign-In</h1>
            </div>
          </div>
          <p className="auth-description">
            Restricted console. Enter the authorized admin email to receive a 6-digit one-time verification code.
          </p>

          {status ? <div className="form-message success-message"><CheckCircle2 size={16} />{status}</div> : null}
          {error ? <div className="form-message error-message" role="alert">{error}</div> : null}

          {!otpSent ? (
            <form className="auth-form" onSubmit={(event) => void sendOtp(event)}>
              <label htmlFor="admin-email">Admin email</label>
              <div className="input-wrap">
                <Mail size={17} />
                <input
                  id="admin-email"
                  type="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="prkdesign01@gmail.com"
                />
              </div>
              <button className="submit-button" disabled={busy}>
                {busy ? <LoaderCircle className="spin" size={17} /> : "Send OTP"}
              </button>
            </form>
          ) : (
            <form className="auth-form" onSubmit={(event) => void verifyOtp(event)}>
              <label htmlFor="admin-otp">6-digit OTP code</label>
              <div className="input-wrap">
                <ShieldCheck size={17} />
                <input
                  id="admin-otp"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  autoFocus
                  value={otp}
                  onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="123456"
                />
              </div>
              <button className="submit-button" disabled={busy || otp.length !== 6}>
                {busy ? <LoaderCircle className="spin" size={17} /> : "Verify & enter admin"}
              </button>
              <button
                type="button"
                className="text-button admin-resend-btn"
                disabled={busy}
                onClick={() => {
                  setOtpSent(false);
                  setOtp("");
                  setStatus("");
                  setError("");
                }}
              >
                Send a new OTP
              </button>
            </form>
          )}

          <div className="admin-auth-footer">
            <Link href="/login" className="back-link"><ArrowLeft size={14} /> Back to VibeChat</Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="admin-page">
      <header className="admin-topbar">
        <div className="admin-topbar-brand">
          <span className="brand-mark"><ShieldCheck size={19} /></span>
          <div>
            <strong>VibeChat Admin Console</strong>
            <span>{overview?.adminEmail ?? adminEmail}</span>
          </div>
        </div>
        <div className="admin-topbar-actions">
          <button type="button" className="text-button" onClick={() => void loadOverview()} disabled={loadingOverview}>
            <RefreshCw size={14} className={loadingOverview ? "spin" : ""} /> Refresh
          </button>
          <Link href="/chat" className="text-button"><MessageSquare size={14} /> Open Chat</Link>
          <button type="button" className="text-button admin-logout-btn" onClick={() => void logout()} disabled={busy}>
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </header>

      <div className="admin-content">
        {status ? <div className="form-message success-message"><CheckCircle2 size={16} />{status}</div> : null}
        {error ? <div className="form-message error-message" role="alert">{error}</div> : null}

        {overview ? (
          <section className="admin-stats-grid">
            <div className="admin-stat-card"><span>Total Users</span><strong>{overview.stats.totalUsers}</strong><small>{overview.stats.verifiedUsers} verified / OAuth</small></div>
            <div className="admin-stat-card"><span>Conversations</span><strong>{overview.stats.totalConversations}</strong><small>{overview.stats.acceptedConversations} approved</small></div>
            <div className="admin-stat-card"><span>Pending Requests</span><strong>{overview.stats.pendingRequests}</strong><small>{overview.stats.declinedRequests} declined</small></div>
            <div className="admin-stat-card"><span>Messages</span><strong>{overview.stats.totalMessages}</strong><small>{overview.stats.totalAttachments} attachments</small></div>
            <div className="admin-stat-card"><span>Notifications</span><strong>{overview.stats.totalNotifications}</strong><small>{overview.stats.totalBlocks} blocked pairs</small></div>
            <div className="admin-stat-card"><span>Deletion Requests</span><strong>{overview.stats.pendingDeletionRequests}</strong><small>{overview.deletionRequests.length} total</small></div>
          </section>
        ) : null}

        <div className="admin-toolbar">
          <div className="admin-tabs" role="tablist">
            <button type="button" className={`admin-tab${tab === "users" ? " admin-tab-active" : ""}`} onClick={() => setTab("users")}>
              <Users size={14} /> Users <span>{overview?.users.length ?? 0}</span>
            </button>
            <button type="button" className={`admin-tab${tab === "conversations" ? " admin-tab-active" : ""}`} onClick={() => setTab("conversations")}>
              Conversations <span>{overview?.conversations.length ?? 0}</span>
            </button>
            <button type="button" className={`admin-tab${tab === "messages" ? " admin-tab-active" : ""}`} onClick={() => setTab("messages")}>
              Messages <span>{overview?.messages.length ?? 0}</span>
            </button>
            <button type="button" className={`admin-tab${tab === "blocks" ? " admin-tab-active" : ""}`} onClick={() => setTab("blocks")}>
              Blocks <span>{overview?.blocks.length ?? 0}</span>
            </button>
            <button type="button" className={`admin-tab${tab === "deletions" ? " admin-tab-active" : ""}`} onClick={() => setTab("deletions")}>
              Deletion Requests <span>{overview?.stats.pendingDeletionRequests ?? 0}</span>
            </button>
          </div>
          <div className="admin-search">
            <Search size={15} />
            <input
              placeholder="Search users, emails, usernames, messages..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </div>

        <section className="admin-table-card">
          {loadingOverview && !overview ? (
            <div className="admin-empty"><LoaderCircle className="spin" size={20} /> Loading records...</div>
          ) : tab === "users" ? (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Username</th>
                    <th>Email</th>
                    <th>Auth / Status</th>
                    <th>Activity</th>
                    <th>Joined</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((u) => (
                    <tr key={u.id}>
                      <td><strong>{u.name ?? "Unnamed"}</strong><small className="admin-muted-cell">{u.id}</small></td>
                      <td>{u.username ? `@${u.username}` : <span className="admin-pill">not set</span>}</td>
                      <td>{u.email ?? "—"}</td>
                      <td>
                        <span className={`admin-pill${u.emailVerified || u.providers.length ? " admin-pill-ok" : ""}`}>
                          {u.providers.length ? u.providers.join(", ") : u.emailVerified ? "verified" : "unverified"}
                        </span>
                      </td>
                      <td>{u.counts.memberships} chats · {u.counts.messages} msgs</td>
                      <td>{fmtDate(u.createdAt)}</td>
                      <td>
                        <button
                          type="button"
                          className="admin-danger-btn"
                          disabled={actionBusyKey === `user:${u.id}`}
                          onClick={() => void deleteUser(u)}
                        >
                          <Trash2 size={13} /> {actionBusyKey === `user:${u.id}` ? "Removing..." : "Remove"}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!filteredUsers.length ? (
                    <tr><td colSpan={7} className="admin-empty">No users found.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          ) : tab === "conversations" ? (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Members</th>
                    <th>Status</th>
                    <th>Messages</th>
                    <th>Updated</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredConversations.map((c) => (
                    <tr key={c.id}>
                      <td>
                        {c.members.map((m) => (
                          <div key={m.user.id}>
                            <strong>{m.user.name ?? "User"}</strong>{" "}
                            <span className="admin-muted-inline">
                              {m.user.username ? `@${m.user.username}` : m.user.email}
                            </span>
                          </div>
                        ))}
                      </td>
                      <td>
                        <span className={`admin-pill${c.status === "ACCEPTED" ? " admin-pill-ok" : c.status === "DECLINED" ? " admin-pill-bad" : ""}`}>
                          {c.status}
                        </span>
                      </td>
                      <td>{c._count.messages}</td>
                      <td>{fmtDate(c.updatedAt)}</td>
                      <td>
                        <div className="admin-row-actions">
                          {c.status !== "ACCEPTED" ? (
                            <button
                              type="button"
                              className="request-approve-btn"
                              disabled={actionBusyKey === `conv-status:${c.id}`}
                              onClick={() => void updateConversationStatus(c.id, "ACCEPTED")}
                            >
                              Approve
                            </button>
                          ) : null}
                          {c.status === "PENDING" ? (
                            <button
                              type="button"
                              className="request-decline-btn"
                              disabled={actionBusyKey === `conv-status:${c.id}`}
                              onClick={() => void updateConversationStatus(c.id, "DECLINED")}
                            >
                              Decline
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="admin-danger-btn"
                            disabled={actionBusyKey === `conv-del:${c.id}`}
                            onClick={() => void deleteConversation(c.id)}
                          >
                            <Trash2 size={13} /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!filteredConversations.length ? (
                    <tr><td colSpan={5} className="admin-empty">No conversations found.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          ) : tab === "messages" ? (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Sender</th>
                    <th>Message</th>
                    <th>Meta</th>
                    <th>Sent</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMessages.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <strong>{m.sender.name ?? "User"}</strong>
                        <small className="admin-muted-cell">{m.sender.username ? `@${m.sender.username}` : m.sender.email}</small>
                      </td>
                      <td className="admin-msg-cell">
                        {m.deletedAt ? <em>(deleted)</em> : m.body || <em>(attachment only)</em>}
                      </td>
                      <td>{m._count.attachments} files · {m._count.reactions} reactions</td>
                      <td>{fmtDate(m.createdAt)}</td>
                      <td>
                        <button
                          type="button"
                          className="admin-danger-btn"
                          disabled={actionBusyKey === `msg:${m.id}`}
                          onClick={() => void deleteMessage(m.id)}
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!filteredMessages.length ? (
                    <tr><td colSpan={5} className="admin-empty">No messages found.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          ) : tab === "blocks" ? (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Blocker</th>
                    <th>Blocked User</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredBlocks.map((b) => (
                    <tr key={`${b.blockerId}:${b.blockedId}`}>
                      <td><strong>{b.blocker.name ?? "User"}</strong><small className="admin-muted-cell">{b.blocker.username ? `@${b.blocker.username}` : b.blocker.email}</small></td>
                      <td><strong>{b.blocked.name ?? "User"}</strong><small className="admin-muted-cell">{b.blocked.username ? `@${b.blocked.username}` : b.blocked.email}</small></td>
                      <td>{fmtDate(b.createdAt)}</td>
                      <td>
                        <button
                          type="button"
                          className="request-decline-btn"
                          disabled={actionBusyKey === `block:${b.blockerId}:${b.blockedId}`}
                          onClick={() => void removeBlock(b)}
                        >
                          Unblock
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!filteredBlocks.length ? (
                    <tr><td colSpan={4} className="admin-empty">No blocked pairs found.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="admin-deletions-list">
              {filteredDeletionRequests.map((req) => (
                <article key={req.id} className="admin-deletion-card">
                  <div className="admin-deletion-head">
                    <div>
                      <strong>{req.user.username ? `@${req.user.username}` : req.user.name ?? "User"}</strong>
                      <small className="admin-muted-cell">{req.user.email} · Reason: {req.reason}</small>
                    </div>
                    <span className={`admin-pill${req.status === "REJECTED" ? " admin-pill-ok" : req.status === "PENDING" ? " admin-pill-bad" : ""}`}>
                      {req.status}
                    </span>
                  </div>
                  <div className="admin-deletion-messages">
                    {req.messages.map((m) => (
                      <div key={m.id} className={`deletion-msg${m.senderRole === "ADMIN" ? " deletion-msg-admin" : " deletion-msg-user"}`}>
                        <div className="deletion-msg-meta">
                          <strong>{m.senderRole === "ADMIN" ? "Admin reply" : req.user.username ? `@${req.user.username}` : "User"}</strong>
                          <time>{fmtDate(m.createdAt)}</time>
                        </div>
                        <p>{m.body}</p>
                      </div>
                    ))}
                  </div>
                  {req.status === "PENDING" ? (
                    <div className="admin-deletion-controls">
                      <input
                        type="text"
                        placeholder="Write a reply to the user (admin identity stays hidden)..."
                        value={replyDrafts[req.id] ?? ""}
                        onChange={(event) => setReplyDrafts((prev) => ({ ...prev, [req.id]: event.target.value }))}
                      />
                      <button
                        type="button"
                        className="request-approve-btn"
                        disabled={!(replyDrafts[req.id] ?? "").trim() || actionBusyKey === `delreq:${req.id}:message`}
                        onClick={() => void handleDeletionAction(req, "message")}
                      >
                        Send reply
                      </button>
                      <button
                        type="button"
                        className="request-decline-btn"
                        disabled={actionBusyKey === `delreq:${req.id}:reject`}
                        onClick={() => void handleDeletionAction(req, "reject")}
                      >
                        Reject &amp; unlock
                      </button>
                      <button
                        type="button"
                        className="admin-danger-btn"
                        disabled={actionBusyKey === `delreq:${req.id}:approve`}
                        onClick={() => void handleDeletionAction(req, "approve")}
                      >
                        <Trash2 size={13} /> Approve &amp; delete
                      </button>
                    </div>
                  ) : null}
                </article>
              ))}
              {!filteredDeletionRequests.length ? (
                <div className="admin-empty">No account deletion requests found.</div>
              ) : null}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
