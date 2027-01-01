# Privacy & Local Storage Policy

VibeChat minimizes what browsers store locally and what leaks through URLs, caches, media streams, and notifications.

## What VibeChat Protects

- **Strict response headers (`lib/privacy.ts`, `next.config.ts`, `proxy.ts`)**
  - `/chat`, `/api`, and `/admin` return:
    - `Cache-Control: no-store, max-age=0`
    - `Referrer-Policy: no-referrer`
    - `X-Content-Type-Options: nosniff`
  - All other routes return `Referrer-Policy: no-referrer`.
- **Clean sign-out (`app/api/auth/signout/route.ts`, `app/api/admin/auth/logout/route.ts`)**
  - Returns `Clear-Site-Data: "cache", "storage"` (omitting `"cookies"` because Auth.js and admin session cookies are explicitly expired with `maxAge: 0`).
  - Uses `window.location.replace("/login")` after sign-out to avoid adding a history entry.
- **Minimal client storage (`lib/privacy.ts`)**
  - Only non-sensitive preference keys are allowed in `localStorage`: `vibe-theme` and `vibe-reduced-motion`.
  - No message text, drafts, usernames, unlocked state, PINs, media bytes, media URLs, upload IDs, or view tokens are written to `localStorage`, `sessionStorage`, or `IndexedDB`.
  - Emoji/GIF/sticker recents and multipart upload progress are kept in memory only.
- **Service worker isolation (`public/sw.js`)**
  - Never caches responses under `/api`, `/chat`, `/admin`, or `/media`.
  - Caches only static assets (`/_next/static/`, app icons, and `/manifest.webmanifest`).
  - Never caches requests or responses carrying `Authorization` or `Set-Cookie` headers.
- **Private push notifications**
  - Push notifications display `"New message"` or `"New media"` with the opaque `conversationId` only—never message text, filenames, or media content.
- **URL hygiene**
  - Auth redirects use `router.replace(...)` for transient navigation.
  - `buildSafeUrl()` in `lib/privacy.ts` permits only opaque keys (`id`, `tab`, `action`) and rejects emails, whitespace, or overly long strings.

## Range-Request View Counting & Cookie-Based View Sessions

- Protected media is served exclusively via `GET /api/media/[mediaId]/stream` with `Cache-Control: no-store`, `Content-Disposition: inline`, and `Accept-Ranges: bytes`. No raw presigned download URLs are returned for protected media.
- A request with no `Range` header (or `Range: bytes=0-`) starts a new view:
  - For recipients, a single atomic SQL `UPDATE` increments `viewsUsed` only when `viewLimit IS NULL OR viewsUsed < viewLimit` and `status = 'ACTIVE'`. Concurrent requests cannot exceed `viewLimit`; excess requests receive `410 Gone`.
  - Sender views never increment `viewsUsed`.
  - A random token is issued in an `HttpOnly; SameSite=Strict; Secure; Path=/api/media/[mediaId]; Max-Age=600` cookie; only its SHA-256 hash (`tokenHash`) is stored in `ViewSession`.
- Subsequent seeking `Range` requests with a valid `ViewSession` cookie return `206 Partial Content` without incrementing `viewsUsed`.
- **Browser behavior note:** Some browsers (notably Safari on iOS/macOS) issue an initial probe request such as `Range: bytes=0-1` or repeat `Range: bytes=0-` before playback begins. `bytes=0-1` is treated as a continuation only if a session cookie exists; otherwise, an extra `bytes=0-` probe without a cookie can consume a view before the user finishes playing.
- When `viewsUsed` reaches `viewLimit`, the item is marked `EXPIRED` and the S3 object is scheduled for deletion after the current stream finishes.

## S3 Multipart Lifecycle Rule

Add the following lifecycle rule on the S3 bucket (AWS S3 or Cloudflare R2) to clean up abandoned multipart uploads automatically:

```json
{
  "Rules": [
    {
      "ID": "abort-incomplete-multipart-1-day",
      "Status": "Enabled",
      "Filter": {},
      "AbortIncompleteMultipartUpload": {
        "DaysAfterInitiation": 1
      }
    }
  ]
}
```

Apply via AWS CLI:

```sh
aws s3api put-bucket-lifecycle-configuration \
  --bucket YOUR_BUCKET_NAME \
  --lifecycle-configuration file://lifecycle.json
```

## Screenshot Prevention (Web Limits)

VibeChat applies web-level deterrents on protected media:
- Right-click, drag, text selection, and long-press save (`-webkit-touch-callout: none`) are disabled.
- No download links are rendered for protected media (`controlsList="nodownload"`).
- Media blurs/hides automatically when the tab becomes hidden (`visibilitychange`) or the window loses focus (`blur`).
- A faint watermark displaying the viewer's `@username` and current time overlays each view.

**Important limitation:** Web browsers cannot block screenshots, OS screen recording, browser extensions, or filming the screen with another camera. True OS-level capture blocking requires native apps using platform flags such as Android `FLAG_SECURE` and iOS secure-content protections.

## On-Device Face Processing & Camera Filters

- **No biometric data leaves your device:** Tier 2 face-landmark tracking is designed to run strictly on-device via self-hosted MediaPipe assets under `/mediapipe/` (never from a CDN).
- **In-memory only:** Landmarks, face masks, and detection results exist only in memory for the current frame. They are never stored, logged, uploaded, or transmitted.
- **Zero filter persistence:** Selected filter, overlay, and intensity values are never written to `localStorage`, `sessionStorage`, or `IndexedDB`. The camera always resets to **Normal** on close.
- **Preset groupings only:** Filter sets labeled *"For Women"* and *"For Men"* are purely visual presets. Any user may select any filter. VibeChat never detects, infers, asks for, or stores gender.
- **CSP note:** `lib/security.ts` includes `'wasm-unsafe-eval'` in `script-src` and `worker-src 'self' blob:` so self-hosted WebAssembly face tracking can run in browsers without allowing remote scripts.

## Intentional Exceptions

- **Email verification & password reset (`/verify-email`, `/reset-password`)**: One-time tokens must travel in the URL query string from email links.
- **Shared profile links (`/u/[username]`)**: Public shareable profile URLs intentionally include the username in the pathname; when signed in, `/chat` immediately strips `?profile=...` with `window.history.replaceState({}, "", "/chat")`.

## What VibeChat Cannot Control

- **Browser history**: Only the browser and user can prevent, clear, or disable navigation history.
- **Browser cache heuristics & extensions**: Browsers, proxies, or extensions may ignore or override caching headers.
- **OS-level storage & notifications**: Operating systems may persist screenshots, notification center snapshots, clipboard contents, or device backups outside the app's control.
