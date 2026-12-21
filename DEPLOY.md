# Deploying KAGERA 24/7 (Discord Bot + Web Studio + OAuth Login)

This project is pre-configured to run **both** the KAGERA Express website and the live Discord bot inside a single container (`npm run start:all`) OR lightweight Discord-bot-only mode (`node index.js` / `npm run bot`) on free Pterodactyl hosts with persistent SQLite storage (`kagera.db`).

## Option 0 — Free No-Card Discord Bot Host (Wispbyte / Bot-Hosting.net — \$0/mo)
1. Create a free Node.js (Node 20/22) server on **Wispbyte** or **Bot-Hosting.net** (no credit card required).
2. Under **Startup / Git**, link your GitHub repository `https://github.com/owapogi123/KAGERA.git` (branch `main`, Auto-Update ON, Main File: `index.js`).
3. Upload/create a `.env` file in the server's **Files** tab with:
   ```env
   DISCORD_TOKEN=YOUR_BOT_TOKEN
   DISCORD_CLIENT_ID=1579637688133230674
   DISCORD_SERVER_INVITE=https://discord.gg/VVhk25xuTs
   DISCORD_ENABLE_MEMBER_INTENT=true
   KAGERA_DB_PATH=kagera.db
   ```
4. Click **Start** — the host runs `npm install` and `node index.js`, keeping KAGERA online **24/7** even when your laptop is off!
5. *(Optional)* Upload your existing local `kagera.db` file into the server's root folder via the **Files** tab if you want to keep all your existing cards & Gold!

## Option A — Railway (Fastest 1-Click Cloud Deploy)
1. Push this repo to GitHub and create a **New Project → Deploy from GitHub Repo** on [railway.app](https://railway.app).
2. Railway automatically detects `railway.json` and `Dockerfile`.
3. Add a **Persistent Volume** mounted at **`/data`** (keeps `kagera.db` safe across deploys).
4. Set your **Environment Variables** in Railway:
   - `DISCORD_TOKEN` — Your Discord Bot Token
   - `DISCORD_CLIENT_ID` — `1579637688133230674`
   - `DISCORD_SERVER_INVITE` — `https://discord.gg/VVhk25xuTs`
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

## Option C — Oracle Cloud Always Free VPS (True \$0/month Forever, 24/7)
Oracle Cloud's **Always Free** tier gives you a permanent Linux VM (never sleeps, persistent disk for `kagera.db`):
1. Create a free account at [cloud.oracle.com](https://www.oracle.com/cloud/free/) and launch an **Always Free Ubuntu VM** (Ampere ARM or AMD Micro).
2. Open TCP port `3000` (or `80`/`443` with Caddy/Nginx for HTTPS) in your Oracle Security List.
3. SSH into your VM and run:
```bash
sudo apt update && sudo apt install -y docker.io git
git clone https://github.com/owapogi123/KAGERA.git
cd KAGERA
docker build -t kagera-bot .
docker run -d --name kagera --restart unless-stopped \
  -p 3000:3000 \
  -v kagera_data:/data \
  -e DISCORD_TOKEN="YOUR_BOT_TOKEN" \
  -e DISCORD_CLIENT_ID="1579637688133230674" \
  -e DISCORD_SERVER_INVITE="https://discord.gg/VVhk25xuTs" \
  -e KAGERA_DB_PATH="/data/kagera.db" \
  kagera-bot
```
With `--restart unless-stopped`, Docker automatically restarts KAGERA after any crash or server reboot — true 24/7 uptime even when your laptop is off.

## Local Unified Test
```bash
npm run build
npm run start:all
```
