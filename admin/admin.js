(function () {
  "use strict";

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var saved = null;   // content as stored on the server
  var draft = null;   // working copy with unsaved edits
  var editing = null; // { index, photos } while the stay editor is open
  var enquiries = [];
  var enqFilter = "all";

  /* ---------- Helpers ---------- */

  function api(method, url, body, raw) {
    var opts = { method: method, headers: { "X-Hillora": "1" }, credentials: "same-origin" };
    if (raw) { opts.body = raw; opts.headers["Content-Type"] = raw.type || "application/octet-stream"; }
    else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers["Content-Type"] = "application/json"; }
    return fetch(url, opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (r.status === 401 && url !== "/api/admin/login" && url !== "/api/admin/password") { showLogin(); }
        if (!r.ok) throw new Error(data.error || "Request failed (" + r.status + ")");
        return data;
      });
    });
  }

  // Build DOM safely: text always goes through textContent.
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === false || v == null) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c != null) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function inr(n) { return "₹" + Math.round(n || 0).toLocaleString("en-IN"); }
  function slug(v) { return String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40); }

  function photoSrc(p, size) {
    if (/^(\/|https:)/.test(p)) return p;
    return "https://drive.google.com/thumbnail?id=" + encodeURIComponent(p) + "&sz=w" + (size || 400);
  }

  // Accept a Drive share link, a bare Drive ID or an https image URL.
  function parsePhoto(v) {
    v = String(v || "").trim();
    var m = /drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=|thumbnail\?id=)([A-Za-z0-9_-]{10,})/.exec(v) ||
            /[?&]id=([A-Za-z0-9_-]{10,})/.exec(v);
    if (m) return m[1];
    if (/^[A-Za-z0-9_-]{10,80}$/.test(v)) return v;
    if (/^https:\/\/[^\s"'<>()\\]+$/.test(v)) return v;
    return null;
  }

  var toastTimer;
  function toast(msg, bad) {
    var t = $("#toast");
    t.textContent = msg;
    t.className = "toast" + (bad ? " toast--bad" : "");
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3500);
  }

  function fmtDate(iso) {
    if (!iso) return "";
    var d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + "T00:00:00") : new Date(iso);
    return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  }
  function fmtTime(iso) {
    return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  }

  /* ---------- Sign in ---------- */

  function showLogin() {
    $("#app").hidden = true;
    $("#login").hidden = false;
    $("#loginForm").password.focus();
  }

  $("#loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target;
    $("#loginErr").textContent = "";
    api("POST", "/api/admin/login", { password: f.password.value })
      .then(function () { f.reset(); start(); })
      .catch(function (err) { $("#loginErr").textContent = err.message; });
  });

  function start() {
    Promise.all([api("GET", "/api/admin/site"), api("GET", "/api/admin/enquiries")]).then(function (res) {
      saved = res[0];
      draft = clone(saved);
      enquiries = res[1];
      $("#login").hidden = true;
      $("#app").hidden = false;
      renderAll();
    }).catch(function () { showLogin(); });
  }

  /* ---------- Tabs ---------- */

  function showPanel(name) {
    $$("[data-panel]").forEach(function (p) { p.hidden = p.getAttribute("data-panel") !== name; });
    var tab = name === "editor" ? "stays" : name;
    $$("#tabs button").forEach(function (b) { b.classList.toggle("is-active", b.getAttribute("data-tab") === tab); });
    window.scrollTo(0, 0);
    if (name === "account") loadBackups();
    if (name === "enquiries") refreshEnquiries();
  }
  $$("#tabs button").forEach(function (b) {
    b.addEventListener("click", function () {
      if (editing && !confirm("Leave this stay without applying your edits?")) return;
      editing = null;
      showPanel(b.getAttribute("data-tab"));
    });
  });

  /* ---------- Save / discard ---------- */

  function dirty() { return JSON.stringify(strip(draft)) !== JSON.stringify(strip(saved)); }
  function strip(x) { return { settings: x.settings, stays: x.stays }; }

  function syncSavebar() {
    $("#savebar").hidden = !dirty();
    document.body.classList.toggle("has-savebar", dirty());
  }

  $("#saveBtn").addEventListener("click", function () {
    var btn = this;
    btn.disabled = true;
    var body = strip(draft);
    body.baseUpdatedAt = saved.updatedAt;
    api("PUT", "/api/admin/site", body)
      .then(function (res) {
        saved = res; draft = clone(res);
        renderAll();
        toast("Saved. The website is updated.");
      })
      .catch(function (err) { toast(err.message, true); })
      .then(function () { btn.disabled = false; });
  });

  $("#discardBtn").addEventListener("click", function () {
    if (!confirm("Discard all unsaved changes?")) return;
    draft = clone(saved);
    editing = null;
    renderAll();
    showPanel("stays");
  });

  window.addEventListener("beforeunload", function (e) {
    if (draft && (dirty() || editing)) { e.preventDefault(); e.returnValue = ""; }
  });

  function renderAll() {
    renderStays();
    renderSettings();
    renderEnquiries();
    syncSavebar();
  }

  /* ---------- Stays list ---------- */

  function renderStays() {
    var list = $("#stayList");
    list.innerHTML = "";
    draft.stays.forEach(function (s, i) {
      var r = s.rates || {};
      var price = (r.weekday != null ? inr(r.weekday) : inr(draft.settings.rates.weekday) + " (default)");
      var li = h("li", { class: "stay" + (s.hidden ? " is-hidden" : ""), draggable: "true" }, [
        h("img", { src: photoSrc(s.photos[0], 300), alt: "", loading: "lazy", class: "stay__img", onerror: function () { this.classList.add("is-broken"); } }),
        h("div", { class: "stay__info" }, [
          h("h3", { text: s.name }),
          h("p", { class: "muted", text: s.type + " · " + s.bedrooms + " bedrooms · " + s.adults + " adults · " + s.photos.length + " photos" }),
          h("p", { class: "stay__price", text: "From " + price + " / night" }),
          s.hidden ? h("span", { class: "tag tag--muted", text: "Hidden" }) : h("span", { class: "tag", text: "On website" }),
        ]),
        h("div", { class: "stay__actions" }, [
          h("button", { class: "icon", type: "button", title: "Move up", "aria-label": "Move " + s.name + " up", disabled: i === 0, onclick: function () { move(i, -1); } }, ["↑"]),
          h("button", { class: "icon", type: "button", title: "Move down", "aria-label": "Move " + s.name + " down", disabled: i === draft.stays.length - 1, onclick: function () { move(i, 1); } }, ["↓"]),
          h("button", { class: "btn btn--line btn--sm", type: "button", onclick: function () { toggleHidden(i); } }, [s.hidden ? "Show" : "Hide"]),
          h("button", { class: "btn btn--primary btn--sm", type: "button", onclick: function () { openEditor(i); } }, ["Edit"]),
        ]),
      ]);
      dragRow(li, i, function (from, to) { reorder(draft.stays, from, to); renderStays(); syncSavebar(); });
      list.appendChild(li);
    });
  }

  function move(i, d) { reorder(draft.stays, i, i + d); renderStays(); syncSavebar(); }
  function reorder(arr, from, to) {
    if (to < 0 || to >= arr.length || from === to) return;
    arr.splice(to, 0, arr.splice(from, 1)[0]);
  }
  function toggleHidden(i) {
    var s = draft.stays[i];
    if (!s.hidden && draft.stays.filter(function (x) { return !x.hidden; }).length === 1) {
      return toast("At least one stay must stay visible.", true);
    }
    s.hidden = !s.hidden;
    renderStays(); syncSavebar();
  }

  // Drag-and-drop reordering (desktop). Arrows work everywhere.
  var dragFrom = null;
  function dragRow(el, i, onDrop) {
    el.addEventListener("dragstart", function (e) { dragFrom = i; el.classList.add("is-drag"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); });
    el.addEventListener("dragend", function () { el.classList.remove("is-drag"); dragFrom = null; });
    el.addEventListener("dragover", function (e) { if (dragFrom !== null) { e.preventDefault(); el.classList.add("is-over"); } });
    el.addEventListener("dragleave", function () { el.classList.remove("is-over"); });
    el.addEventListener("drop", function (e) {
      e.preventDefault(); el.classList.remove("is-over");
      if (dragFrom !== null && dragFrom !== i) onDrop(dragFrom, i);
    });
  }

  /* ---------- Stay editor ---------- */

  var form = $("#stayForm");
  var F = form.elements;

  $("#addStay").addEventListener("click", function () { openEditor(-1); });
  $("#backToStays").addEventListener("click", closeEditor);
  $("#cancelStay").addEventListener("click", closeEditor);

  function closeEditor() {
    if (editing && editorChanged() && !confirm("Leave this stay without applying your edits?")) return;
    editing = null;
    showPanel("stays");
  }

  function openEditor(i) {
    var s = i >= 0 ? draft.stays[i] : {
      name: "", type: "", tagline: "", description: "", story: "", bedrooms: 2, adults: 4, children: 2,
      pool: true, hidden: false, amenities: ["🏊 Swimming pool", "🍳 Complimentary breakfast", "🔥 BBQ & campfire"], photos: [],
    };
    editing = { index: i, photos: s.photos.slice() };
    $("#editorTitle").textContent = i >= 0 ? "Edit " + s.name : "New stay";
    $("#deleteStay").hidden = i < 0;
    F.name.value = s.name;
    F.type.value = s.type;
    F.tagline.value = s.tagline;
    F.description.value = s.description;
    F.story.value = s.story;
    F.bedrooms.value = s.bedrooms;
    F.adults.value = s.adults;
    F.children.value = s.children;
    F.pool.checked = s.pool !== false;
    F.childrenNote.value = s.childrenNote || "";
    F.rateWeekday.value = s.rates && s.rates.weekday != null ? s.rates.weekday : "";
    F.rateWeekend.value = s.rates && s.rates.weekend != null ? s.rates.weekend : "";
    F.amenities.value = s.amenities.join("\n");
    F.hidden.checked = !!s.hidden;
    $("#defWd").textContent = draft.settings.rates.weekday.toLocaleString("en-IN");
    $("#defWe").textContent = draft.settings.rates.weekend.toLocaleString("en-IN");
    $("#typeList").innerHTML = "";
    unique(draft.stays.map(function (x) { return x.type; }).concat(["Villa", "Cottage", "Apartment", "Room"]))
      .forEach(function (t) { $("#typeList").appendChild(h("option", { value: t })); });
    $("#stayErr").textContent = "";
    $("#photoErr").textContent = "";
    renderPhotos();
    editing.initial = JSON.stringify(readEditor());
    showPanel("editor");
    F.name.focus();
  }

  function unique(a) { return a.filter(function (x, i) { return x && a.indexOf(x) === i; }); }

  function numOrNull(v) { return v === "" ? null : Math.max(0, Math.round(+v)); }

  function readEditor() {
    var prev = editing.index >= 0 ? draft.stays[editing.index] : null;
    var s = {
      id: prev ? prev.id : "",
      name: F.name.value.trim(),
      type: F.type.value.trim() || "Stay",
      tagline: F.tagline.value.trim(),
      description: F.description.value.trim(),
      story: F.story.value.trim(),
      bedrooms: Math.max(0, +F.bedrooms.value || 0),
      adults: Math.max(1, +F.adults.value || 1),
      children: Math.max(0, +F.children.value || 0),
      pool: F.pool.checked,
      hidden: F.hidden.checked,
      amenities: F.amenities.value.split("\n").map(function (a) { return a.trim(); }).filter(Boolean),
      photos: editing.photos.slice(),
    };
    var note = F.childrenNote.value.trim();
    if (note) s.childrenNote = note;
    var wd = numOrNull(F.rateWeekday.value), we = numOrNull(F.rateWeekend.value);
    if (wd !== null || we !== null) s.rates = { weekday: wd, weekend: we };
    return s;
  }
  function editorChanged() { return JSON.stringify(readEditor()) !== editing.initial; }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var s = readEditor();
    var err = $("#stayErr");
    if (!s.name) { err.textContent = "Please give the stay a name."; F.name.focus(); return; }
    if (!s.photos.length) { err.textContent = "Add at least one photo."; return; }
    if (!s.id) {
      var base = slug(s.name) || "stay", id = base, n = 2;
      while (draft.stays.some(function (x) { return x.id === id; })) id = base + "-" + n++;
      s.id = id;
    }
    var others = draft.stays.filter(function (x, i) { return i !== editing.index && !x.hidden; });
    if (s.hidden && !others.length) { err.textContent = "At least one stay must stay visible on the website."; return; }
    if (editing.index >= 0) draft.stays[editing.index] = s;
    else draft.stays.push(s);
    editing = null;
    renderAll();
    showPanel("stays");
    toast("Stay updated. Press Save & publish to put it live.");
  });

  $("#deleteStay").addEventListener("click", function () {
    var s = draft.stays[editing.index];
    var visible = draft.stays.filter(function (x) { return !x.hidden; });
    if (!s.hidden && visible.length === 1) return toast("You can't delete the only visible stay.", true);
    if (!confirm("Delete \"" + s.name + "\"? It disappears from the website when you save.")) return;
    draft.stays.splice(editing.index, 1);
    if (draft.settings.heroStay === s.id) draft.settings.heroStay = "";
    editing = null;
    renderAll();
    showPanel("stays");
  });

  /* Photos */

  function renderPhotos() {
    var ul = $("#photoList");
    ul.innerHTML = "";
    editing.photos.forEach(function (p, i) {
      var img = h("img", { src: photoSrc(p, 400), alt: "Photo " + (i + 1), loading: "lazy" });
      img.addEventListener("error", function () { img.replaceWith(h("span", { class: "photo__broken", text: "Can't load. Check sharing." })); });
      var li = h("li", { class: "photo", draggable: "true" }, [
        img,
        i === 0 ? h("span", { class: "photo__cover", text: "Cover" }) : null,
        h("div", { class: "photo__bar" }, [
          h("button", { type: "button", "aria-label": "Move left", disabled: i === 0, onclick: function () { reorder(editing.photos, i, i - 1); renderPhotos(); } }, ["←"]),
          h("button", { type: "button", "aria-label": "Move right", disabled: i === editing.photos.length - 1, onclick: function () { reorder(editing.photos, i, i + 1); renderPhotos(); } }, ["→"]),
          h("button", { type: "button", class: "del", "aria-label": "Remove photo", onclick: function () { editing.photos.splice(i, 1); renderPhotos(); } }, ["✕"]),
        ]),
      ]);
      dragRow(li, i, function (from, to) { reorder(editing.photos, from, to); renderPhotos(); });
      ul.appendChild(li);
    });
  }

  $("#photoLinkAdd").addEventListener("click", addPhotoLink);
  $("#photoLink").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); addPhotoLink(); } });
  function addPhotoLink() {
    var inp = $("#photoLink");
    var p = parsePhoto(inp.value);
    if (!p) { $("#photoErr").textContent = "That doesn't look like a Google Drive link or an https image URL."; return; }
    $("#photoErr").textContent = "";
    editing.photos.push(p);
    inp.value = "";
    renderPhotos();
  }

  $("#photoFile").addEventListener("change", function (e) {
    var files = Array.prototype.slice.call(e.target.files);
    e.target.value = "";
    if (!files.length) return;
    $("#photoErr").textContent = "";
    var label = $(".upload");
    label.classList.add("is-busy");
    // Upload one at a time so a slow connection doesn't time out.
    files.reduce(function (p, file) {
      return p.then(function () {
        if (file.size > 10 * 1024 * 1024) throw new Error(file.name + " is larger than 10 MB.");
        return shrink(file).then(function (blob) { return api("POST", "/api/admin/upload", undefined, blob); })
          .then(function (res) { editing.photos.push(res.path); renderPhotos(); });
      });
    }, Promise.resolve())
      .catch(function (err) { $("#photoErr").textContent = err.message; })
      .then(function () { label.classList.remove("is-busy"); });
  });

  // Resize big photos in the browser before upload (max 2400px, JPEG) to keep the site fast.
  function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || !window.createImageBitmap) return Promise.resolve(file);
    return createImageBitmap(file).then(function (bmp) {
      var max = 2400, scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
      if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;
      var c = document.createElement("canvas");
      c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      return new Promise(function (res) { c.toBlob(function (b) { res(b || file); }, "image/jpeg", 0.85); });
    }).catch(function () { return file; });
  }

  /* ---------- Website settings ---------- */

  var sf = $("#settingsForm");
  var S = sf.elements;
  function renderSettings() {
    var st = draft.settings;
    S.whatsapp.value = st.whatsapp;
    S.phoneDisplay.value = st.phoneDisplay;
    S.weekday.value = st.rates.weekday;
    S.weekend.value = st.rates.weekend;
    S.extraGuest.value = st.rates.extraGuest;
    S.checkIn.value = st.checkIn;
    S.announcement.value = st.announcement || "";
    var sel = $("#heroSelect");
    sel.innerHTML = "";
    sel.appendChild(h("option", { value: "", text: "First visible stay" }));
    draft.stays.forEach(function (s) { sel.appendChild(h("option", { value: s.id, text: s.name })); });
    sel.value = st.heroStay || "";
  }
  sf.addEventListener("input", function () {
    var st = draft.settings;
    st.whatsapp = S.whatsapp.value.replace(/\D/g, "");
    st.phoneDisplay = S.phoneDisplay.value;
    st.rates.weekday = Math.max(0, +S.weekday.value || 0);
    st.rates.weekend = Math.max(0, +S.weekend.value || 0);
    st.rates.extraGuest = Math.max(0, +S.extraGuest.value || 0);
    st.checkIn = S.checkIn.value;
    st.announcement = S.announcement.value;
    st.heroStay = S.heroStay.value;
    syncSavebar();
  });
  sf.addEventListener("submit", function (e) { e.preventDefault(); });

  /* ---------- Enquiries ---------- */

  function refreshEnquiries() {
    api("GET", "/api/admin/enquiries").then(function (list) { enquiries = list; renderEnquiries(); }).catch(function () {});
  }

  $$("#enqFilter button").forEach(function (b) {
    b.addEventListener("click", function () {
      enqFilter = b.getAttribute("data-f");
      $$("#enqFilter button").forEach(function (x) { x.classList.toggle("is-active", x === b); });
      renderEnquiries();
    });
  });

  function renderEnquiries() {
    var n = enquiries.filter(function (e) { return e.status === "new"; }).length;
    var pill = $("#newCount");
    pill.hidden = !n; pill.textContent = n;

    var wrap = $("#enqList");
    wrap.innerHTML = "";
    var list = enquiries.filter(function (e) { return enqFilter === "all" || e.status === enqFilter; });
    if (!list.length) {
      wrap.appendChild(h("p", { class: "empty", text: enquiries.length ? "Nothing here." : "No enquiries yet. They appear here when guests send a booking request from the website." }));
      return;
    }
    list.forEach(function (e) {
      var guests = e.adults + " adult" + (e.adults === 1 ? "" : "s") +
        (e.kids612 ? ", " + e.kids612 + " child (6–12)" : "") + (e.kidsU6 ? ", " + e.kidsU6 + " below 6" : "");
      var phone = (e.phone || "").replace(/\D/g, "");
      if (phone.length === 10) phone = "91" + phone;
      var status = h("select", { "aria-label": "Status", class: "status status--" + e.status, onchange: function (ev) { patchEnq(e, { status: ev.target.value }); } },
        ["new", "contacted", "confirmed", "cancelled"].map(function (s) {
          var o = h("option", { value: s, text: s[0].toUpperCase() + s.slice(1) });
          if (s === e.status) o.selected = true;
          return o;
        }));
      var note = h("textarea", { rows: "2", placeholder: "Private note (only you see this)", maxlength: "1000" });
      note.value = e.adminNote || "";
      note.addEventListener("change", function () { patchEnq(e, { adminNote: note.value }); });

      var card = h("article", { class: "enq card" }, [
        h("div", { class: "enq__top" }, [
          h("div", {}, [
            h("h3", { text: e.name }),
            h("p", { class: "muted small", text: "Received " + fmtTime(e.createdAt) }),
          ]),
          status,
        ]),
        h("dl", { class: "enq__dl" }, [
          h("dt", { text: "Dates" }), h("dd", { text: fmtDate(e.checkIn) + " → " + fmtDate(e.checkOut) + " · " + e.nights + " night" + (e.nights === 1 ? "" : "s") }),
          h("dt", { text: "Stay" }), h("dd", { text: (e.stays || []).join(" + ") + (e.rooms > 1 ? " (" + e.rooms + " units)" : "") }),
          h("dt", { text: "Guests" }), h("dd", { text: guests }),
          h("dt", { text: "Estimate" }), h("dd", { text: inr(e.estimate) }),
          e.phone ? h("dt", { text: "Phone" }) : null, e.phone ? h("dd", { text: e.phone }) : null,
          e.email ? h("dt", { text: "Email" }) : null, e.email ? h("dd", { text: e.email }) : null,
          e.requirement ? h("dt", { text: "Requirement" }) : null, e.requirement ? h("dd", { text: e.requirement + (e.pool ? " · " + e.pool : "") }) : null,
          e.notes ? h("dt", { text: "Requests" }) : null, e.notes ? h("dd", { text: e.notes }) : null,
        ]),
        note,
        h("div", { class: "enq__actions" }, [
          phone.length >= 8 ? h("a", { class: "btn btn--wa btn--sm", href: "https://wa.me/" + phone, target: "_blank", rel: "noopener" }, ["WhatsApp guest"]) : null,
          e.phone ? h("a", { class: "btn btn--line btn--sm", href: "tel:" + e.phone.replace(/[^\d+]/g, "") }, ["Call"]) : null,
          h("button", { class: "btn btn--danger-line btn--sm", type: "button", onclick: function () { delEnq(e); } }, ["Delete"]),
        ]),
      ]);
      wrap.appendChild(card);
    });
  }

  function patchEnq(e, patch) {
    api("PATCH", "/api/admin/enquiries/" + e.id, patch)
      .then(function (res) { Object.assign(e, res); renderEnquiries(); toast("Saved."); })
      .catch(function (err) { toast(err.message, true); });
  }
  function delEnq(e) {
    if (!confirm("Delete the enquiry from " + e.name + "?")) return;
    api("DELETE", "/api/admin/enquiries/" + e.id)
      .then(function () { enquiries = enquiries.filter(function (x) { return x.id !== e.id; }); renderEnquiries(); })
      .catch(function (err) { toast(err.message, true); });
  }

  /* ---------- Account ---------- */

  $("#pwForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target;
    $("#pwErr").textContent = "";
    if (f.next.value.length < 10) { $("#pwErr").textContent = "Use at least 10 characters."; return; }
    api("POST", "/api/admin/password", { current: f.current.value, next: f.next.value })
      .then(function () { f.reset(); toast("Password updated. Other devices were signed out."); })
      .catch(function (err) { $("#pwErr").textContent = err.message; });
  });

  $("#logoutBtn").addEventListener("click", function () {
    if (dirty() && !confirm("You have unsaved changes. Sign out anyway?")) return;
    api("POST", "/api/admin/logout").catch(function () {}).then(function () { draft = null; showLogin(); });
  });

  function loadBackups() {
    var ul = $("#backupList");
    api("GET", "/api/admin/backups").then(function (list) {
      ul.innerHTML = "";
      if (!list.length) { ul.appendChild(h("li", { class: "muted", text: "No earlier versions yet." })); return; }
      list.forEach(function (name) {
        var m = /^site-(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})-(\d{2})/.exec(name);
        var when = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])).toLocaleString("en-IN") : name;
        ul.appendChild(h("li", {}, [
          h("span", { text: "Before save on " + when }),
          h("button", { class: "btn btn--line btn--sm", type: "button", onclick: function () { restore(name); } }, ["Restore"]),
        ]));
      });
    }).catch(function () {});
  }
  function restore(name) {
    if (!confirm("Replace the live website content with this version? (Your current version is kept as a backup too.)")) return;
    api("POST", "/api/admin/backups/restore", { name: name }).then(function (res) {
      saved = res; draft = clone(res);
      renderAll(); loadBackups();
      toast("Restored. The website is updated.");
    }).catch(function (err) { toast(err.message, true); });
  }

  /* ---------- Go ---------- */

  api("GET", "/api/admin/me").then(start).catch(showLogin);
})();
