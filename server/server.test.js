"use strict";
// Run with: npm test
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

// Set TEST_BASE_URL to run the same tests against another deployment of the API,
// e.g. the Cloudflare Worker under `wrangler dev` started with ADMIN_PASSWORD=test-password-123 and empty storage.
const REMOTE = process.env.TEST_BASE_URL;
const dir = REMOTE ? null : fs.mkdtempSync(path.join(os.tmpdir(), "hillora-test-"));
if (!REMOTE) {
  process.env.STORAGE_DIR = dir;
  process.env.ADMIN_PASSWORD = "test-password-123";
}
const { start } = REMOTE ? {} : require("./server");

let server, base, cookie = "";

async function call(method, url, body, opts) {
  opts = opts || {};
  const headers = Object.assign({}, opts.headers);
  if (opts.auth !== false && cookie) headers.Cookie = cookie;
  if (opts.csrf !== false) headers["X-Hillora"] = "1";
  let payload;
  if (Buffer.isBuffer(body)) payload = body;
  else if (body !== undefined) { payload = JSON.stringify(body); headers["Content-Type"] = "application/json"; }
  const res = await fetch(base + url, { method, headers, body: payload });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch (e) { data = text; }
  return { status: res.status, data, headers: res.headers };
}

test.before(async () => {
  if (REMOTE) { base = REMOTE.replace(/\/$/, ""); return; }
  server = start(0);
  await new Promise((r) => server.once("listening", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.after(() => {
  if (REMOTE) return;
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("public site content is seeded from data.js", async () => {
  const r = await call("GET", "/api/site");
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.data.whatsapp, "919846796773");
  assert.strictEqual(r.data.stays.length, 4);
  assert.strictEqual(r.data.stays[0].id, "amrutham");
});

test("static files are served, private files are not", async () => {
  assert.strictEqual((await call("GET", "/")).status, 200);
  assert.strictEqual((await call("GET", "/admin")).status, 200);
  assert.strictEqual((await call("GET", "/assets/logo.png")).status, 200);
  for (const p of ["/server/store.js", "/package.json", "/storage/site.json", "/.git/config", "/assets/../server/server.js", "/admin/..%2fserver%2fserver.js"]) {
    assert.strictEqual((await call("GET", p)).status, 404, p);
  }
});

test("admin API needs a session", async () => {
  assert.strictEqual((await call("GET", "/api/admin/site")).status, 401);
  assert.strictEqual((await call("POST", "/api/admin/login", { password: "nope" })).status, 401);
});

test("login, edit stays and settings, publish", async () => {
  const login = await call("POST", "/api/admin/login", { password: "test-password-123" });
  assert.strictEqual(login.status, 200);
  cookie = login.headers.get("set-cookie").split(";")[0];

  // Without the custom header, writes are refused.
  const site = (await call("GET", "/api/admin/site")).data;
  assert.strictEqual((await call("PUT", "/api/admin/site", site, { csrf: false })).status, 403);

  site.settings.rates.weekday = 4800;
  site.settings.announcement = "Monsoon offer <b>10% off</b>";
  site.stays[1].hidden = true;
  site.stays.push({
    name: "Tea Garden Cottage", type: "Cottage", tagline: "Cosy cottage", bedrooms: 1, adults: 2, children: 1,
    amenities: ["🌿 Garden"], photos: ["https://example.com/a.jpg", "javascript:alert(1)"], rates: { weekday: 3500, weekend: "" },
  });
  const put = await call("PUT", "/api/admin/site", Object.assign({ baseUpdatedAt: site.updatedAt }, site));
  assert.strictEqual(put.status, 200, JSON.stringify(put.data));

  const pub = (await call("GET", "/api/site")).data;
  assert.strictEqual(pub.rates.weekday, 4800);
  assert.strictEqual(pub.announcement, "Monsoon offer b10% off/b");
  assert.strictEqual(pub.stays.length, 4); // one hidden, one added
  assert.ok(!pub.stays.some((s) => s.id === "aranyam"));
  const added = pub.stays.find((s) => s.id === "tea-garden-cottage");
  assert.deepStrictEqual(added.photos, ["https://example.com/a.jpg"]);
  assert.deepStrictEqual(added.rates, { weekday: 3500, weekend: null });
  assert.strictEqual(added.hidden, undefined);

  // A stale save is refused.
  const stale = await call("PUT", "/api/admin/site", Object.assign({ baseUpdatedAt: site.updatedAt }, site));
  assert.strictEqual(stale.status, 409);

  // A backup was written and can be restored.
  const backups = (await call("GET", "/api/admin/backups")).data;
  assert.strictEqual(backups.length, 1);
  const restored = await call("POST", "/api/admin/backups/restore", { name: backups[0] });
  assert.strictEqual(restored.status, 200);
  assert.strictEqual((await call("GET", "/api/site")).data.rates.weekday, 4500);
});

test("invalid content is rejected", async () => {
  const site = (await call("GET", "/api/admin/site")).data;
  const bad = JSON.parse(JSON.stringify(site));
  bad.stays[0].photos = [];
  assert.strictEqual((await call("PUT", "/api/admin/site", bad)).status, 400);
  const dup = JSON.parse(JSON.stringify(site));
  dup.stays[1].id = dup.stays[0].id;
  assert.strictEqual((await call("PUT", "/api/admin/site", dup)).status, 400);
  const allHidden = JSON.parse(JSON.stringify(site));
  allHidden.stays.forEach((s) => { s.hidden = true; });
  assert.strictEqual((await call("PUT", "/api/admin/site", allHidden)).status, 400);
});

test("Drive and uploaded photos with local WebP copies are served from assets/stays", async () => {
  const site = (await call("GET", "/api/admin/site")).data;
  const stay = site.stays.find((s) => s.id === "amrutham");
  stay.photos = ["1i7YBjfp-YmIyBggwglyLLGT056H8-MM3", "/uploads/c91e300be699e97f392e4f4f.jpg", "https://example.com/x.jpg", "/assets/stays/amrutham-2.webp"];
  const put = await call("PUT", "/api/admin/site", site);
  assert.strictEqual(put.status, 200, JSON.stringify(put.data));
  const expected = ["/assets/stays/amrutham-1.webp", "/assets/stays/home-stay-1.webp", "https://example.com/x.jpg", "/assets/stays/amrutham-2.webp"];
  assert.deepStrictEqual((await call("GET", "/api/site")).data.stays.find((s) => s.id === "amrutham").photos, expected);
  assert.deepStrictEqual((await call("GET", "/api/admin/site")).data.stays.find((s) => s.id === "amrutham").photos, expected);
  for (const p of ["/assets/stays/amrutham-1.webp", "/assets/stays/amrutham-1-sm.webp"]) assert.strictEqual((await call("GET", p)).status, 200, p);
  // Paths outside assets/stays are not accepted as photos.
  stay.photos = ["/assets/../server/server.js"];
  assert.strictEqual((await call("PUT", "/api/admin/site", site)).status, 400);
});

test("photo upload accepts images only", async () => {
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da6364f8ffbf1e000502027f3d1d4a5a0000000049454e44ae426082", "hex");
  const up = await call("POST", "/api/admin/upload", png, { headers: { "Content-Type": "image/png" } });
  assert.strictEqual(up.status, 201);
  assert.match(up.data.path, /^\/uploads\/[a-f0-9]{24}\.png$/);
  const img = await fetch(base + up.data.path);
  assert.strictEqual(img.status, 200);
  assert.strictEqual(img.headers.get("content-type"), "image/png");

  const html = await call("POST", "/api/admin/upload", Buffer.from("<script>alert(1)</script>"));
  assert.strictEqual(html.status, 400);
});

test("enquiries are logged and managed", async () => {
  const r = await call("POST", "/api/enquiries", {
    name: "Anu", phone: "9876543210", checkIn: "2027-01-10", checkOut: "2027-01-12", nights: 2,
    rooms: 1, adults: 4, stays: ["Cleopatra"], estimate: 9700,
  }, { auth: false, csrf: false });
  assert.strictEqual(r.status, 201);
  const list = (await call("GET", "/api/admin/enquiries")).data;
  assert.strictEqual(list[0].name, "Anu");
  assert.strictEqual(list[0].status, "new");
  const p = await call("PATCH", "/api/admin/enquiries/" + list[0].id, { status: "confirmed", adminNote: "Paid advance" });
  assert.strictEqual(p.data.status, "confirmed");
  assert.strictEqual((await call("PATCH", "/api/admin/enquiries/" + list[0].id, { status: "bogus" })).status, 400);
  assert.strictEqual((await call("DELETE", "/api/admin/enquiries/" + list[0].id)).status, 200);
  assert.strictEqual((await call("GET", "/api/admin/enquiries")).data.length, 0);
});

test("password change replaces the env password", async () => {
  assert.strictEqual((await call("POST", "/api/admin/password", { current: "wrong", next: "another-password" })).status, 401);
  assert.strictEqual((await call("POST", "/api/admin/password", { current: "test-password-123", next: "short" })).status, 400);
  assert.strictEqual((await call("POST", "/api/admin/password", { current: "test-password-123", next: "another-password" })).status, 200);
  assert.strictEqual((await call("POST", "/api/admin/login", { password: "test-password-123" }, { auth: false })).status, 401);
  assert.strictEqual((await call("POST", "/api/admin/login", { password: "another-password" }, { auth: false })).status, 200);
});
