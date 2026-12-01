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

/* ---------- Validation ---------- */

// Text is rendered into the page, so angle brackets are never allowed.
function text(v, max, fallback) {
  if (v === undefined || v === null) return fallback === undefined ? "" : fallback;
  return String(v).replace(/[<>]/g, "").replace(/\s+$/g, "").slice(0, max);
}
function int(v, min, max, fallback) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
function slug(v) {
  return String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}
// A photo is a Google Drive file ID, an uploaded file (/uploads/...) or an https URL.
function photo(v) {
  const s = String(v || "").trim();
  if (/^[A-Za-z0-9_-]{10,80}$/.test(s)) return s;
  if (/^\/uploads\/[a-f0-9]{24}\.(jpg|png|webp|gif)$/.test(s)) return s;
  if (/^https:\/\/[^\s"'<>()\\]+$/.test(s) && s.length < 600) return s;
  return null;
}

class ValidationError extends Error {}

function cleanSite(input) {
  if (!input || typeof input !== "object") throw new ValidationError("Content must be an object.");
  const s = input.settings || {};
  const r = s.rates || {};
  const wa = String(s.whatsapp || "").replace(/\D/g, "");
  if (wa.length < 8 || wa.length > 15) throw new ValidationError("WhatsApp number must be 8–15 digits with country code, e.g. 919846796773.");

  const settings = {
    whatsapp: wa,
    phoneDisplay: text(s.phoneDisplay, 40) || "+" + wa,
    checkIn: text(s.checkIn, 30, "2:00 PM") || "2:00 PM",
    rates: {
      weekday: int(r.weekday, 0, 1000000, 0),
      weekend: int(r.weekend, 0, 1000000, 0),
      extraGuest: int(r.extraGuest, 0, 1000000, 0),
    },
    heroStay: slug(s.heroStay),
    announcement: text(s.announcement, 200),
  };

  if (!Array.isArray(input.stays)) throw new ValidationError("Stays must be a list.");
  if (input.stays.length > 50) throw new ValidationError("A maximum of 50 stays is supported.");
  const seen = new Set();
  const stays = input.stays.map(function (x, i) {
    const label = "Stay " + (i + 1);
    const name = text(x.name, 80).trim();
    if (!name) throw new ValidationError(label + ": name is required.");
    const id = slug(x.id) || slug(name);
    if (!id) throw new ValidationError(label + ": name must contain letters or numbers.");
    if (seen.has(id)) throw new ValidationError(name + ": another stay already uses the ID \"" + id + "\".");
    seen.add(id);
    const photos = (Array.isArray(x.photos) ? x.photos : []).map(photo).filter(Boolean).slice(0, 30);
    if (!photos.length) throw new ValidationError(name + ": add at least one photo.");
    const amenities = (Array.isArray(x.amenities) ? x.amenities : [])
      .map(function (a) { return text(a, 60).replace(/"/g, "”").trim(); })
      .filter(Boolean).slice(0, 30);
    const xr = x.rates || {};
    const stay = {
      id: id,
      name: name,
      type: text(x.type, 40).trim() || "Stay",
      tagline: text(x.tagline, 120).trim(),
      description: text(x.description, 1000).trim(),
      story: text(x.story, 1000).trim(),
      bedrooms: int(x.bedrooms, 0, 50, 1),
      adults: int(x.adults, 1, 100, 2),
      children: int(x.children, 0, 100, 0),
      pool: x.pool !== false,
      hidden: x.hidden === true,
      amenities: amenities,
      photos: photos,
    };
    const note = text(x.childrenNote, 120).trim();
    if (note) stay.childrenNote = note;
    // Optional per-stay rates; empty means the site-wide rates apply.
    const wd = xr.weekday === "" || xr.weekday == null ? null : int(xr.weekday, 0, 1000000, null);
    const we = xr.weekend === "" || xr.weekend == null ? null : int(xr.weekend, 0, 1000000, null);
    if (wd !== null || we !== null) stay.rates = { weekday: wd, weekend: we };
    return stay;
  });
  if (!stays.some(function (x) { return !x.hidden; })) throw new ValidationError("At least one stay must be visible on the website.");
  if (settings.heroStay && !seen.has(settings.heroStay)) settings.heroStay = "";

  return { settings: settings, stays: stays };
}

/* ---------- Site content ---------- */

// First run: import the content that ships in data.js.
function seedFromDataJs() {
  const src = fs.readFileSync(path.join(ROOT, "data.js"), "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(src, sandbox, { timeout: 1000 });
  const H = sandbox.window.HILLORA;
  return cleanSite({
    settings: {
      whatsapp: H.whatsapp, phoneDisplay: H.phoneDisplay, checkIn: H.checkIn,
      rates: H.rates, heroStay: "cleopatra", announcement: "",
    },
    stays: JSON.parse(JSON.stringify(H.stays)),
  });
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
function publicSite() {
  const site = getSite();
  const st = site.settings;
  return {
    whatsapp: st.whatsapp,
    phoneDisplay: st.phoneDisplay,
    checkIn: st.checkIn,
    rates: st.rates,
    heroStay: st.heroStay,
    announcement: st.announcement,
    updatedAt: site.updatedAt,
    stays: site.stays.filter(function (x) { return !x.hidden; }).map(function (x) {
      const c = Object.assign({}, x);
      delete c.hidden;
      return c;
    }),
  };
}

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
  if (typeof pw !== "string" || pw.length < 10) throw new ValidationError("Use a password of at least 10 characters.");
  writeJson("auth.json", hashPassword(pw));
}

/* ---------- Enquiries ---------- */

const STATUSES = ["new", "contacted", "confirmed", "cancelled"];

function addEnquiry(e) {
  const list = readJson("enquiries.json", []);
  const stays = (Array.isArray(e.stays) ? e.stays : []).map(function (x) { return text(x, 80); }).slice(0, 10);
  const item = {
    id: crypto.randomBytes(8).toString("hex"),
    createdAt: new Date().toISOString(),
    status: "new",
    name: text(e.name, 80).trim(),
    phone: text(e.phone, 30).trim(),
    email: text(e.email, 120).trim(),
    checkIn: /^\d{4}-\d{2}-\d{2}$/.test(e.checkIn) ? e.checkIn : "",
    checkOut: /^\d{4}-\d{2}-\d{2}$/.test(e.checkOut) ? e.checkOut : "",
    nights: int(e.nights, 0, 365, 0),
    rooms: int(e.rooms, 0, 50, 0),
    adults: int(e.adults, 0, 500, 0),
    kids612: int(e.kids612, 0, 500, 0),
    kidsU6: int(e.kidsU6, 0, 500, 0),
    stays: stays,
    estimate: int(e.estimate, 0, 100000000, 0),
    requirement: text(e.requirement, 40),
    pool: text(e.pool, 40),
    notes: text(e.notes, 1000),
    adminNote: "",
  };
  if (!item.name) throw new ValidationError("Name is required.");
  list.unshift(item);
  writeJson("enquiries.json", list.slice(0, MAX_ENQUIRIES));
  return item;
}

function listEnquiries() { return readJson("enquiries.json", []); }

function updateEnquiry(id, patch) {
  const list = readJson("enquiries.json", []);
  const item = list.find(function (x) { return x.id === id; });
  if (!item) return null;
  if (patch.status !== undefined) {
    if (STATUSES.indexOf(patch.status) < 0) throw new ValidationError("Unknown status.");
    item.status = patch.status;
  }
  if (patch.adminNote !== undefined) item.adminNote = text(patch.adminNote, 1000);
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

// Check the file's first bytes so only real images are stored.
function sniff(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (buf.length > 6 && /^GIF8[79]a$/.test(buf.toString("ascii", 0, 6))) return "gif";
  return null;
}

function saveUpload(buf) {
  const ext = sniff(buf);
  if (!ext) throw new ValidationError("Only JPG, PNG, WebP or GIF images can be uploaded.");
  const name = crypto.randomBytes(12).toString("hex") + "." + ext;
  fs.writeFileSync(path.join(UPLOADS, name), buf);
  return "/uploads/" + name;
}

module.exports = {
  DIR, UPLOADS, IMAGE_TYPES, ValidationError,
  cleanSite, getSite, saveSite, publicSite, listBackups, restoreBackup,
  hasPassword, checkPassword, setPassword,
  addEnquiry, listEnquiries, updateEnquiry, deleteEnquiry, STATUSES,
  saveUpload,
};
