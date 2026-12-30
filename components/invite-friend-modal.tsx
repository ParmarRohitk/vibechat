"use client";

import { useMemo, useState } from "react";
import {
  Check,
  Copy,
  Link2,
  Mail,
  MessageCircle,
  RefreshCw,
  Send,
  Share2,
} from "lucide-react";

type Props = {
  username: string | null;
  onNotify: (message: string) => void;
  onOpenProfile?: () => void;
};

function generateInviteCode() {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(36).padStart(2, "0"))
      .join("")
      .slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

export function InviteFriendModal({ username, onNotify, onOpenProfile }: Props) {
  const [inviteCode, setInviteCode] = useState<string>(() => generateInviteCode());
  const [copied, setCopied] = useState(false);
  const [customNote, setCustomNote] = useState("");

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const inviteUrl = useMemo(() => {
    const basePath = username ? `/u/${encodeURIComponent(username)}` : "/register";
    return `${origin}${basePath}?invite=${encodeURIComponent(inviteCode)}`;
  }, [inviteCode, origin, username]);

  const defaultMessage = username
    ? `Hey! Add me (@${username}) on VibeChat to chat privately:`
    : "Hey! Join me on VibeChat to chat privately:";

  const shareMessage = customNote.trim()
    ? `${customNote.trim()}\n${inviteUrl}`
    : `${defaultMessage} ${inviteUrl}`;

  async function copyInviteLink() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      onNotify("Invite link copied!");
      setTimeout(() => setCopied(false), 2200);
    } catch {
      onNotify("Could not copy automatically. Select and copy the link.");
    }
  }

  async function copyFullMessage() {
    try {
      await navigator.clipboard.writeText(shareMessage);
      onNotify("Invite message copied!");
    } catch {
      onNotify("Could not copy message.");
    }
  }

  async function nativeShare() {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: username ? `Chat with @${username} on VibeChat` : "Join me on VibeChat",
          text: customNote.trim() || defaultMessage,
          url: inviteUrl,
        });
        return;
      } catch {
        // User cancelled or native share unavailable; fallback to copy
      }
    }
    await copyInviteLink();
  }

  const encodedUrl = encodeURIComponent(inviteUrl);
  const encodedText = encodeURIComponent(shareMessage);
  const encodedPlainText = encodeURIComponent(customNote.trim() || defaultMessage);
  const encodedSubject = encodeURIComponent(
    username ? `Join @${username} on VibeChat` : "Join me on VibeChat",
  );

  const platforms = [
    {
      id: "whatsapp",
      label: "WhatsApp",
      href: `https://wa.me/?text=${encodedText}`,
      bg: "#25D366",
      color: "#ffffff",
      icon: MessageCircle,
    },
    {
      id: "telegram",
      label: "Telegram",
      href: `https://t.me/share/url?url=${encodedUrl}&text=${encodedPlainText}`,
      bg: "#229ED9",
      color: "#ffffff",
      icon: Send,
    },
    {
      id: "x",
      label: "X / Twitter",
      href: `https://twitter.com/intent/tweet?text=${encodedPlainText}&url=${encodedUrl}`,
      bg: "#111827",
      color: "#ffffff",
      icon: Share2,
    },
    {
      id: "facebook",
      label: "Facebook",
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
      bg: "#1877F2",
      color: "#ffffff",
      icon: Share2,
    },
    {
      id: "linkedin",
      label: "LinkedIn",
      href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
      bg: "#0A66C2",
      color: "#ffffff",
      icon: Share2,
    },
    {
      id: "email",
      label: "Email",
      href: `mailto:?subject=${encodedSubject}&body=${encodedText}`,
      bg: "#4e60c5",
      color: "#ffffff",
      icon: Mail,
    },
    {
      id: "sms",
      label: "SMS",
      href: `sms:?&body=${encodedText}`,
      bg: "#10b981",
      color: "#ffffff",
      icon: MessageCircle,
    },
  ];

  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <div className="invite-modal-body">
      <p className="invite-description">
        {username
          ? `Share your personal invite link so friends can find @${username} and start a chat request right away.`
          : "Generate an invite link to bring friends onto VibeChat."}
      </p>

      {!username && onOpenProfile ? (
        <button type="button" className="username-banner invite-username-tip" onClick={onOpenProfile}>
          <span>Set your <strong>@username</strong> so the link opens your profile directly</span>
          <Link2 size={14} />
        </button>
      ) : null}

      <div className="invite-field-label">
        <label htmlFor="generated-invite-link">Your invite link</label>
        <button
          type="button"
          className="invite-regen-btn"
          onClick={() => {
            setInviteCode(generateInviteCode());
            setCopied(false);
            onNotify("Generated a fresh invite link.");
          }}
        >
          <RefreshCw size={12} /> Generate new
        </button>
      </div>

      <div className="invite-link-row">
        <Link2 size={15} className="invite-link-icon" />
        <input
          id="generated-invite-link"
          type="text"
          readOnly
          value={inviteUrl}
          onFocus={(event) => event.currentTarget.select()}
        />
        <button
          type="button"
          className={`invite-copy-btn${copied ? " invite-copy-done" : ""}`}
          onClick={() => void copyInviteLink()}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>

      <label htmlFor="invite-custom-note" className="invite-label">
        Optional message
      </label>
      <textarea
        id="invite-custom-note"
        className="invite-note-input"
        rows={2}
        maxLength={240}
        placeholder={defaultMessage}
        value={customNote}
        onChange={(event) => setCustomNote(event.target.value)}
      />

      <div className="invite-share-header">
        <span>Share via</span>
        <button type="button" className="invite-regen-btn" onClick={() => void copyFullMessage()}>
          <Copy size={12} /> Copy message
        </button>
      </div>

      <div className="invite-social-grid">
        {platforms.map((platform) => {
          const Icon = platform.icon;
          return (
            <a
              key={platform.id}
              href={platform.href}
              target={platform.id === "email" || platform.id === "sms" ? undefined : "_blank"}
              rel="noopener noreferrer"
              className="invite-social-btn"
              style={{ background: platform.bg, color: platform.color }}
            >
              <Icon size={14} />
              <span>{platform.label}</span>
            </a>
          );
        })}
      </div>

      {canNativeShare ? (
        <button type="button" className="submit-button invite-native-btn text-center" style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "10px", width: "100%" }} onClick={() => void nativeShare()}>
          <Share2 size={16} />
          More Sharing Options
        </button>
      ) : null}
    </div>
  );
}
