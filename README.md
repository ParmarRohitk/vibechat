# VibeChat

VibeChat is a Next.js App Router chat application built with TypeScript, PostgreSQL, Prisma, Auth.js, Pusher Channels, Resend, and S3-compatible private file storage. The UI does not ship with sample conversations: accounts and chat data come from the configured database.

## Requirements

- Node.js 20.9 or later
- PostgreSQL 14 or later
- Accounts with Google OAuth, Resend, Pusher Channels, and an S3-compatible bucket for the corresponding integrations

## Local setup

1. Install dependencies:

   ```sh
   npm install
   ```

   The `postinstall` script generates Prisma Client during deployment as well as local installs; it does not connect to PostgreSQL.

2. Copy `.env.example` to `.env` and set `DATABASE_URL`, `AUTH_SECRET`, and `AUTH_URL`. For serverless hosting, use a pooled PostgreSQL URL for `DATABASE_URL`; set `DIRECT_URL` to the direct connection string if your provider's pooler does not support migrations. Generate a secret with:

   ```sh
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

3. Generate the Prisma client and apply the checked-in migrations:

   ```sh
   npm run db:generate
   npm run db:migrate
   ```

   `db:migrate` is for local development and creates a migration when the schema changes. To apply only committed migrations in a deployment, use `npm run db:deploy`.

4. Configure the external services described below, then start the app:

   ```sh
   npm run dev
   ```

   Open `http://localhost:3000`.

## External service configuration

### Auth.js and Google

- Set `AUTH_SECRET` to a unique random value and `AUTH_URL` to the canonical origin (for example `http://localhost:3000`).
- In Google Cloud Console, create an OAuth 2.0 Web client. Add the authorized redirect URI `http://localhost:3000/api/auth/callback/google`; add `https://YOUR_DOMAIN/api/auth/callback/google` for production.
- Set `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`. Auth.js uses its Google provider for OAuth sign-in. Credentials accounts require verified email addresses.
- Registration sends an email verification link. Password recovery sends a single-use link that expires after 30 minutes.

### Email delivery (Resend)

- Create a Resend API key and verify the sending domain/address.
- Set `RESEND_API_KEY` and `EMAIL_FROM` (for example `VibeChat <hello@your-domain.com>`).
- Ensure `AUTH_URL` points to the app users will open from the email.

### Real-time events (Pusher Channels)

- Create a Channels app and copy its app ID, key, secret, and cluster to `PUSHER_APP_ID`, `PUSHER_KEY`, `PUSHER_SECRET`, and `PUSHER_CLUSTER`.
- Also set `NEXT_PUBLIC_PUSHER_KEY` and `NEXT_PUBLIC_PUSHER_CLUSTER` to the Pusher app's key and cluster. These two values are public client identifiers; the secret remains server-only.
- Private conversation and user channels are authorized by server routes after checking the signed-in user and conversation membership. Pusher provides serverless-compatible events and presence; this app does not run its own WebSocket server.

### Attachments (S3-compatible storage)

- Create a private bucket in AWS S3, Cloudflare R2, or a compatible service. Set `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY`. Set `S3_ENDPOINT` for non-AWS endpoints (for example an R2 S3 API endpoint).
- Grant the app credentials only the required bucket `PutObject`, `GetObject`, and `HeadObject` access. Do not make the bucket public.
- Configure bucket CORS to allow `PUT` from the deployed app origin, with the `Content-Type` request header. Upload links are short-lived and files are limited to 15 MB and the MIME types listed in `app/api/uploads/sign/route.ts`.

## Database changes

The Prisma schema is in `prisma/schema.prisma`. A baseline SQL migration is checked in under `prisma/migrations/`.

- Local schema development: `npm run db:migrate`
- Production/staging migration deploy: `npm run db:deploy`
- Prisma client generation: `npm run db:generate`
- Optional local database browser: `npm run db:studio`

Apply migrations before starting a new deployment. Back up production data before schema changes.

## Deploying

### Vercel

1. Import the repository and keep the standard Next.js build command (`npm run build`).
2. Add all production variables from `.env.example` in Project Settings.
3. Before deploying a schema change, run `npm run db:deploy` against the production `DATABASE_URL` (or configure a protected pre-deploy step). Do not use `db:migrate` in production.
4. Set `AUTH_URL` to `https://vibechat.prkdesign.site` in Vercel. Add `https://vibechat.prkdesign.site/api/auth/callback/google` to the Google OAuth client's authorized redirect URIs.

### Netlify

1. Connect the repository with the Next.js runtime/plugin enabled and `npm run build` as the build command.
2. Add the same environment variables in Site settings. Ensure the build/runtime can reach PostgreSQL and the external services.
3. Run `npm run db:deploy` as a release/pre-deploy step before promoting a new version.
4. Set Google OAuth's production callback URI and `AUTH_URL` to the Netlify site origin or custom domain.

The app avoids local-disk persistence and long-lived server processes. Messages, rate-limit counters, and file metadata are stored in PostgreSQL; Auth.js sessions use secure JWT cookies with a database-backed revocation version. Realtime and object storage are external services.

## Implemented functionality

- Google OAuth and email/password registration/login, bcrypt password hashes, email verification, password reset, JWT sessions, logout, and protected chat page.
- One-to-one conversations, user/conversation/message search, live private messaging and typing indicators, presence, read/delivery receipts, edit/delete, replies, emoji reactions, unread counts, notifications, and block/unblock.
- Responsive chat UI, loading/empty/error states, dark mode, profile name/bio management, and private image/document uploads with signed downloads.
- Server-side Zod validation, database-backed rate limits, conversation authorization, private Pusher channel authorization, and upload ownership/size/type checks.

External integrations require valid credentials and a reachable PostgreSQL database; the repository cannot exercise third-party sign-in, email delivery, storage, or live Pusher events without them.
