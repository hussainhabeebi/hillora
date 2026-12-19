"use strict";
/*
 * Hillora Tales backend. No dependencies: run with `npm start` (Node 18+).
 *
 *   PORT            port to listen on (default 3000)
 *   ADMIN_PASSWORD  password for /admin until one is set from the admin panel
 *   STORAGE_DIR     where content, uploads and enquiries are kept (default ./storage)
 *   TRUST_PROXY=1   read the visitor's IP from X-Forwarded-For (set this behind Render, Railway, Nginx...)
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const store = require("./store");

const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT) || 3000;
const TRUST_PROXY = process.env.TRUST_PROXY === "1";
const SESSION_HOURS = 12;
const COOKIE = "hillora_admin";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

// Only these files are served from the project root; server code and storage never are.
const ROOT_FILES = new Set(["index.html", "styles.css", "app.js", "data.js", "sw.js", "manifest.webmanifest", "sitemap.xml", "robots.txt"]);

/* ---------- Helpers ---------- */

function clientIp(req) {
  if (TRUST_PROXY) {
    const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    if (fwd) return fwd;
  }
  return req.socket.remoteAddress || "unknown";
}

function send(res, status, body, headers) {
  const h = Object.assign({ "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin" }, headers);
  res.writeHead(status, h);
  res.end(body);
}
function json(res, status, data, headers) {
  send(res, status, JSON.stringify(data), Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, headers));
}

function readBody(req, limit) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    req.on("data", function (c) {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error("Too large"), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", function () { resolve(Buffer.concat(chunks)); });
    req.on("error", reject);
  });
}
async function readJson(req, limit) {
  const buf = await readBody(req, limit || 1024 * 1024);
  try { return JSON.parse(buf.toString("utf8") || "{}"); }
  catch (e) { throw Object.assign(new Error("Invalid JSON"), { status: 400 }); }
}

// Simple fixed-window rate limiter.
function limiter(max, windowMs) {
  const hits = new Map();
  setInterval(function () {
    const now = Date.now();
    hits.forEach(function (v, k) { if (v.reset < now) hits.delete(k); });
  }, windowMs).unref();
  return function (key) {
    const now = Date.now();
    let h = hits.get(key);
    if (!h || h.reset < now) { h = { n: 0, reset: now + windowMs }; hits.set(key, h); }
    h.n++;
    return h.n <= max;
  };
}
const loginLimit = limiter(10, 15 * 60 * 1000);
const enquiryLimit = limiter(20, 60 * 60 * 1000);

/* ---------- Sessions ---------- */

const sessions = new Map();

function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || "").split(";").forEach(function (p) {
    const i = p.indexOf("=");
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function isHttps(req) {
  return req.socket.encrypted || (TRUST_PROXY && req.headers["x-forwarded-proto"] === "https");
}
function cookieHeader(req, value, maxAge) {
  return COOKIE + "=" + value + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + maxAge + (isHttps(req) ? "; Secure" : "");
}
function getSession(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const s = sessions.get(token);
  if (!s || s.expires < Date.now()) { sessions.delete(token); return null; }
  return Object.assign({ token: token }, s);
}

/* ---------- Static files ---------- */

function serveFile(res, filePath, cache) {
  fs.stat(filePath, function (err, st) {
    if (err || !st.isFile()) return send(res, 404, "Not found", { "Content-Type": "text/plain" });
    const type = MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": type,
      "Content-Length": st.size,
      "Cache-Control": cache,
      "X-Content-Type-Options": "nosniff",
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

// Resolve a path inside `base`, refusing anything that escapes it or touches dotfiles.
function safeJoin(base, rel) {
  if (rel.split("/").some(function (p) { return p.startsWith("."); })) return null;
  const full = path.resolve(base, "." + path.sep + rel);
  return full.startsWith(base + path.sep) ? full : null;
}

const ADMIN_CSP = "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

function serveStatic(req, res, pathname) {
  if (pathname === "/admin" || pathname === "/admin/") {
    res.setHeader("Content-Security-Policy", ADMIN_CSP);
    res.setHeader("X-Frame-Options", "DENY");
    return serveFile(res, path.join(ROOT, "admin", "index.html"), "no-store");
  }
  if (pathname.startsWith("/admin/")) {
    const f = safeJoin(path.join(ROOT, "admin"), pathname.slice(7));
    return f ? serveFile(res, f, "no-cache") : send(res, 404, "Not found");
  }
  if (pathname.startsWith("/uploads/")) {
    const name = pathname.slice(9);
    if (!/^[a-f0-9]{24}\.(jpg|png|webp|gif)$/.test(name)) return send(res, 404, "Not found");
    return serveFile(res, path.join(store.UPLOADS, name), "public, max-age=31536000, immutable");
  }
  if (pathname.startsWith("/assets/")) {
    const f = safeJoin(path.join(ROOT, "assets"), pathname.slice(8));
    return f ? serveFile(res, f, "public, max-age=86400") : send(res, 404, "Not found");
  }
  const name = pathname === "/" ? "index.html" : pathname.slice(1);
  if (ROOT_FILES.has(name)) return serveFile(res, path.join(ROOT, name), "no-cache");
  send(res, 404, "Not found", { "Content-Type": "text/plain" });
}

/* ---------- API ---------- */

async function api(req, res, pathname) {
  const method = req.method;
  const ip = clientIp(req);

  // Public
  if (pathname === "/api/health" && method === "GET") return json(res, 200, { ok: true });

  if (pathname === "/api/site" && method === "GET") return json(res, 200, store.publicSite());

  if (pathname === "/api/enquiries" && method === "POST") {
    if (!enquiryLimit(ip)) return json(res, 429, { error: "Too many requests. Please message us on WhatsApp." });
    const body = await readJson(req, 16 * 1024);
    const item = store.addEnquiry(body);
    return json(res, 201, { ok: true, id: item.id });
  }

  if (pathname === "/api/admin/login" && method === "POST") {
    if (!loginLimit(ip)) return json(res, 429, { error: "Too many attempts. Try again in 15 minutes." });
    if (!store.hasPassword()) return json(res, 503, { error: "No admin password is set. Start the server with ADMIN_PASSWORD." });
    const body = await readJson(req, 4096);
    if (!store.checkPassword(String(body.password || ""))) return json(res, 401, { error: "Wrong password." });
    const token = crypto.randomBytes(32).toString("hex");
    sessions.set(token, { expires: Date.now() + SESSION_HOURS * 3600 * 1000 });
    return json(res, 200, { ok: true }, { "Set-Cookie": cookieHeader(req, token, SESSION_HOURS * 3600) });
  }

  if (!pathname.startsWith("/api/admin/")) return json(res, 404, { error: "Not found" });

  // Everything below needs a signed-in admin.
  const session = getSession(req);
  if (!session) return json(res, 401, { error: "Please sign in." });
  // Custom header blocks cross-site form posts (browsers can't add it without CORS, which we never allow).
  if (method !== "GET" && req.headers["x-hillora"] !== "1") return json(res, 403, { error: "Missing request header." });

  if (pathname === "/api/admin/logout" && method === "POST") {
    sessions.delete(session.token);
    return json(res, 200, { ok: true }, { "Set-Cookie": cookieHeader(req, "", 0) });
  }
  if (pathname === "/api/admin/me" && method === "GET") return json(res, 200, { ok: true });

  if (pathname === "/api/admin/site" && method === "GET") return json(res, 200, store.adminSite());
  if (pathname === "/api/admin/site" && method === "PUT") {
    const body = await readJson(req, 1024 * 1024);
    // Refuse to overwrite changes saved from another tab or device since this one loaded.
    const current = store.getSite();
    if (body.baseUpdatedAt && body.baseUpdatedAt !== current.updatedAt) {
      return json(res, 409, { error: "The content was changed somewhere else since you opened it. Reload to see the latest, then make your edits again." });
    }
    return json(res, 200, store.saveSite(body, "admin"));
  }

  if (pathname === "/api/admin/backups" && method === "GET") return json(res, 200, store.listBackups());
  if (pathname === "/api/admin/backups/restore" && method === "POST") {
    const body = await readJson(req, 4096);
    return json(res, 200, store.restoreBackup(String(body.name || "")));
  }

  if (pathname === "/api/admin/upload" && method === "POST") {
    const buf = await readBody(req, 10 * 1024 * 1024);
    return json(res, 201, { path: store.saveUpload(buf) });
  }

  if (pathname === "/api/admin/enquiries" && method === "GET") return json(res, 200, store.listEnquiries());
  const em = /^\/api\/admin\/enquiries\/([a-f0-9]{16})$/.exec(pathname);
  if (em && method === "PATCH") {
    const item = store.updateEnquiry(em[1], await readJson(req, 8192));
    return item ? json(res, 200, item) : json(res, 404, { error: "Not found" });
  }
  if (em && method === "DELETE") {
    return store.deleteEnquiry(em[1]) ? json(res, 200, { ok: true }) : json(res, 404, { error: "Not found" });
  }

  if (pathname === "/api/admin/password" && method === "POST") {
    const body = await readJson(req, 4096);
    if (!store.checkPassword(String(body.current || ""))) return json(res, 401, { error: "Current password is wrong." });
    store.setPassword(body.next);
    // Sign out every other device.
    sessions.forEach(function (_, k) { if (k !== session.token) sessions.delete(k); });
    return json(res, 200, { ok: true });
  }

  return json(res, 404, { error: "Not found" });
}

/* ---------- Server ---------- */

function handler(req, res) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, "http://x").pathname); }
  catch (e) { return send(res, 400, "Bad request"); }

  if (pathname.startsWith("/api/")) {
    api(req, res, pathname).catch(function (err) {
      if (err instanceof store.ValidationError) return json(res, 400, { error: err.message });
      if (err.status) return json(res, err.status, { error: err.status === 413 ? "That is too large." : err.message });
      console.error(err);
      json(res, 500, { error: "Something went wrong on the server." });
    });
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method not allowed");
  serveStatic(req, res, pathname);
}

function start(port) {
  store.getSite(); // creates storage/site.json from data.js on first run
  const server = http.createServer(handler);
  server.listen(port, function () {
    console.log("Hillora Tales running on http://localhost:" + server.address().port);
    console.log("Admin panel: http://localhost:" + server.address().port + "/admin");
    console.log("Storage: " + store.DIR);
    if (!store.hasPassword()) console.warn("WARNING: no admin password. Set ADMIN_PASSWORD to sign in to /admin.");
  });
  return server;
}

if (require.main === module) start(PORT);

module.exports = { start, handler };
