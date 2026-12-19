"use strict";
/*
 * File-based storage for the Hillora backend.
 * Everything lives under STORAGE_DIR (default ./storage):
 *   site.json       live website content (settings + stays)
 *   auth.json       admin password hash
 *   enquiries.json  booking requests sent from the website
 *   backups/        the last 30 versions of site.json
 *   uploads/        photos uploaded from the admin panel
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
const DIR = path.resolve(process.env.STORAGE_DIR || path.join(ROOT, "storage"));
const UPLOADS = path.join(DIR, "uploads");
const BACKUPS = path.join(DIR, "backups");
const MAX_BACKUPS = 30;
const MAX_ENQUIRIES = 5000;

fs.mkdirSync(UPLOADS, { recursive: true });
fs.mkdirSync(BACKUPS, { recursive: true });

function file(name) { return path.join(DIR, name); }

function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), "utf8")); }
  catch (e) { if (e.code === "ENOENT") return fallback; throw e; }
}

// Write to a temp file and rename, so a crash never leaves half a file.
function writeJson(name, value) {
  const target = file(name);
  const tmp = target + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, target);
}

const V = require("./validate");
const { ValidationError, cleanSite } = V;

/* ---------- Site content ---------- */

// First run: import the content that ships in data.js.
function seedFromDataJs() {
  const src = fs.readFileSync(path.join(ROOT, "data.js"), "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(src, sandbox, { timeout: 1000 });
  return V.seedSite(sandbox.window.HILLORA);
}

function getSite() {
  let site = readJson("site.json", null);
  if (!site) {
    site = seedFromDataJs();
    site.updatedAt = new Date().toISOString();
    writeJson("site.json", site);
  }
  return site;
}

function saveSite(input, who) {
  const clean = cleanSite(input);
  const prev = readJson("site.json", null);
  if (prev) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    fs.writeFileSync(path.join(BACKUPS, "site-" + stamp + ".json"), JSON.stringify(prev, null, 2));
    const old = fs.readdirSync(BACKUPS).filter(function (f) { return f.endsWith(".json"); }).sort();
    old.slice(0, Math.max(0, old.length - MAX_BACKUPS)).forEach(function (f) { fs.unlinkSync(path.join(BACKUPS, f)); });
  }
  clean.updatedAt = new Date().toISOString();
  clean.updatedBy = who || "admin";
  writeJson("site.json", clean);
  return clean;
}

function listBackups() {
  return fs.readdirSync(BACKUPS).filter(function (f) { return /^site-[\w-]+\.json$/.test(f); }).sort().reverse();
}
function restoreBackup(name) {
  if (!/^site-[\w-]+\.json$/.test(name)) throw new ValidationError("Unknown backup.");
  const data = JSON.parse(fs.readFileSync(path.join(BACKUPS, name), "utf8"));
  return saveSite(data, "restore");
}

// What the public website sees: hidden stays removed, admin fields dropped.
function publicSite() { return V.publicView(getSite()); }
// What the admin panel loads: stored content with local copies of known photos.
function adminSite() { return V.withLocalPhotos(getSite()); }

/* ---------- Admin password ---------- */

function hashPassword(pw, salt) {
  salt = salt || crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(pw), salt, 64).toString("hex");
  return { salt: salt, hash: hash };
}

function hasPassword() {
  return !!readJson("auth.json", null) || !!process.env.ADMIN_PASSWORD;
}

function checkPassword(pw) {
  const auth = readJson("auth.json", null);
  if (auth) {
    const h = hashPassword(pw, auth.salt).hash;
    return crypto.timingSafeEqual(Buffer.from(h, "hex"), Buffer.from(auth.hash, "hex"));
  }
  const env = process.env.ADMIN_PASSWORD;
  if (!env) return false;
  const a = crypto.createHash("sha256").update(String(pw)).digest();
  const b = crypto.createHash("sha256").update(env).digest();
  return crypto.timingSafeEqual(a, b);
}

function setPassword(pw) {
  V.checkNewPassword(pw);
  writeJson("auth.json", hashPassword(pw));
}

/* ---------- Enquiries ---------- */

const STATUSES = V.STATUSES;

function addEnquiry(e) {
  const list = readJson("enquiries.json", []);
  const item = Object.assign({ id: crypto.randomBytes(8).toString("hex"), createdAt: new Date().toISOString() }, V.cleanEnquiry(e));
  list.unshift(item);
  writeJson("enquiries.json", list.slice(0, MAX_ENQUIRIES));
  return item;
}

function listEnquiries() { return readJson("enquiries.json", []); }

function updateEnquiry(id, patch) {
  const list = readJson("enquiries.json", []);
  const item = list.find(function (x) { return x.id === id; });
  if (!item) return null;
  V.patchEnquiry(item, patch);
  writeJson("enquiries.json", list);
  return item;
}

function deleteEnquiry(id) {
  const list = readJson("enquiries.json", []);
  const next = list.filter(function (x) { return x.id !== id; });
  writeJson("enquiries.json", next);
  return next.length !== list.length;
}

/* ---------- Uploads ---------- */

const IMAGE_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

function saveUpload(buf) {
  const ext = V.sniff(buf);
  if (!ext) throw new ValidationError("Only JPG, PNG, WebP or GIF images can be uploaded.");
  const name = crypto.randomBytes(12).toString("hex") + "." + ext;
  fs.writeFileSync(path.join(UPLOADS, name), buf);
  return "/uploads/" + name;
}

module.exports = {
  DIR, UPLOADS, IMAGE_TYPES, ValidationError,
  cleanSite, getSite, saveSite, publicSite, adminSite, listBackups, restoreBackup,
  hasPassword, checkPassword, setPassword,
  addEnquiry, listEnquiries, updateEnquiry, deleteEnquiry, STATUSES,
  saveUpload,
};
