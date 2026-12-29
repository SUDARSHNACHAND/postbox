# Open On 2027 · அஞ்சல் பெட்டி

A realistic, interactive **3D Transparent Glass Post Box** built with **Three.js r188**, **Rapier 3D Physics**, **React 19**, **Vite**, and **Express 5**, ready for **Vercel** + **PostgreSQL (Neon / Supabase)**.

## Highlights
- **Crystal-clear glass post box** with matte cast-iron dome, red enameled frame, hinged spring mail-slot flap, lower hinged glass-windowed door, latch hasp, hanging padlock, and brass key unlock animation.
- **Empty-to-stacked live container** — starts 100% empty (`0` letters). Every letter posted tumbles down with real Rapier gravity and stacks live inside the glass jar.
- **Live 3D writing & drawing** — click the white ruled paper to type (English & Tamil supported) while the luxury black-and-gold fountain pen writes each letter live, OR switch to **Pen Draw**, **Wax Crayon** (swaps to a matching-color 3D crayon!), or **Eraser** directly on the 3D paper using mouse or mobile touch. Add unlimited pages (`+ Add Page`).
- **Tri-fold animation & 93 stamps** — folds bottom-up, then top-down. Choose from **93 stamps** across Space, Travel, Scenic, Vintage, and Classic hand-drawn collections — plus a **Custom Stamp Designer** and **Photo Upload**.
- **Time-capsule lock until Jan 1, 2027 12:00 AM IST** — posting stays open with **no closing deadline**, while reading/unlocking is strictly locked server-side until `2026-12-31T18:30:00.000Z` (**Jan 1, 2027 00:00 IST**).
- **Share & create your own post box** — anyone can create a shareable box (`/b/<slug>?ref=<code>`) with 1-click Copy Link, WhatsApp Share, and mobile Share API.
- **Hidden Private Admin Vault (`/admin`)** — HMAC-signed `HttpOnly` session cookies + `scrypt` hashed passwords. View all boxes, read letters & crayon drawings early, unlock/re-seal boxes, and monitor silent visitor access logs (completely hidden from public visitors).
- **Responsive for smartphones & laptops** — portrait-aware 3D camera framing, `100dvh` safe-area layout, and touch-friendly drawing controls.

## Local Development

```bash
npm install
npm run build
npm start
```

Open:
- Public Post Box: `http://localhost:3001/`
- Admin Dashboard: `http://localhost:3001/admin` *(default first-run local password: `postbox2027`)*

Local mode stores data persistently in `server/data/store.json` (git-ignored).

## Deploy to Vercel + PostgreSQL

1. Create a free PostgreSQL database on **Neon** or **Supabase** (or **Vercel Postgres**), and copy the `DATABASE_URL` connection string. Tables are auto-created on the first request (schema also available at `db/schema.sql`).
2. Import `https://github.com/SUDARSHNACHAND/postbox` into **Vercel**.
3. Set these **Environment Variables** in Vercel Project Settings:
   - `DATABASE_URL` — your Postgres connection string
   - `ADMIN_PASSWORD` — strong private password for `/admin`
   - `SESSION_SECRET` — random 64-character hex secret for signing Admin cookies
   - `DEFAULT_UNLOCK_AT` — `2026-12-31T18:30:00.000Z` *(January 1, 2027 00:00:00 IST)*
4. Deploy. `vercel.json` routes `/api/*` to `api/index.js` and SPA pages (`/`, `/b/:slug`, `/admin`) to `dist/index.html`.
