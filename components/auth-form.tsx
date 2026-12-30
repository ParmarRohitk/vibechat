"use client";

import { FormEvent, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  CheckCircle2,
  LoaderCircle,
  LockKeyhole,
  Mail,
  MessageCircle,
  Sparkles,
  UserRound,
} from "lucide-react";

type AuthMode = "login" | "register" | "forgot" | "reset" | "verify";

const copy: Record<AuthMode, { eyebrow: string; title: string; description: string; action: string }> = {
  login: {
    eyebrow: "YOUR PEOPLE, RIGHT HERE",
    title: "Good to see you.",
    description: "Pick up right where the conversation left off.",
    action: "Sign in",
  },
  register: {
    eyebrow: "A LITTLE CLOSER, EVERY DAY",
    title: "Make room for good chats.",
    description: "Create an account and bring your favorite people together.",
    action: "Create account",
  },
  forgot: {
    eyebrow: "ACCOUNT RECOVERY",
    title: "A fresh start.",
    description: "We'll send you a secure link to choose a new password.",
    action: "Send reset link",
  },
  reset: {
    eyebrow: "ACCOUNT RECOVERY",
    title: "Choose a new password.",
    description: "Make it at least 10 characters long.",
    action: "Save new password",
  },
  verify: {
    eyebrow: "ONE LAST THING",
    title: "Check your inbox.",
    description: "Verify your email address to start chatting.",
    action: "Resend verification link",
  },
};

async function postJson(url: string, data: Record<string, string>) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? "Something went wrong. Please try again.");
  return result as { message?: string };
}

export function AuthForm({ mode }: { mode: AuthMode }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const details = copy[mode];
  const search = useSyncExternalStore(
    (callback) => {
      window.addEventListener("popstate", callback);
      return () => window.removeEventListener("popstate", callback);
    },
    () => window.location.search,
    () => "",
  );
  const params = new URLSearchParams(search);
  const token = params.get("token") ?? "";
  const emailParam = params.get("email") ?? "";
  const nextParam = params.get("next") ?? "";
  const safeNext =
    nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//") && !nextParam.includes("\\")
      ? nextParam
      : "/chat";
  const verificationStarted = useRef(false);

  useEffect(() => {
    if (mode === "verify" && token && emailParam && !verificationStarted.current) {
      verificationStarted.current = true;
      void postJson("/api/auth/verify-email", {
        token,
        email: emailParam,
      })
        .then((result) => setStatus(result.message ?? "Email verified. You can now sign in."))
        .catch((cause: unknown) =>
          setError(cause instanceof Error ? cause.message : "Verification failed."),
        );
    }
  }, [emailParam, mode, token]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setStatus("");
    try {
      if (mode === "login") {
        const result = await signIn("credentials", {
          email,
          password,
          redirect: false,
          redirectTo: safeNext,
        });
        if (result?.error) throw new Error("Sign-in failed. Check your details and verify your email.");
        router.replace(safeNext);
        return;
      }

      const endpoints: Record<Exclude<AuthMode, "login">, string> = {
        register: "/api/auth/register",
        forgot: "/api/auth/forgot-password",
        reset: "/api/auth/reset-password",
        verify: "/api/auth/resend-verification",
      };
      const fields: Record<string, string> = { email: email || emailParam };
      if (mode === "register") Object.assign(fields, { name, username, password });
      if (mode === "reset") Object.assign(fields, { token, password });
      const result = await postJson(endpoints[mode], fields);
      setStatus(result.message ?? "Done.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function googleSignIn() {
    setBusy(true);
    setError("");
    try {
      await signIn("google", { redirectTo: safeNext });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Google sign-in is unavailable.");
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-art" aria-label="VibeChat">
        <Link className="brand-lockup" href="/">
          <span className="brand-mark"><MessageCircle size={21} fill="currentColor" /></span>
          <span>vibe<span className="brand-light">chat</span></span>
        </Link>
        <div className="auth-art-copy">
          <span className="art-kicker"><Sparkles size={14} /> A BETTER WAY TO STAY CLOSE</span>
          <h2>Small moments.<br /><span>Real connection.</span></h2>
          <p>For the people who make your day feel a little more like yours.</p>
        </div>
        <div className="art-note">
          <div className="note-avatars"><span>J</span><span>M</span><span>A</span><span>+</span></div>
          <p><strong>Your circle, in one place.</strong><br />Thoughtful conversations start here.</p>
          <div className="note-spark">✳</div>
        </div>
        <div className="art-orb orb-one" />
        <div className="art-orb orb-two" />
        <div className="art-grid" />
      </section>
      <section className="auth-panel">
        <div className="auth-topline">
          <Link className="mobile-brand" href="/"><MessageCircle size={20} fill="currentColor" /> vibe<span>chat</span></Link>
          {mode === "login" ? <span>New around here? <Link href="/register">Create account</Link></span> : mode === "register" ? <span>Already a member? <Link href="/login">Sign in</Link></span> : <Link className="back-link" href="/login"><ArrowLeft size={15} /> Back to sign in</Link>}
        </div>
        <div className="auth-form-wrap">
          <span className="auth-eyebrow">{details.eyebrow}</span>
          <h1>{details.title}</h1>
          <p className="auth-description">{details.description}</p>
          {mode === "login" || mode === "register" ? (
            <button type="button" className="google-button" onClick={googleSignIn} disabled={busy}>
              <span className="google-g">G</span> Continue with Google
            </button>
          ) : null}
          {/* {mode === "login" || mode === "register" ? <div className="auth-divider"><span />or with email<span /></div> : null} */}
          {status ? <div className="form-message success-message"><CheckCircle2 size={17} />{status}</div> : null}
          {mode === "register" && status ? <p className="auth-followup">Email didn&apos;t arrive? <Link href="/verify-email">Send another verification link</Link></p> : null}
          {error ? <div className="form-message error-message" role="alert">{error}</div> : null}
          {/* {mode === "verify" && (!token || error) ? (
            <form className="auth-form" onSubmit={submit}>
              <label>Email address</label>
              <div className="input-wrap"><Mail size={17} /><input type="email" autoComplete="email" required value={email || emailParam} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></div>
              <button className="submit-button" disabled={busy}>{busy ? <LoaderCircle className="spin" size={18} /> : details.action}<ArrowRight size={17} /></button>
            </form>
          ) : mode !== "verify" ? (
            <form className="auth-form" onSubmit={submit}>
              {mode === "register" ? <>
                <label htmlFor="name">Your name</label>
                <div className="input-wrap"><UserRound size={17} /><input id="name" autoComplete="name" required minLength={2} maxLength={60} value={name} onChange={(event) => setName(event.target.value)} placeholder="How should we call you?" /></div>
                <label htmlFor="username">Username</label>
                <div className="input-wrap"><AtSign size={17} /><input id="username" autoComplete="username" required minLength={3} maxLength={24} pattern="^@?[a-zA-Z0-9_]{3,24}$" title="3–24 characters: letters, numbers, or underscores" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="your_username" /></div>
              </> : null}
              {mode !== "reset" ? <>
                <label htmlFor="email">Email address</label>
                <div className="input-wrap"><Mail size={17} /><input id="email" type="email" autoComplete="email" required value={email || emailParam} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></div>
              </> : null}
              {mode === "reset" ? <input type="hidden" value={token} /> : null}
              {mode === "login" || mode === "register" || mode === "reset" ? <>
                <div className="label-row"><label htmlFor="password">{mode === "reset" ? "New password" : "Password"}</label>{mode === "login" ? <Link href="/forgot-password">Forgot password?</Link> : null}</div>
                <div className="input-wrap"><LockKeyhole size={17} /><input id="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "reset" || mode === "register" ? 10 : 1} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={mode === "login" ? "Enter your password" : "At least 10 characters"} /></div>
              </> : null}
              <button className="submit-button" disabled={busy || (mode === "reset" && !token)}>
                {busy ? <LoaderCircle className="spin" size={18} /> : details.action}<ArrowRight size={17} />
              </button>
            </form>
          ) : !status ? <div className="verification-pending"><Mail size={20} /><span>Open the link in your verification email. It expires in 24 hours.</span></div> : null} */}
          <p className="auth-privacy">By continuing, you agree to keep it kind and keep it private.</p>
        </div>
        <div className="auth-footer"><span>© 2026 VibeChat</span><span>Made for the people who matter.</span></div>
      </section>
    </main>
  );
}
