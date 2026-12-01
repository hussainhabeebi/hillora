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
Cloudflare static assets (the current production setup), GitHub Pages and other static hosts can't run the backend. Use a host that runs Node.js and has persistent storage:

- **Render**: `render.yaml` is included. In Render choose New → Blueprint, pick this repo and enter an admin password. It adds a 1 GB disk for storage, which needs a paid instance.
- **Railway / Fly.io**: start command `npm start`, and mount a volume at the path you set as `STORAGE_DIR`.
- **VPS or cPanel "Setup Node.js App"**: run `npm start` (for example with pm2 or systemd) behind HTTPS.

Always serve the admin panel over **HTTPS**. Back up the storage folder from time to time.

Run the backend tests with `npm test`.

## Files
- `index.html` — page structure and copy
- `styles.css` — theme (forest green / ivory / gold from the logo)
- `data.js` — starting content, and the fallback when there is no backend
- `app.js` — gallery, lightbox and the 3-step booking flow; loads content from `/api/site`
- `admin/` — the admin panel
- `server/` — the backend (`server.js` HTTP server and API, `store.js` storage and validation, tests)
- `assets/logo.png` — logo

## Homepage sections
Hero slideshow → About Vagamon → Accommodation (stay cards) → Why Hillora Tales → Scenic gallery → Amenities → Guest reviews → Booking → Explore Vagamon → Good to know → FAQ → Enquiry CTA.

## Photos
- **Scenery** (hero, About, Why, gallery, final CTA) lives in `assets/vagamon/`, with gallery videos and their poster images in `assets/vagamon/video/`. The gallery list is `scenery` in `data.js`. Add photos or videos there; keep each video under 25 MB, the Cloudflare per-file limit. Hero slides are in `index.html`. Slides marked `hero__slide--portrait` only show on portrait screens. Landscape originals of 1920px or wider will look sharper in the hero than the current 1280px files.
- **Stay photos** are uploaded in the admin panel or load from Google Drive. A Drive file must be shared as **"Anyone with the link can view"**, or it shows a green placeholder.

## Placeholders to replace
Search `index.html` for `Placeholder`. These are **hidden** on the live page (`hidden` attribute) until real details are added. Remove `hidden` once you have filled them in:
- Guest reviews and the Google rating (Testimonials section)
- Distance from Vagamon town / Kottayam (Why Hillora Tales → Great location)
- Full address and Google Maps link (final Enquiry section). The email `info@hilloratales.com` is live in the enquiry card, footer and structured data.

## Rates
The estimate uses the weekday rate (₹4,500 to start with) and the weekend rate for Friday and Saturday nights (₹5,200), per unit. Both can be changed in the admin panel, for the whole site or per stay. It is labelled **indicative**. Holidays, extra-guest charges (₹900/person, to be confirmed), taxes and dinner are not included. The team confirms the final amount on WhatsApp.

## Hosting
Production runs on **Cloudflare Workers Static Assets** (Worker `hillora`). `wrangler.jsonc` serves the repository root as static files, with no build step. `.assetsignore` keeps repo-only files (README, config, `.git`, and the backend in `server/` and `admin/`) off the site.

Cloudflare Workers Builds settings: production branch `main`, build command empty, deploy command `npx wrangler deploy`.

To test locally, run `python3 -m http.server` and open http://localhost:8000, or run `npx wrangler dev`.

The Cloudflare deploy is static only: it uses `data.js` and has no admin panel. To use the admin panel, run the backend on a Node.js host (see "Hosting the backend" above) and point the domain at it.

## SEO
- Title, description and Open Graph tags target "resort in Vagamon, Kerala".
- `Resort` and `FAQPage` structured data (JSON-LD) are in `index.html`.
- Canonical URL, `sitemap.xml` and `robots.txt` point to https://hilloratales.com/. Submit the sitemap in Google Search Console.
- A Google Business Profile for "Hillora Tales Vagamon" will do the most for local "resort in Kerala" searches.
