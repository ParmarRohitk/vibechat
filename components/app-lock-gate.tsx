"use client";

import { Lock, LoaderCircle, ShieldCheck } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";

type Props = {
  children: React.ReactNode;
};

/**
 * Cold-start PIN lock wrapper.
 * Keeps unlocked state strictly in React memory — never writes PIN or unlock state to browser storage.
 */
export function AppLockGate({ children }: Props) {
  const [checking, setChecking] = useState(true);
  const [locked, setLocked] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/app-lock")
      .then((res) => (res.ok ? res.json() : { enabled: false }))
      .then((data: { enabled?: boolean }) => {
        if (!active) return;
        setLocked(Boolean(data.enabled));
        setChecking(false);
      })
      .catch(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleUnlock(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{4,8}$/.test(pin) || busy) {
      setError("Enter your 4 to 8 digit PIN.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/app-lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "verify", pin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Incorrect PIN.");
        setPin("");
        return;
      }
      setPin("");
      setLocked(false);
    } catch {
      setError("Could not verify PIN. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (checking) {
    return (
      <div className="applock-screen">
        <LoaderCircle size={24} className="spin" />
      </div>
    );
  }

  if (!locked) {
    return <>{children}</>;
  }

  return (
    <div className="applock-screen" role="dialog" aria-modal="true" aria-label="App PIN lock">
      <form className="applock-card" onSubmit={(event) => void handleUnlock(event)}>
        <span className="applock-icon">
          <Lock size={26} />
        </span>
        <h2>VibeChat is locked</h2>
        <p>Enter your PIN to unlock this session. Locked on every launch.</p>
        {error ? <div className="inline-error">{error}</div> : null}
        <input
          type="password"
          inputMode="numeric"
          pattern="\d{4,8}"
          maxLength={8}
          autoFocus
          autoComplete="off"
          placeholder="Enter PIN"
          value={pin}
          onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 8))}
          aria-label="App PIN"
        />
        <button type="submit" className="primary-button applock-btn" disabled={busy || pin.length < 4}>
          {busy ? <LoaderCircle size={16} className="spin" /> : <ShieldCheck size={16} />} Unlock
        </button>
      </form>
    </div>
  );
}
