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
GitHub Pages and other static hosts can't run the backend. Use a host that runs Node.js and has persistent storage:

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

## Photos
Photos are either uploaded in the admin panel or loaded from Google Drive. A Drive file must be shared as **"Anyone with the link can view"**, or it shows a green placeholder.

## Rates
The estimate uses the weekday rate (₹4,500 to start with) and the weekend rate for Friday and Saturday nights (₹5,200), per unit. Both can be changed in the admin panel, for the whole site or per stay. It is labelled **indicative**. Holidays, extra-guest charges (₹900/person, to be confirmed), taxes and dinner are not included. The team confirms the final amount on WhatsApp.

## Static-only hosting
The site still works without the backend: serve the folder with any static host, and it uses `data.js`. The admin panel and enquiry log need the backend.

## SEO
- Title, description and Open Graph tags target "resort in Vagamon, Kerala".
- `Resort` and `FAQPage` structured data (JSON-LD) are in `index.html`.
- Canonical URL, `sitemap.xml` and `robots.txt` point to https://hilloratales.com/. Submit the sitemap in Google Search Console.
- A Google Business Profile for "Hillora Tales Vagamon" will do the most for local "resort in Kerala" searches.
