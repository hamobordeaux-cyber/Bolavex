# Cloudflare Pages Deployment Guide — BolaVex

## 1. Rotate Exposed Keys First
Before deploying to production, rotate both keys that were shared in chat:
- `FOOTBALL_DATA_TOKEN` (from football-data.org dashboard)
- `GEMINI_API_KEY` (from Google AI Studio)

## 2. Create Cloudflare Pages Project
- **Build output directory:** `dist`
- **Functions directory:** `functions` (auto-detected by Cloudflare Pages)

## 3. Add Server Secrets
In **Cloudflare Dashboard → Pages → Settings → Environment variables (Encrypted / Secrets)**:
- `FOOTBALL_DATA_TOKEN` = `<your rotated token>`
- `GEMINI_API_KEY` = `<your rotated key>`

## 4. Enable Live API in Frontend
Set `window.BV_API_MODE = 'live';` (or `window.BV_API_BASE = 'https://your-domain.pages.dev';`) before the main script in `dist/bolavex.html`.
When unset, `dist/bolavex.html` runs cleanly in offline demo mode (`BV.MOCK`).
