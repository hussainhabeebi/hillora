# Hillora Tales Vagamon — booking website

A static, mobile-friendly website for Hillora Tales Vagamon. Guests browse the four stays, choose dates and guests, pick a stay, and review an indicative estimate. Then they tap **Confirm & continue on WhatsApp**, which opens WhatsApp (+91 98467 96773) with the full booking request already written. The team confirms availability, the final amount and payment on WhatsApp.

## Admin panel (backend)
The site has a small backend with an admin panel at **`/admin`**. Sign in with your password, and you can:

- **Stays**: add new properties, edit name, type, description, capacity, amenities and photos, set per-stay rates, hide or show a stay, reorder them, or delete them.
- **Photos**: upload from your phone or computer (resized automatically), or paste a Google Drive share link.
- **Website**: change the WhatsApp/phone number, weekday/weekend/extra-guest rates, check-in time, which stay's photo appears in the hero, and an announcement bar across the top of the site.
- **Enquiries**: every booking request sent from the website is saved here too. Mark each one New / Contacted / Confirmed / Cancelled, add private notes, and WhatsApp or call the guest in one tap.
- **Account**: change the password, and restore any of the last 30 saved versions of the content.

Edits are collected until you press **Save & publish**. Then the live site updates straight away.

### Run it
Needs Node.js 18 or newer. There are no packages to install.

```bash
ADMIN_PASSWORD='choose-a-strong-password' npm start
```

Open http://localhost:3000 for the site and http://localhost:3000/admin for the admin panel.

| Setting | Meaning |
| --- | --- |
| `ADMIN_PASSWORD` | Password for `/admin`. Once you change the password in the admin panel, that one is used instead. |
| `PORT` | Port to listen on (default `3000`). |
| `STORAGE_DIR` | Where content, uploaded photos and enquiries are stored (default `./storage`). It must be on a disk that survives restarts and deploys. |
| `TRUST_PROXY` | Set to `1` when running behind a proxy or platform such as Render, Railway or Nginx. |

On the first start, the content in `data.js` is copied into `storage/site.json`. From then on, the admin panel is the place to make changes. `data.js` is only used as a fallback if the site is opened without the backend.

### Hosting the backend
**Production runs on Cloudflare** (see "Hosting" below): the admin panel is at **https://hilloratales.com/admin**. The only setup is the admin password:

1. Cloudflare dashboard → **Workers & Pages → hillora → Settings → Variables and Secrets → Add**.
2. Type **Secret**, name `ADMIN_PASSWORD`, value: a strong password. Save.
3. Open `/admin` and sign in. You can then change the password from the **Account** tab; the new one is stored in Cloudflare and replaces the secret.

The Node.js server above is still included for running locally or on another host (Render, Railway, Fly.io, a VPS): `render.yaml` is a ready-made Render blueprint. Always serve the admin panel over **HTTPS**.

Run the backend tests with `npm test`. To run the same tests against the Cloudflare Worker, start it with `npx wrangler dev --port 8787 --var ADMIN_PASSWORD:test-password-123 --persist-to .wrangler/test-state` (empty state) and run `TEST_BASE_URL=http://127.0.0.1:8787 npm test`.

## Files
- `index.html` — page structure and copy
- `styles.css` — theme (forest green / ivory / gold from the logo)
- `data.js` — starting content, and the fallback when there is no backend
- `app.js` — gallery, lightbox and the 3-step booking flow; loads content from `/api/site`
- `admin/` — the admin panel
- `worker/` — the Cloudflare Worker: the API and the `HilloraStore` Durable Object that stores everything
- `server/` — the Node.js server (`server.js`, `store.js`), the validation both versions share (`validate.js`), and tests
- `wrangler.jsonc` — Cloudflare config
- `assets/logo.png` — logo
- `sw.js` — service worker (offline support); `manifest.webmanifest` — app name, icons and shortcuts

## Homepage sections
Hero slideshow → About Vagamon → Accommodation (stay cards) → Why Hillora Tales → Scenic gallery → Amenities → Guest reviews → Booking → Explore Vagamon → Good to know → FAQ → Enquiry CTA.

## Photos
- **Stay photos** are WebP files in `assets/stays/`, each with a full size (up to 1600px) and a `-sm` size (800px) that phones and cards load. The original Google Drive photos and the JPEGs uploaded in the admin panel up to 17 Dec 2026 have WebP copies there; `server/photo-map.json` swaps those Drive IDs and `/uploads/...` paths for the local copies whenever content is read, so the stored content is untouched and the admin's next save keeps the local paths. New photos can still be uploaded in the admin panel, or added as a Drive link shared as **"Anyone with the link can view"**.
- **Scenery** (hero, About, Why, gallery, final CTA) lives in `assets/vagamon/`. Every `.jpg` there has a `.webp` and a smaller `-sm.webp` copy; the page loads WebP and falls back to the JPG. When adding a scenery photo, add all three. The gallery list is `scenery` in `data.js`.
- **Gallery videos** live in `assets/vagamon/video/` with a poster image (`.jpg`, `.webp`, `-sm.webp`) and a light `-sm.mp4` version (360px wide) for phones. Desktop videos play muted in the grid while on screen. On phones and in data-saver mode they don't autoplay: the poster shows a play button, and tapping opens the light version. Keep each video under 25 MB, the Cloudflare per-file limit.
- To make WebP copies: `python3 -c "from PIL import Image; im=Image.open('photo.jpg'); im.save('photo.webp', quality=78); im.thumbnail((800,800)); im.save('photo-sm.webp', quality=78)"`. To make a light video: `ffmpeg -i film.mp4 -an -vf scale=360:-2 -c:v libx264 -crf 29 -movflags +faststart film-sm.mp4`.
- After changing `index.html`, `styles.css`, `app.js` or `data.js`, bump `VERSION` in `sw.js` so installed copies of the site update.

## Placeholders to replace
Search `index.html` for `Placeholder`. These are **hidden** on the live page (`hidden` attribute) until real details are added. Remove `hidden` once you have filled them in:
- Guest reviews and the Google rating (Testimonials section)
- Distance from Vagamon town / Kottayam (Why Hillora Tales → Great location)
- Full address and Google Maps link (final Enquiry section). The email `info@hilloratales.com` is live in the enquiry card, footer and structured data.

## Rates
The estimate uses the weekday rate (₹4,500 to start with) and the weekend rate for Friday and Saturday nights (₹5,200), per unit. Both can be changed in the admin panel, for the whole site or per stay. It is labelled **indicative**. Holidays, extra-guest charges (₹900/person, to be confirmed), taxes and dinner are not included. The team confirms the final amount on WhatsApp.

## Hosting
Production runs on **Cloudflare Workers** (Worker `hillora`), set up in `wrangler.jsonc`:
- **Static Assets** serve the website and the `/admin` panel from the repository root, with no build step. `.assetsignore` keeps repo-only files (README, config, `.git`, `server/`, `worker/`) off the site.
- **`worker/index.js`** handles `/api/*` and `/uploads/*`. All content, backups, enquiries, uploaded photos, sessions and rate limits are stored in one **Durable Object (`HilloraStore`) with built-in SQLite**. Cloudflare creates it on the first deploy, and it is included in the Workers Free plan. Uploaded photos are stored in 1 MB parts, up to 10 MB each.
- On the first request, the content in `data.js` is copied into the database. From then on, the admin panel is the place to make changes.

Cloudflare Workers Builds settings: production branch `main`, build command empty, deploy command `npx wrangler deploy`. The `ADMIN_PASSWORD` secret is set in the dashboard and kept across deploys.

To test locally, run `npx wrangler dev` (add `--var ADMIN_PASSWORD:something` to sign in), or `npm start` for the Node.js version.

## SEO
- Title, description and Open Graph tags target "resort in Vagamon, Kerala".
- `Resort` and `FAQPage` structured data (JSON-LD) are in `index.html`.
- Canonical URL, `sitemap.xml` and `robots.txt` point to https://hilloratales.com/. Submit the sitemap in Google Search Console.
- A Google Business Profile for "Hillora Tales Vagamon" will do the most for local "resort in Kerala" searches.

## Mobile app (installable)
The site is a Progressive Web App, so guests can install it on their phone like an app, with no app store:
- **Android (Chrome, Samsung Internet):** after a few seconds an "Install" card appears, or use the **Install the Hillora Tales app** button in the Contact section.
- **iPhone (Safari):** a card shows how: tap Share, then **Add to Home Screen**.
- Installed, it opens full screen with the bottom tab bar, has Book / Stays / Contact shortcuts on a long-press of the icon, and works offline: pages and photos already viewed stay available, and a notice says when the phone is offline.
- When you change `index.html`, `styles.css`, `app.js` or `data.js`, bump `VERSION` at the top of `sw.js` so installed apps pick up the change.
- Installing needs HTTPS (GitHub Pages, Netlify and Vercel all provide it).
