"use client";

import { FormEvent, useState } from "react";
import { Clock, LoaderCircle, LogOut, RefreshCw, Send, ShieldAlert } from "lucide-react";

type DeletionMessage = {
  id: string;
  senderRole: string;
  body: string;
  createdAt: string;
};

type ActiveDeletionRequest = {
  id: string;
  reason: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  messages: DeletionMessage[];
};

function fmtTime(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function DeletionPendingScreen({
  username,
  initialRequest,
}: {
  username: string | null;
  initialRequest: ActiveDeletionRequest;
}) {
  const [request, setRequest] = useState<ActiveDeletionRequest>(initialRequest);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  async function refresh() {
    setRefreshing(true);
    setError("");
    try {
      const response = await fetch("/api/account/deletion-request");
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Could not check status.");
      if (!data.request) {
        window.location.reload();
        return;
      }
      setRequest(data.request as ActiveDeletionRequest);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not check status.");
    } finally {
      setRefreshing(false);
    }
  }

  async function submitMessage(event: FormEvent) {
    event.preventDefault();
    const trimmed = body.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/account/deletion-request/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: trimmed }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Could not submit your message.");
      setRequest((current) => ({
        ...current,
        messages: [...current.messages, data.message as DeletionMessage],
      }));
      setBody("");
      setStatus("Message submitted.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not submit your message.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="deletion-lock-page">
      <section className="deletion-lock-card">
        <div className="deletion-lock-head">
          <span className="deletion-lock-icon"><ShieldAlert size={22} /></span>
          <div>
            <span className="section-eyebrow">ACCOUNT RESTRICTED</span>
            <h1>Deletion request pending</h1>
            <p>
              {username ? `@${username}` : "Your account"} cannot access VibeChat while your deletion request is being reviewed.
            </p>
          </div>
        </div>

        <div className="deletion-meta-bar">
          <span><Clock size={13} /> Submitted {fmtTime(request.createdAt)}</span>
          <span className="admin-pill">Reason: {request.reason}</span>
        </div>

        <div className="deletion-thread" aria-label="Request messages">
          {request.messages.map((msg) => {
            const isAdmin = msg.senderRole === "ADMIN";
            return (
              <div
                key={msg.id}
                className={`deletion-msg${isAdmin ? " deletion-msg-admin" : " deletion-msg-user"}`}
              >
                <div className="deletion-msg-meta">
                  <strong>{isAdmin ? "Support message" : "You"}</strong>
                  <time>{fmtTime(msg.createdAt)}</time>
                </div>
                <p>{msg.body}</p>
              </div>
            );
          })}
        </div>

        {status ? <div className="form-message success-message">{status}</div> : null}
        {error ? <div className="form-message error-message" role="alert">{error}</div> : null}

        <form className="deletion-reply-form" onSubmit={(event) => void submitMessage(event)}>
          <label htmlFor="deletion-followup">Send a message</label>
          <textarea
            id="deletion-followup"
            rows={3}
            maxLength={1000}
            required
            placeholder="Write a message about your request..."
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
          <div className="deletion-lock-actions">
            <button type="submit" className="primary-button" disabled={busy || !body.trim()}>
              {busy ? <LoaderCircle className="spin" size={16} /> : <Send size={15} />} Submit
            </button>
            <button type="button" className="text-button" onClick={() => void refresh()} disabled={refreshing}>
              <RefreshCw size={14} className={refreshing ? "spin" : ""} /> Refresh status
            </button>
            <button type="button" className="text-button deletion-signout" onClick={() => {
              void fetch("/api/auth/signout", { method: "POST" }).finally(() => {
                window.location.replace("/login");
              });
            }}>
              <LogOut size={14} /> Sign out
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
