/*
 * Hillora Tales on Cloudflare: the same API as server/server.js, as a Worker.
 *
 * Static files (the website and the /admin panel) are served by Workers Static Assets.
 * The API and uploaded photos are handled by one Durable Object, HilloraStore, which keeps
 * everything in its built-in SQLite database: site content, backups, enquiries, photos,
 * sessions and rate limits. It is created automatically on deploy; nothing to set up.
 *
 * Secret to set in Cloudflare (Workers & Pages → hillora → Settings → Variables and Secrets):
 *   ADMIN_PASSWORD  password for /admin until one is set from the admin panel
 */
import { DurableObject } from "cloudflare:workers";
import "./window-shim.js";
import "../data.js";
import V from "../server/validate.js";

const SEED = globalThis.window.HILLORA;
const SESSION_HOURS = 12;
const COOKIE = "hillora_admin";
const MAX_BACKUPS = 30;
const MAX_ENQUIRIES = 5000;
const UPLOAD_LIMIT = 10 * 1024 * 1024;
const CHUNK = 1024 * 1024; // SQLite values are capped at 2 MB, so photos are stored in 1 MB parts
const PBKDF2_ITERATIONS = 100000;

const ADMIN_CSP = "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const BASE_HEADERS = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin" };

/* ---------- Worker entry ---------- */

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;

    if (path.startsWith("/api/") || path.startsWith("/uploads/")) {
      return env.STORE.get(env.STORE.idFromName("main")).fetch(request);
    }

    const res = await env.ASSETS.fetch(request);
    // The admin panel page gets a strict Content-Security-Policy and is never cached.
    if ((path === "/admin" || path.startsWith("/admin/")) && /text\/html/.test(res.headers.get("Content-Type") || "")) {
      const headers = new Headers(res.headers);
      headers.set("Content-Security-Policy", ADMIN_CSP);
      headers.set("X-Frame-Options", "DENY");
      headers.set("Cache-Control", "no-store");
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers: headers });
    }
    return res;
  },
};

/* ---------- Helpers ---------- */

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function json(status, data, extra) {
  return new Response(JSON.stringify(data), {
    status: status,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, BASE_HEADERS, extra),
  });
}

async function readBytes(request, limit) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > limit) throw new HttpError(413, "That is too large.");
  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.byteLength > limit) throw new HttpError(413, "That is too large.");
  return buf;
}
async function readJson(request, limit) {
  const buf = await readBytes(request, limit || 1024 * 1024);
  try { return JSON.parse(new TextDecoder().decode(buf) || "{}"); }
  catch (e) { throw new HttpError(400, "Invalid JSON"); }
}

function hex(bytes) {
  return Array.prototype.map.call(new Uint8Array(bytes), function (b) { return b.toString(16).padStart(2, "0"); }).join("");
}
function randomHex(n) { return hex(crypto.getRandomValues(new Uint8Array(n))); }
async function sha256(textValue) { return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(textValue))); }
function sameBytes(a, b) {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
async function pbkdf2(pw, saltHex, iterations) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(pw)), "PBKDF2", false, ["deriveBits"]);
  const salt = new Uint8Array(saltHex.match(/../g).map(function (h) { return parseInt(h, 16); }));
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: iterations }, key, 256));
}

function parseCookies(request) {
  const out = {};
  String(request.headers.get("Cookie") || "").split(";").forEach(function (p) {
    const i = p.indexOf("=");
    if (i > 0) { try { out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch (e) { /* ignore bad cookie */ } }
  });
  return out;
}

/* ---------- Storage (Durable Object with SQLite) ---------- */

export class HilloraStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    [
      "CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
      "CREATE TABLE IF NOT EXISTS backups (name TEXT PRIMARY KEY, data TEXT NOT NULL)",
      "CREATE TABLE IF NOT EXISTS enquiries (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, data TEXT NOT NULL)",
      "CREATE TABLE IF NOT EXISTS uploads (name TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (name, part))",
      "CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL)",
      "CREATE TABLE IF NOT EXISTS hits (key TEXT PRIMARY KEY, n INTEGER NOT NULL, reset INTEGER NOT NULL)",
    ].forEach((q) => this.sql.exec(q));
  }

  rows(query, ...args) { return this.sql.exec(query, ...args).toArray(); }
  getKv(key) {
    const r = this.rows("SELECT value FROM kv WHERE key = ?", key)[0];
    return r ? JSON.parse(r.value) : null;
  }
  setKv(key, value) { this.sql.exec("INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)", key, JSON.stringify(value)); }

  /* Site content */

  getSite() {
    let site = this.getKv("site");
    if (!site) {
      site = V.seedSite(SEED);
      site.updatedAt = new Date().toISOString();
      this.setKv("site", site);
    }
    return site;
  }

  saveSite(input, who) {
    const clean = V.cleanSite(input);
    const prev = this.getKv("site");
    if (prev) {
      const name = "site-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
      this.sql.exec("INSERT OR REPLACE INTO backups (name, data) VALUES (?, ?)", name, JSON.stringify(prev));
      this.sql.exec("DELETE FROM backups WHERE name NOT IN (SELECT name FROM backups ORDER BY name DESC LIMIT ?)", MAX_BACKUPS);
    }
    clean.updatedAt = new Date().toISOString();
    clean.updatedBy = who || "admin";
    this.setKv("site", clean);
    return clean;
  }

  listBackups() { return this.rows("SELECT name FROM backups ORDER BY name DESC").map((r) => r.name); }

  restoreBackup(name) {
    const r = /^site-[\w-]+\.json$/.test(name) && this.rows("SELECT data FROM backups WHERE name = ?", name)[0];
    if (!r) throw new V.ValidationError("Unknown backup.");
    return this.saveSite(JSON.parse(r.data), "restore");
  }

  /* Admin password and sessions */

  hasPassword() { return !!this.getKv("auth") || !!this.env.ADMIN_PASSWORD; }

  async checkPassword(pw) {
    const auth = this.getKv("auth");
    if (auth) return sameBytes(await pbkdf2(pw, auth.salt, auth.iterations), new Uint8Array(auth.hash.match(/../g).map((h) => parseInt(h, 16))));
    if (!this.env.ADMIN_PASSWORD) return false;
    return sameBytes(await sha256(String(pw)), await sha256(String(this.env.ADMIN_PASSWORD)));
  }

  async setPassword(pw) {
    V.checkNewPassword(pw);
    const salt = randomHex(16);
    this.setKv("auth", { alg: "pbkdf2-sha256", iterations: PBKDF2_ITERATIONS, salt: salt, hash: hex(await pbkdf2(pw, salt, PBKDF2_ITERATIONS)) });
  }

  async newSession() {
    const token = randomHex(32);
    this.sql.exec("DELETE FROM sessions WHERE expires < ?", Date.now());
    this.sql.exec("INSERT INTO sessions (token_hash, expires) VALUES (?, ?)", hex(await sha256(token)), Date.now() + SESSION_HOURS * 3600 * 1000);
    return token;
  }

  async getSession(request) {
    const token = parseCookies(request)[COOKIE];
    if (!token) return null;
    const tokenHash = hex(await sha256(token));
    const r = this.rows("SELECT expires FROM sessions WHERE token_hash = ?", tokenHash)[0];
    if (!r || r.expires < Date.now()) { this.sql.exec("DELETE FROM sessions WHERE token_hash = ?", tokenHash); return null; }
    return { tokenHash: tokenHash };
  }

  // Fixed-window rate limit per visitor IP.
  allow(key, max, windowMs) {
    const now = Date.now();
    const r = this.rows("SELECT n, reset FROM hits WHERE key = ?", key)[0];
    if (!r || r.reset < now) {
      this.sql.exec("DELETE FROM hits WHERE reset < ?", now);
      this.sql.exec("INSERT OR REPLACE INTO hits (key, n, reset) VALUES (?, 1, ?)", key, now + windowMs);
      return true;
    }
    this.sql.exec("UPDATE hits SET n = n + 1 WHERE key = ?", key);
    return r.n + 1 <= max;
  }

  /* Enquiries */

  addEnquiry(body) {
    const item = Object.assign({ id: randomHex(8), createdAt: new Date().toISOString() }, V.cleanEnquiry(body));
    this.sql.exec("INSERT INTO enquiries (id, created_at, data) VALUES (?, ?, ?)", item.id, item.createdAt, JSON.stringify(item));
    this.sql.exec("DELETE FROM enquiries WHERE id NOT IN (SELECT id FROM enquiries ORDER BY created_at DESC, rowid DESC LIMIT ?)", MAX_ENQUIRIES);
    return item;
  }
  listEnquiries() { return this.rows("SELECT data FROM enquiries ORDER BY created_at DESC, rowid DESC").map((r) => JSON.parse(r.data)); }
  updateEnquiry(id, patch) {
    const r = this.rows("SELECT data FROM enquiries WHERE id = ?", id)[0];
    if (!r) return null;
    const item = V.patchEnquiry(JSON.parse(r.data), patch);
    this.sql.exec("UPDATE enquiries SET data = ? WHERE id = ?", JSON.stringify(item), id);
    return item;
  }
  deleteEnquiry(id) {
    const found = this.rows("SELECT id FROM enquiries WHERE id = ?", id).length > 0;
    this.sql.exec("DELETE FROM enquiries WHERE id = ?", id);
    return found;
  }

  /* Uploaded photos */

  saveUpload(bytes) {
    const ext = V.sniff(bytes);
    if (!ext) throw new V.ValidationError("Only JPG, PNG, WebP or GIF images can be uploaded.");
    const name = randomHex(12) + "." + ext;
    for (let i = 0, part = 0; i < bytes.byteLength; i += CHUNK, part++) {
      this.sql.exec("INSERT INTO uploads (name, part, data) VALUES (?, ?, ?)", name, part, bytes.slice(i, i + CHUNK).buffer);
    }
    return "/uploads/" + name;
  }

  serveUpload(request, name) {
    if (!V.UPLOAD_NAME.test(name) || (request.method !== "GET" && request.method !== "HEAD")) {
      return new Response("Not found", { status: 404, headers: Object.assign({ "Content-Type": "text/plain" }, BASE_HEADERS) });
    }
    const parts = this.rows("SELECT data FROM uploads WHERE name = ? ORDER BY part", name);
    if (!parts.length) return new Response("Not found", { status: 404, headers: Object.assign({ "Content-Type": "text/plain" }, BASE_HEADERS) });
    const size = parts.reduce((n, p) => n + p.data.byteLength, 0);
    const out = new Uint8Array(size);
    let at = 0;
    parts.forEach((p) => { out.set(new Uint8Array(p.data), at); at += p.data.byteLength; });
    return new Response(request.method === "HEAD" ? null : out, {
      headers: Object.assign({
        "Content-Type": V.IMAGE_MIME[name.split(".").pop()],
        "Content-Length": String(size),
        "Cache-Control": "public, max-age=31536000, immutable",
      }, BASE_HEADERS),
    });
  }

  /* HTTP */

  async fetch(request) {
    const url = new URL(request.url);
    let path;
    try { path = decodeURIComponent(url.pathname); } catch (e) { return json(400, { error: "Bad request" }); }
    if (path.startsWith("/uploads/")) return this.serveUpload(request, path.slice(9));
    try {
      return await this.api(request, url, path);
    } catch (err) {
      if (err instanceof V.ValidationError) return json(400, { error: err.message });
      if (err instanceof HttpError) return json(err.status, { error: err.message });
      console.error(err);
      return json(500, { error: "Something went wrong on the server." });
    }
  }

  async api(request, url, path) {
    const method = request.method;
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const secure = url.protocol === "https:";
    const cookie = (value, maxAge) => COOKIE + "=" + value + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + maxAge + (secure ? "; Secure" : "");

    // Public
    if (path === "/api/health" && method === "GET") return json(200, { ok: true });
    if (path === "/api/site" && method === "GET") return json(200, V.publicView(this.getSite()));

    if (path === "/api/enquiries" && method === "POST") {
      if (!this.allow("enquiry:" + ip, 20, 60 * 60 * 1000)) return json(429, { error: "Too many requests. Please message us on WhatsApp." });
      const item = this.addEnquiry(await readJson(request, 16 * 1024));
      return json(201, { ok: true, id: item.id });
    }

    if (path === "/api/admin/login" && method === "POST") {
      if (!this.allow("login:" + ip, 10, 15 * 60 * 1000)) return json(429, { error: "Too many attempts. Try again in 15 minutes." });
      if (!this.hasPassword()) return json(503, { error: "No admin password is set. Add the ADMIN_PASSWORD secret in Cloudflare." });
      const body = await readJson(request, 4096);
      if (!(await this.checkPassword(String(body.password || "")))) return json(401, { error: "Wrong password." });
      const token = await this.newSession();
      return json(200, { ok: true }, { "Set-Cookie": cookie(token, SESSION_HOURS * 3600) });
    }

    if (!path.startsWith("/api/admin/")) return json(404, { error: "Not found" });

    // Everything below needs a signed-in admin.
    const session = await this.getSession(request);
    if (!session) return json(401, { error: "Please sign in." });
    // Custom header blocks cross-site form posts (browsers can't add it without CORS, which we never allow).
    if (method !== "GET" && request.headers.get("X-Hillora") !== "1") return json(403, { error: "Missing request header." });

    if (path === "/api/admin/logout" && method === "POST") {
      this.sql.exec("DELETE FROM sessions WHERE token_hash = ?", session.tokenHash);
      return json(200, { ok: true }, { "Set-Cookie": cookie("", 0) });
    }
    if (path === "/api/admin/me" && method === "GET") return json(200, { ok: true });

    if (path === "/api/admin/site" && method === "GET") return json(200, V.withLocalPhotos(this.getSite()));
    if (path === "/api/admin/site" && method === "PUT") {
      const body = await readJson(request, 1024 * 1024);
      // Refuse to overwrite changes saved from another tab or device since this one loaded.
      if (body.baseUpdatedAt && body.baseUpdatedAt !== this.getSite().updatedAt) {
        return json(409, { error: "The content was changed somewhere else since you opened it. Reload to see the latest, then make your edits again." });
      }
      return json(200, this.saveSite(body, "admin"));
    }

    if (path === "/api/admin/backups" && method === "GET") return json(200, this.listBackups());
    if (path === "/api/admin/backups/restore" && method === "POST") {
      const body = await readJson(request, 4096);
      return json(200, this.restoreBackup(String(body.name || "")));
    }

    if (path === "/api/admin/upload" && method === "POST") {
      return json(201, { path: this.saveUpload(await readBytes(request, UPLOAD_LIMIT)) });
    }

    if (path === "/api/admin/enquiries" && method === "GET") return json(200, this.listEnquiries());
    const em = /^\/api\/admin\/enquiries\/([a-f0-9]{16})$/.exec(path);
    if (em && method === "PATCH") {
      const item = this.updateEnquiry(em[1], await readJson(request, 8192));
      return item ? json(200, item) : json(404, { error: "Not found" });
    }
    if (em && method === "DELETE") {
      return this.deleteEnquiry(em[1]) ? json(200, { ok: true }) : json(404, { error: "Not found" });
    }

    if (path === "/api/admin/password" && method === "POST") {
      const body = await readJson(request, 4096);
      if (!(await this.checkPassword(String(body.current || "")))) return json(401, { error: "Current password is wrong." });
      await this.setPassword(body.next);
      // Sign out every other device.
      this.sql.exec("DELETE FROM sessions WHERE token_hash != ?", session.tokenHash);
      return json(200, { ok: true });
    }

    return json(404, { error: "Not found" });
  }
}
