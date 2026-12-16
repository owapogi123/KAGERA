# KAGERA 24/7 Production Container (Web Studio + Discord Bot + SQLite)
FROM node:22-slim

WORKDIR /app

# Install native build tools for better-sqlite3 and canvas runtime fonts (including CJK for Sumi-e Kanji badges)
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ fonts-dejavu-core fonts-liberation fonts-noto-cjk ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

RUN mkdir -p /data

ENV NODE_ENV=production
ENV PORT=3000
ENV KAGERA_DB_PATH=/data/kagera.db

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["npm", "run", "start:all"]
