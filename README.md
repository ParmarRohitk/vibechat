# VibeChat

**VibeChat** is a full-stack, real-time messaging platform built with **Next.js 16 (App Router + Turbopack)**, **TypeScript**, **PostgreSQL**, **Prisma 7**, **Auth.js v5 (NextAuth beta)**, **Pusher Channels**, **WebRTC**, **Resend**, and **S3-compatible private object storage**.

It is designed to be mobile-first, installable as a PWA, privacy-focused, and production-ready—with zero sample/mock conversations. All accounts, chat requests, messages, media metadata, analytics, and moderation workflows are persisted in PostgreSQL.

---

## Features

### Real-Time Messaging & Media
- **One-to-one messaging** with fast optimistic sending, background persistence (`after()`), and instant Pusher delivery.
- **Exact `@username` discovery & chat requests**: Users have a unique `@username`. Starting a new chat matches exact usernames and sends a `PENDING` request that the recipient must **Approve** or **Decline** before messages can be exchanged.
- **Voice note recording & preview**: In-app `MediaRecorder` audio capture (up to 2 min) with live timer, echo cancellation/noise suppression, re-record/discard, `<audio controls>` preview before sending, and inline playback.
- **Video note recording & preview**: In-app camera + mic recording (up to 2 min) with live preview, stop/re-record, `<video controls playsInline>` preview before sending, and inline playback.
- **Emoji, GIF & Sticker picker**: Built-in picker that automatically surfaces recently and most-used items first.
- **Private file attachments**: Short-lived presigned S3 upload/download URLs supporting images, audio, video, PDF, TXT, and DOCX (up to **25 MB** per file, 5 files per message). Codec suffixes (e.g., `audio/webm;codecs=opus`) are normalized cleanly for cross-browser compatibility.
- **Rich chat interactions**: Typing indicators, online presence, delivery/read receipts, replies, message editing, emoji reactions, in-chat message search, pagination (`Load earlier messages`), unread counts, and block/unblock.

### Disappearing Messages & Deletion Controls
- **Disappearing messages** (per conversation):
  - `Off` — keep messages until manually deleted.
  - `Delete after seen` — hard-delete messages after the recipient reads them.
  - `Delete after timer` — presets (`10s`, `30s`, `1m`, `5m`, `1h`, `24h`, `7d`) or custom duration (`5s`–`604800s`).
- **Delete for Me / Delete for Everyone**:
  - **Delete for me**: Any conversation member can hide a message only for themselves across all their devices (`MessageHidden` + Pusher `message:hidden`).
  - **Delete for everyone**: Senders can permanently hard-delete a message for both participants (`messages:purged`).

### Real-Time Word-Count Analytics
- Automatic sent & received word-count and message-count tracking stored in `MessageWordStat` (unaffected when disappearing messages expire).
- Timezone-adjusted breakdowns by **Hour** (last 24 hours), **Day** (last 30 days), and **Month** (last 12 months).
- Ignores sticker/GIF tokens (`[[sticker:...]]`, `[[gif:...]]`) for accurate word counts.
- Live chart updates across all open devices via Pusher `analytics:updated`.

### Voice & Video Calling (WebRTC)
- Peer-to-peer **voice** and **video** calling inside approved conversations using WebRTC signaling over authenticated Pusher channels (`/api/conversations/[conversationId]/call`).
- Persistent user-level Pusher bridge (`components/realtime-bridge.tsx`) so incoming calls ring even when browsing another chat.
- Mute mic, toggle camera, reconnect handling, busy/reject/end states, call timer, and optional TURN server configuration for strict NAT networks.

### Social Sharing, Invites & Shared Profiles
- **Shareable profile links** (`/u/[username]`): Opens directly into the target profile if already signed in, or redirects through login and resumes afterward.
- **Invite Friend modal**: Generate/copy invite links and share directly across social platforms.

### PWA, Push Notifications & Device Adaptation
- **Installable Progressive Web App** (`app/manifest.ts`, `public/sw.js`) with home screen shortcut support for mobile and desktop (plus iOS Safari install guide).
- **Web Push Notifications** with notification permission prompts and one-time notification history (cleared once read/viewed).
- **Auto device adaptation**: Automatically follows system theme (`Auto` / `Light` / `Dark`), honors `prefers-reduced-motion`, `prefers-contrast: more`, dynamic viewport heights (`100dvh`), and mobile safe-area insets.

### Security & Authentication
- **Google OAuth** (PKCE + state) and **email/password** registration/login powered by **Auth.js v5**.
- `bcryptjs` password hashing, required email verification for credentials accounts, and single-use password reset tokens (30-minute expiry).
- **JWT sessions** backed by database revocation versioning (`authVersion`), hardened **Next.js 16 `proxy.ts`** middleware, strict `https:`-only profile image validation, and automatic redirect of authenticated users away from auth pages.
- **Server-side authorization & validation** on every route: `zod` input validation, atomic PostgreSQL rate limiting (`RateLimit`), conversation membership checks, private Pusher channel auth (`/api/pusher/auth`), and S3 ownership/size/MIME verification.

### Account Deletion Requests & Admin Console
- **Account deletion request workflow**: Users can submit a deletion request with a structured reason and message. While `PENDING`, app access is paused and the user sees a dedicated status thread to communicate with review staff.
- **OTP-protected Admin Console (`/admin`)**: Restricted to the configured admin email with email OTP verification (`send-otp` / `verify-otp`). Provides visibility into users, conversations, messages, blocks, and deletion request threads, with full moderation controls (approve/reject deletion requests, remove users, manage blocks/messages).

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js `16.5.3` (App Router, Turbopack, `proxy.ts`) |
| Language | TypeScript `5.9.3`, React `19.3.1` |
| Styling | Tailwind CSS `4.3.5` + custom CSS variables & dark mode |
| Database & ORM | PostgreSQL + Prisma `7.10.1` (`@prisma/adapter-pg`) |
| Authentication | Auth.js / `next-auth` `5.0.0-beta.32`, `bcryptjs` |
| Real-time & Calls | Pusher Channels (`pusher`, `pusher-js`) + WebRTC |
| Email | Resend (`resend`) |
| File Storage | AWS S3 / Cloudflare R2 (`@aws-sdk/client-s3`, presigner) |
| Validation & Icons | Zod `4.6.7`, `lucide-react` |
| Linting | ESLint `9.39.5` + `eslint-config-next` |

---

## Project Structure

```text
app/
├── admin/                          # OTP-protected admin console
├── api/
│   ├── account/deletion-request/   # User deletion request & reply thread
│   ├── admin/                      # Admin OTP auth, overview, users, blocks, deletion requests
│   ├── analytics/                  # Hourly/daily/monthly word-count analytics API
│   ├── attachments/[attachmentId]/ # Signed attachment download & ?inline=1 playback
│   ├── auth/                       # NextAuth, register, verify email, forgot/reset password
│   ├── conversations/              # List/create, messages, request approval, settings, purge, read, typing, call
│   ├── messages/[messageId]/       # Edit, delete (?scope=me|everyone), reactions
│   ├── notifications/              # Fetch & clear notifications
│   ├── profile/                    # Profile & username management
│   ├── pusher/auth/                # Private/presence Pusher channel authorization
│   ├── uploads/sign/               # Presigned S3 upload URL generator (25 MB limit)
│   └── users/                      # Exact username search & block/unblock
├── chat/                           # Main messaging workspace
├── forgot-password/                # Password reset request page
├── login/                          # Sign-in page
├── register/                       # Registration page
├── reset-password/                 # Reset password form
├── u/[username]/                   # Shared profile link page
├── verify-email/                   # Email verification page
├── globals.css                     # Theme, responsive, media, recorder & analytics styles
├── layout.tsx                      # Root layout & metadata
└── manifest.ts                     # PWA manifest
components/
├── analytics-modal.tsx             # Real-time word-count analytics modal & chart
├── call-overlay.tsx                # WebRTC voice/video call UI
├── chat-shell.tsx                  # Core messaging UI shell
├── deletion-pending-screen.tsx     # Account lockout & deletion request thread
├── emoji-gif-sticker-picker.tsx    # Emoji, GIF & sticker picker with recents
├── invite-friend-modal.tsx         # Invite link generator & social sharing
├── media-recorder-modal.tsx        # Voice & video note recorder with preview
└── realtime-bridge.tsx             # Persistent user & conversation Pusher bridge
lib/                                # Auth, Prisma, email, storage, rate-limit, security, word-count helpers
prisma/
├── schema.prisma                   # Database schema
└── migrations/                     # Committed SQL migrations
public/
└── sw.js, icon*.png, icon.svg      # PWA service worker & app icons
proxy.ts                            # Next.js 16 security & route protection proxy
```

---

## Requirements

- **Node.js** `20.9` or later
- **PostgreSQL** `14` or later
- Accounts for **Google OAuth**, **Resend**, **Pusher Channels**, and an **S3-compatible bucket** (AWS S3, Cloudflare R2, etc.)

---

## Local Setup

1. **Install dependencies:**

   ```sh
   npm install
   ```

   `postinstall` automatically runs `prisma generate` without connecting to PostgreSQL.

2. **Configure environment variables:**

   Copy `.env.example` to `.env` and fill in the required values. Generate `AUTH_SECRET` with:

   ```sh
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

3. **Generate Prisma Client & apply migrations:**

   ```sh
   npm run db:generate
   npm run db:deploy
   ```

   Use `npm run db:migrate` only during local schema development.

4. **Start the development server:**

   ```sh
   npm run dev
   ```

   Open `http://localhost:3000`.

---

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string (pooled URL recommended for serverless). |
| `DIRECT_URL` | Optional | Direct PostgreSQL URL for migrations when `DATABASE_URL` uses a pooler. |
| `AUTH_SECRET` | Yes | Random secret used to sign Auth.js JWT cookies. |
| `AUTH_URL` | Yes | Canonical app origin (e.g. `http://localhost:3000` or `https://vibechat.prkdesign.site`). |
| `LIVE_AUTH_URL` | Optional | Fallback production origin read by auth/email URL helpers when `AUTH_URL` is local. |
| `AUTH_GOOGLE_ID` | Optional | Google OAuth 2.0 Web client ID. |
| `AUTH_GOOGLE_SECRET` | Optional | Google OAuth 2.0 Web client secret. |
| `RESEND_API_KEY` | Yes | Resend API key for verification, password reset, and admin OTP emails. |
| `EMAIL_FROM` | Yes | Verified sender address (e.g. `VibeChat <no-reply@your-domain.com>`). |
| `PUSHER_APP_ID` | Yes | Pusher Channels server app ID. |
| `PUSHER_KEY` | Yes | Pusher Channels server key. |
| `PUSHER_SECRET` | Yes | Pusher Channels server secret. |
| `PUSHER_CLUSTER` | Yes | Pusher Channels cluster. |
| `NEXT_PUBLIC_PUSHER_KEY` | Yes | Public Pusher key exposed to the browser. |
| `NEXT_PUBLIC_PUSHER_CLUSTER` | Yes | Public Pusher cluster exposed to the browser. |
| `S3_REGION` | Yes | S3 bucket region (e.g. `us-east-1`, `ap-southeast-2`). |
| `S3_BUCKET` | Yes | Private bucket name for attachments, voice notes, and video notes. |
| `S3_ACCESS_KEY_ID` | Yes | S3 IAM access key with `PutObject`, `GetObject`, and `HeadObject`. |
| `S3_SECRET_ACCESS_KEY` | Yes | S3 IAM secret key. |
| `S3_ENDPOINT` | Optional | Custom endpoint for non-AWS providers (e.g. Cloudflare R2). Leave blank for AWS S3. |
| `NEXT_PUBLIC_TURN_URL` | Optional | TURN relay URL for WebRTC calls behind strict firewalls/NAT. |
| `NEXT_PUBLIC_TURN_USERNAME` | Optional | TURN server username. |
| `NEXT_PUBLIC_TURN_CREDENTIAL` | Optional | TURN server credential. |

---

## External Service Notes

- **Google OAuth:** Add authorized redirect URIs for `http://localhost:3000/api/auth/callback/google` and `https://YOUR_DOMAIN/api/auth/callback/google`.
- **Resend:** Verify your sender domain in Resend before sending emails to external addresses.
- **S3 Bucket CORS:** Keep the bucket **private** and configure CORS to allow `PUT` requests from your app origin with the `Content-Type` header.
- **WebRTC Calling:** Requires HTTPS in production (or `localhost` in development) for browser microphone and camera access.

---

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Next.js development server. |
| `npm run build` | Build the optimized production bundle. |
| `npm run start` | Run the production server. |
| `npm run lint` | Run ESLint across the repository. |
| `npm run db:generate` | Regenerate Prisma Client. |
| `npm run db:migrate` | Create and apply migrations in local development. |
| `npm run db:deploy` | Apply committed migrations in staging/production. |
| `npm run db:studio` | Open Prisma Studio to inspect PostgreSQL data. |

---

## Deployment (Vercel / Netlify)

1. Connect the repository with the standard build command (`npm run build`).
2. Add all production environment variables (setting `AUTH_URL` to your canonical `https://` origin).
3. Run `npm run db:deploy` against your production `DATABASE_URL` before promoting schema changes.
4. Register `https://YOUR_DOMAIN/api/auth/callback/google` in Google Cloud Console and allow your production origin in S3 bucket CORS.

The app uses no local-disk persistence or custom WebSocket servers, making it fully compatible with serverless hosting.
