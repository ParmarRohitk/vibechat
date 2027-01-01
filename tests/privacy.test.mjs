import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function walkSourceFiles(dir) {
  const results = [];
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return results;
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(rel));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
      results.push(rel);
    }
  }
  return results;
}

test("lib/privacy.ts defines header sets, allowed storage keys, and safe URL helper", () => {
  const src = read("lib/privacy.ts");
  assert.match(src, /export const PROTECTED_ROUTE_HEADERS/);
  assert.match(src, /Cache-Control.*no-store, max-age=0/);
  assert.match(src, /Referrer-Policy.*no-referrer/);
  assert.match(src, /X-Content-Type-Options.*nosniff/);
  assert.match(src, /export const DEFAULT_ROUTE_HEADERS/);
  const headerMatch = src.match(/LOGOUT_CLEAR_SITE_DATA_HEADER\s*=\s*'([^']+)'/);
  assert.ok(headerMatch, "LOGOUT_CLEAR_SITE_DATA_HEADER constant missing");
  assert.equal(headerMatch[1], '"cache", "storage"');
  assert.ok(!headerMatch[1].includes('"cookies"'), 'LOGOUT_CLEAR_SITE_DATA_HEADER must not include "cookies"');
  assert.match(src, /export const ALLOWED_CLIENT_STORAGE_KEYS/);
  assert.match(src, /"vibe-theme"/);
  assert.match(src, /"vibe-reduced-motion"/);
  assert.match(src, /export function buildSafeUrl/);
});

test("next.config.ts centralizes protected and default route headers from lib/privacy", () => {
  const src = read("next.config.ts");
  assert.match(src, /from "\.\/lib\/privacy"/);
  assert.match(src, /headers: DEFAULT_ROUTE_HEADERS/);
  for (const route of ["/chat", "/chat/:path*", "/api/:path*", "/admin", "/admin/:path*"]) {
    assert.ok(src.includes(`source: "${route}"`), `Missing header rule for ${route}`);
  }
  assert.match(src, /headers: PROTECTED_ROUTE_HEADERS/);
});

test("logout routes send Clear-Site-Data without cookies and clear session cookies explicitly", () => {
  const userLogout = read("app/api/auth/signout/route.ts");
  assert.match(userLogout, /Clear-Site-Data.*LOGOUT_CLEAR_SITE_DATA_HEADER/);
  assert.match(userLogout, /authjs\.session-token/);
  assert.match(userLogout, /__Secure-authjs\.session-token/);
  assert.match(userLogout, /maxAge:\s*0/);

  const adminLogout = read("app/api/admin/auth/logout/route.ts");
  assert.match(adminLogout, /Clear-Site-Data.*LOGOUT_CLEAR_SITE_DATA_HEADER/);
  assert.match(adminLogout, /ADMIN_COOKIE_NAME/);
  assert.match(adminLogout, /maxAge:\s*0/);
});

test("no sensitive keys are written to localStorage, sessionStorage, or indexedDB", () => {
  const allowed = new Set(["vibe-theme", "vibe-reduced-motion"]);
  const files = [...walkSourceFiles("app"), ...walkSourceFiles("components"), ...walkSourceFiles("lib")];

  for (const file of files) {
    const src = read(file)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    assert.ok(!/\bindexedDB\b/.test(src), `${file} must not use indexedDB`);
    assert.ok(!/\bsessionStorage\b/.test(src), `${file} must not use sessionStorage`);

    const matches = src.matchAll(/localStorage\.setItem\(\s*["'`]([^"'`]+)["'`]/g);
    for (const match of matches) {
      const key = match[1];
      assert.ok(
        allowed.has(key),
        `${file} writes disallowed localStorage key "${key}" (allowed: ${[...allowed].join(", ")})`,
      );
    }
  }
});

test("service worker excludes protected paths, caches only static assets, and omits message text from push", () => {
  const sw = read("public/sw.js");
  assert.match(sw, /PROTECTED_PREFIXES\s*=\s*\["\/api",\s*"\/chat",\s*"\/admin",\s*"\/media"\]/);
  assert.match(sw, /if \(isProtectedPath\(url\.pathname\)\) return;/);
  assert.match(sw, /\/_next\/static\//);
  assert.match(sw, /\/manifest\.webmanifest/);
  assert.match(sw, /request\.headers\.has\("authorization"\)/);
  assert.match(sw, /response\.headers\.has\("set-cookie"\)/);
  assert.match(sw, /response\.headers\.has\("authorization"\)/);
  assert.match(sw, /const bodyText = kind === "media" \? "New media" : "New message";/);
  assert.ok(!/parsed\.body/.test(sw), "Push handler must not display message body text");
});

test("in-app notification helper sends generic New message with conversationId only", () => {
  const shell = read("components/chat-shell.tsx");
  const fnMatch = shell.match(/const showPushNotification = useCallback\([\s\S]*?\}, \[\]\);/);
  assert.ok(fnMatch, "showPushNotification not found in chat-shell.tsx");
  assert.match(fnMatch[0], /body:\s*"New message"/);
  assert.match(fnMatch[0], /conversationId/);
  assert.ok(!/getMediaPreviewLabel/.test(fnMatch[0]), "showPushNotification must not render message text");
});
