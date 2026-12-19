"use strict";
/*
 * Validation shared by the Node server (store.js) and the Cloudflare Worker (worker/index.js).
 * Pure functions only: no file system, no Node-only APIs.
 */

// Stay photos that were on Google Drive or uploaded as large JPEGs, now served as WebP files from
// assets/stays/ (a full size and a "-sm" size for phones). Applied when content is read, so the
// stored content is left as it was and the admin's next save keeps the local paths.
const PHOTO_MAP = require("./photo-map.json");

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
// A photo is a Google Drive file ID, an uploaded file (/uploads/...), a photo in assets/stays/ or an https URL.
function photo(v) {
  const s = String(v || "").trim();
  if (/^[A-Za-z0-9_-]{10,80}$/.test(s)) return s;
  if (UPLOAD_PATH.test(s)) return s;
  if (/^\/assets\/stays\/[a-z0-9-]{1,80}\.webp$/.test(s)) return s;
  if (/^https:\/\/[^\s"'<>()\\]+$/.test(s) && s.length < 600) return s;
  return null;
}
const UPLOAD_NAME = /^[a-f0-9]{24}\.(jpg|png|webp|gif)$/;
const UPLOAD_PATH = /^\/uploads\/[a-f0-9]{24}\.(jpg|png|webp|gif)$/;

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

// The first content: the window.HILLORA object that ships in data.js.
function seedSite(H) {
  return cleanSite({
    settings: {
      whatsapp: H.whatsapp, phoneDisplay: H.phoneDisplay, checkIn: H.checkIn,
      rates: H.rates, heroStay: "cleopatra", announcement: "",
    },
    stays: JSON.parse(JSON.stringify(H.stays)),
  });
}

// Content with known Drive / uploaded photos swapped for their local WebP copies.
function withLocalPhotos(site) {
  return Object.assign({}, site, {
    stays: site.stays.map(function (x) {
      return Object.assign({}, x, { photos: x.photos.map(function (p) { return PHOTO_MAP[p] || p; }) });
    }),
  });
}

// What the public website sees: hidden stays removed, admin fields dropped.
function publicView(site) {
  site = withLocalPhotos(site);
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

const STATUSES = ["new", "contacted", "confirmed", "cancelled"];

// A booking request from the website, minus the id and timestamp the store adds.
function cleanEnquiry(e) {
  e = e || {};
  const item = {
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
    stays: (Array.isArray(e.stays) ? e.stays : []).map(function (x) { return text(x, 80); }).slice(0, 10),
    estimate: int(e.estimate, 0, 100000000, 0),
    requirement: text(e.requirement, 40),
    pool: text(e.pool, 40),
    notes: text(e.notes, 1000),
    adminNote: "",
  };
  if (!item.name) throw new ValidationError("Name is required.");
  return item;
}

// Apply an admin's status / note change to an enquiry in place.
function patchEnquiry(item, patch) {
  patch = patch || {};
  if (patch.status !== undefined) {
    if (STATUSES.indexOf(patch.status) < 0) throw new ValidationError("Unknown status.");
    item.status = patch.status;
  }
  if (patch.adminNote !== undefined) item.adminNote = text(patch.adminNote, 1000);
  return item;
}

function checkNewPassword(pw) {
  if (typeof pw !== "string" || pw.length < 10) throw new ValidationError("Use a password of at least 10 characters.");
}

// Check an upload's first bytes so only real images are stored. Takes a Buffer or Uint8Array.
function sniff(buf) {
  const b = buf;
  const ascii = function (from, to) { return String.fromCharCode.apply(null, Array.prototype.slice.call(b, from, to)); };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length > 8 && PNG.every(function (v, i) { return b[i] === v; })) return "png";
  if (b.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (b.length > 6 && /^GIF8[79]a$/.test(ascii(0, 6))) return "gif";
  return null;
}
const IMAGE_MIME = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };

module.exports = {
  ValidationError, text, int, slug, photo, UPLOAD_NAME,
  cleanSite, seedSite, publicView, withLocalPhotos, PHOTO_MAP,
  STATUSES, cleanEnquiry, patchEnquiry, checkNewPassword,
  sniff, IMAGE_MIME,
};
