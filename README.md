# Hillora Tales Vagamon — booking website

A static, mobile-friendly website for Hillora Tales Vagamon. Guests browse the four stays, choose dates and guests, pick a stay, and review an indicative estimate. Then they tap **Confirm & continue on WhatsApp**, which opens WhatsApp (+91 98467 96773) with the full booking request already written. The team confirms availability, the final amount and payment on WhatsApp.

## Files
- `index.html` — page structure and copy
- `styles.css` — theme (forest green / ivory / gold from the logo)
- `data.js` — **edit this** to change stays, photos (Google Drive file IDs), capacities, rates, WhatsApp number
- `app.js` — gallery, lightbox and the 3-step booking flow
- `assets/logo.png` — logo

## Homepage sections
Hero slideshow → About Vagamon → Accommodation (stay cards) → Why Hillora Tales → Scenic gallery → Amenities → Guest reviews → Booking → Explore Vagamon → Good to know → FAQ → Enquiry CTA.

## Photos
- **Scenery** (hero, About, Why, gallery, final CTA) lives in `assets/vagamon/`, with gallery videos and their poster images in `assets/vagamon/video/`. The gallery list is `scenery` in `data.js`. Add photos or videos there; keep each video under 25 MB, the Cloudflare per-file limit. Hero slides are in `index.html`. Slides marked `hero__slide--portrait` only show on portrait screens. Landscape originals of 1920px or wider will look sharper in the hero than the current 1280px files.
- **Stay photos** load from Google Drive by file ID. Each file must be shared as **"Anyone with the link can view"**, or it shows a green placeholder.

## Placeholders to replace
Search `index.html` for `Placeholder`. These are **hidden** on the live page (`hidden` attribute) until real details are added. Remove `hidden` once you have filled them in:
- Guest reviews and the Google rating (Testimonials section)
- Distance from Vagamon town / Kottayam (Why Hillora Tales → Great location)
- Full address and Google Maps link (final Enquiry section). The email `info@hilloratales.com` is live in the enquiry card, footer and structured data.

## Rates
The estimate uses ₹4,500 for weekday nights and ₹5,200 for Friday and Saturday nights, per unit. It is labelled **indicative**. Holidays, extra-guest charges (₹900/person, to be confirmed), taxes and dinner are not included. The team confirms the final amount on WhatsApp.

## Hosting
Production runs on **Cloudflare Workers Static Assets** (Worker `hillora`). `wrangler.jsonc` serves the repository root as static files, with no build step. `.assetsignore` keeps repo-only files (README, config, `.git`) off the site.

Cloudflare Workers Builds settings: production branch `main`, build command empty, deploy command `npx wrangler deploy`.

To test locally, run `python3 -m http.server` and open http://localhost:8000, or run `npx wrangler dev`.

## SEO
- Title, description and Open Graph tags target "resort in Vagamon, Kerala".
- `Resort` and `FAQPage` structured data (JSON-LD) are in `index.html`.
- Canonical URL, `sitemap.xml` and `robots.txt` point to https://hilloratales.com/. Submit the sitemap in Google Search Console.
- A Google Business Profile for "Hillora Tales Vagamon" will do the most for local "resort in Kerala" searches.
