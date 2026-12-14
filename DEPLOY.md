# Deploying KAGERA 24/7 (Discord Bot + Web Studio + OAuth Login)

This project is pre-configured to run **both** the KAGERA Express website and the live Discord bot inside a single container (`npm run start:all`) with persistent SQLite storage at `/data/kagera.db` and a `/api/health` endpoint.

## Option A — Railway (Fastest 1-Click Cloud Deploy)
1. Push this repo to GitHub and create a **New Project → Deploy from GitHub Repo** on [railway.app](https://railway.app).
2. Railway automatically detects `railway.json` and `Dockerfile`.
3. Add a **Persistent Volume** mounted at **`/data`** (keeps `kagera.db` safe across deploys).
4. Set your **Environment Variables** in Railway:
   - `DISCORD_TOKEN` — Your Discord Bot Token
   - `DISCORD_CLIENT_ID` — `1579637688133230674`
   - `DISCORD_SERVER_INVITE` — `https://discord.gg/cZZAWqbHS`
   - `KAGERA_DB_PATH` — `/data/kagera.db`
   - *(Optional for Website Discord Login)*:
     - `DISCORD_CLIENT_SECRET` — From Discord Developer Portal → OAuth2
     - `DISCORD_REDIRECT_URI` — `https://<your-railway-domain>/api/auth/discord/callback`
     - `SESSION_SECRET` — Any 32+ character random string
5. In Discord Developer Portal → **OAuth2 → Redirects**, add `https://<your-railway-domain>/api/auth/discord/callback` and toggle **Server Members Intent** ON under **Bot → Privileged Gateway Intents**.

## Option B — Fly.io
```bash
fly launch --no-deploy
fly volumes create kagera_data --region sin --size 1
fly secrets set DISCORD_TOKEN="your_token" DISCORD_CLIENT_SECRET="your_secret" SESSION_SECRET="random_32_char_secret"
fly deploy
```

## Local Unified Test
```bash
npm run build
npm run start:all
```
