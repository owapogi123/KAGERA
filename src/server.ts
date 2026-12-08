import http from "node:http";
import type { DatabaseSync } from "node:sqlite";
import {
  DROP_TTL_MS,
  DropSessionStore,
  addToWishlist,
  createDrop,
  getUserCollection,
  getUserWishlist,
  listCharacters,
  removeFromWishlist,
} from "./game";
import { renderDropImage } from "./render";

const DEFAULT_WEB_USER_ID = "web-preview-user";

const INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Kagera Bot</title>
    <meta
      name="description"
      content="Discord card-dropping and collection bot with rendered 3-card drops, print tracking, and wishlists."
    />
    <meta property="og:title" content="Kagera Bot" />
    <meta
      property="og:description"
      content="Discord card-dropping and collection bot with rendered 3-card drops, print tracking, and wishlists."
    />
    <style>
      :root {
        --bg: #0e0e11;
        --surface: #18181d;
        --surface-alt: #131318;
        --border: #2a2a32;
        --accent: #d9383a;
        --accent-hover: #ef4446;
        --wish: #f06478;
        --text: #f2efe9;
        --muted: #a09d98;
      }

      * {
        box-sizing: border-box;
      }

      html,
      body {
        margin: 0;
        padding: 0;
        min-height: 100%;
        background: var(--bg);
        color: var(--text);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        line-height: 1.5;
      }

      .app {
        max-width: 980px;
        margin: 0 auto;
        height: 100vh;
        height: 100dvh;
        display: flex;
        flex-direction: column;
        padding: 20px 20px 18px;
        gap: 16px;
        overflow: hidden;
      }

      header {
        flex-shrink: 0;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding-bottom: 14px;
        border-bottom: 1px solid var(--border);
      }

      .brand {
        display: flex;
        align-items: baseline;
        gap: 12px;
      }

      h1 {
        margin: 0;
        font-size: 1.45rem;
        font-weight: 700;
        letter-spacing: 0.04em;
        color: var(--text);
        white-space: nowrap;
      }

      .brand-mark {
        color: var(--accent);
      }

      .subtitle {
        margin: 0;
        font-size: 0.9rem;
        color: var(--muted);
      }

      .quick-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }

      button {
        font: inherit;
        cursor: pointer;
        border-radius: 6px;
        transition: background-color 140ms ease, border-color 140ms ease, opacity 140ms ease;
      }

      button:focus-visible,
      input:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: 2px;
      }

      .btn-primary {
        background: var(--accent);
        color: var(--text);
        border: 1px solid var(--accent);
        padding: 10px 16px;
        font-weight: 600;
        font-size: 0.92rem;
      }

      .btn-primary:hover:not(:disabled) {
        background: var(--accent-hover);
        border-color: var(--accent-hover);
      }

      .btn-secondary {
        background: var(--surface);
        color: var(--text);
        border: 1px solid var(--border);
        padding: 10px 14px;
        font-weight: 500;
        font-size: 0.92rem;
      }

      .btn-secondary:hover:not(:disabled) {
        border-color: var(--accent);
      }

      .btn-small {
        background: var(--bg);
        color: var(--text);
        border: 1px solid var(--border);
        padding: 4px 10px;
        font-size: 0.82rem;
        font-weight: 600;
      }

      .btn-small:hover:not(:disabled) {
        border-color: var(--wish);
      }

      .btn-small.active-wish {
        border-color: var(--wish);
        color: var(--wish);
        background: rgba(240, 100, 120, 0.12);
      }

      button:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }

      main {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 12px;
        min-height: 0;
      }

      .feed {
        flex: 1;
        min-height: 0;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 14px;
        background: var(--surface-alt);
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 18px;
      }

      .empty-state {
        margin: auto 0;
        text-align: center;
        padding: 36px 16px;
        color: var(--muted);
      }

      .empty-state h2 {
        margin: 0 0 8px;
        font-size: 1.1rem;
        color: var(--text);
        font-weight: 600;
      }

      .empty-state p {
        margin: 0;
        font-size: 0.94rem;
      }

      .empty-state code,
      .msg-body code,
      .collection-item code {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 4px;
        padding: 2px 6px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 0.84rem;
        color: var(--text);
      }

      .msg {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 14px 16px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .msg-bot {
        border-left: 3px solid var(--accent);
      }

      .msg-header {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
      }

      .msg-author {
        font-weight: 700;
        font-size: 0.9rem;
        color: var(--text);
      }

      .msg-bot .msg-author {
        color: var(--accent);
      }

      .msg-time {
        font-size: 0.78rem;
        color: var(--muted);
      }

      .msg-body {
        margin: 0;
        font-size: 0.95rem;
        color: var(--text);
      }

      .wish-alert {
        margin: 0;
        font-size: 0.9rem;
        font-weight: 600;
        color: var(--wish);
      }

      .drop-image {
        display: block;
        max-width: 100%;
        max-height: 360px;
        width: auto;
        height: auto;
        align-self: flex-start;
        border-radius: 4px;
        background: var(--bg);
      }

      .claim-row {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }

      .btn-claim {
        min-width: 56px;
        min-height: 40px;
        padding: 8px 18px;
        font-weight: 700;
        font-size: 0.95rem;
        background: var(--accent);
        color: var(--text);
        border: 1px solid var(--accent);
      }

      .btn-claim:hover:not(:disabled) {
        background: var(--accent-hover);
      }

      .btn-claim.claimed {
        background: #23232b;
        border-color: var(--border);
        color: var(--muted);
      }

      .collection-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .collection-item {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        background: var(--bg);
        border: 1px solid var(--border);
        border-radius: 4px;
        font-size: 0.92rem;
      }

      .item-meta {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 8px;
      }

      .collection-series {
        color: var(--muted);
        font-style: italic;
      }

      .wish-count {
        color: var(--wish);
        font-weight: 600;
        font-size: 0.86rem;
      }

      .command-form {
        flex-shrink: 0;
        display: flex;
        gap: 10px;
        align-items: stretch;
      }

      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }

      .command-input {
        flex: 1;
        min-width: 0;
        background: var(--surface);
        color: var(--text);
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 12px 14px;
        font: inherit;
        font-size: 0.95rem;
      }

      .command-input::placeholder {
        color: var(--muted);
      }

      .form-error {
        flex-shrink: 0;
        margin: 0;
        font-size: 0.88rem;
        color: #ff7b7d;
        min-height: 1.25em;
      }

      @media (max-width: 600px) {
        .app {
          padding: 14px 14px 14px;
          gap: 12px;
        }

        header {
          flex-direction: column;
          align-items: flex-start;
          gap: 10px;
        }

        .brand {
          flex-direction: column;
          gap: 2px;
        }

        .quick-actions {
          width: 100%;
        }

        .quick-actions button {
          flex: 1 1 auto;
        }

        .feed {
          padding: 14px;
        }
      }
    </style>
  </head>
  <body>
    <div class="app">
      <header>
        <div class="brand">
          <h1><span class="brand-mark">KAGERA</span> BOT</h1>
          <p class="subtitle">3-card anime drop, print &amp; wishlist console</p>
        </div>
        <nav class="quick-actions" aria-label="Bot commands">
          <button type="button" class="btn-primary" id="btn-drop">Drop (k!d)</button>
          <button type="button" class="btn-secondary" id="btn-collection">Collection (k!c)</button>
          <button type="button" class="btn-secondary" id="btn-wishlist">Wishlist (k!wl)</button>
          <button type="button" class="btn-secondary" id="btn-ping">Ping (k!ping)</button>
        </nav>
      </header>

      <main>
        <section class="feed" id="feed" aria-label="Command feed" aria-live="polite">
          <div class="empty-state" id="empty-state">
            <h2>Ready for commands</h2>
            <p>
              Use <code>k!d</code> to drop 3 cards, <code>k!wl</code> or <code>k!wl add gojo</code>
              to manage wishlists, and <code>k!c</code> to inspect your collection.
            </p>
          </div>
        </section>

        <form class="command-form" id="command-form" novalidate>
          <label class="sr-only" for="command-input">Bot command</label>
          <input
            id="command-input"
            class="command-input"
            type="text"
            name="command"
            autocomplete="off"
            placeholder="Type k!d, k!c, k!wl, k!wl add gojo, or k!ping..."
          />
          <button type="submit" class="btn-primary">Send</button>
        </form>
        <p class="form-error" id="form-error" role="alert"></p>
      </main>
    </div>

    <script>
      const feedEl = document.getElementById("feed");
      const emptyStateEl = document.getElementById("empty-state");
      const formEl = document.getElementById("command-form");
      const inputEl = document.getElementById("command-input");
      const errorEl = document.getElementById("form-error");

      function formatTime() {
        return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      }

      function clearEmptyState() {
        if (emptyStateEl && emptyStateEl.parentNode) {
          emptyStateEl.remove();
        }
      }

      function scrollFeedToBottom() {
        feedEl.scrollTop = feedEl.scrollHeight;
      }

      function createMessageCard(author, isBot) {
        clearEmptyState();
        const article = document.createElement("article");
        article.className = isBot ? "msg msg-bot" : "msg";

        const header = document.createElement("div");
        header.className = "msg-header";

        const authorEl = document.createElement("span");
        authorEl.className = "msg-author";
        authorEl.textContent = author;

        const timeEl = document.createElement("span");
        timeEl.className = "msg-time";
        timeEl.textContent = formatTime();

        header.append(authorEl, timeEl);
        article.append(header);
        feedEl.append(article);
        return article;
      }

      function appendTextMessage(author, text, isBot) {
        const card = createMessageCard(author, isBot);
        const body = document.createElement("p");
        body.className = "msg-body";
        body.textContent = text;
        card.append(body);
        scrollFeedToBottom();
      }

      async function handlePing() {
        appendTextMessage("You", "k!ping", false);
        const res = await fetch("/api/ping");
        if (!res.ok) throw new Error("Failed to reach Kagera");
        const data = await res.json();
        appendTextMessage("Kagera", data.reply, true);
      }

      async function handleDrop() {
        appendTextMessage("You", "k!d", false);
        const res = await fetch("/api/drop", { method: "POST" });
        if (!res.ok) throw new Error("Failed to generate card drop");
        const data = await res.json();

        const card = createMessageCard("Kagera", true);

        const body = document.createElement("p");
        body.className = "msg-body";
        body.textContent = "You are dropping 3 cards!";
        card.append(body);

        const wished = data.cards.filter((c) => c.isWishlisted).map((c) => c.name);
        if (wished.length > 0) {
          const alertEl = document.createElement("p");
          alertEl.className = "wish-alert";
          alertEl.textContent = "♥ Wishlist drop: " + wished.join(", ") + "!";
          card.append(alertEl);
        }

        const img = document.createElement("img");
        img.className = "drop-image";
        img.src = data.imageUrl;
        img.alt =
          "3-card drop: " +
          data.cards
            .map((c, i) => (i + 1) + ". " + c.name + " (#" + c.printNumber + ", " + c.wishlistCount + " wishlists)")
            .join(", ");
        img.addEventListener("load", scrollFeedToBottom);
        card.append(img);

        const row = document.createElement("div");
        row.className = "claim-row";

        const buttons = [];
        data.cards.forEach((dropCard, idx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "btn-claim";
          btn.textContent = String(idx + 1);
          btn.setAttribute("aria-label", "Claim card " + (idx + 1) + ": " + dropCard.name);
          btn.addEventListener("click", async () => {
            btn.disabled = true;
            try {
              const claimRes = await fetch("/api/drops/" + encodeURIComponent(data.dropId) + "/claim", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ slot: idx }),
              });
              const claimData = await claimRes.json();
              if (!claimRes.ok) {
                if (claimRes.status === 410) {
                  buttons.forEach((b) => {
                    b.disabled = true;
                    b.classList.add("claimed");
                  });
                } else if (claimRes.status === 409) {
                  btn.classList.add("claimed");
                } else {
                  btn.disabled = false;
                }
                appendTextMessage("Kagera", claimData.error || "Could not claim card.", true);
                return;
              }
              btn.classList.add("claimed");
              appendTextMessage("Kagera", claimData.message, true);
            } catch {
              btn.disabled = false;
              appendTextMessage("Kagera", "Network error while claiming card.", true);
            }
          });
          buttons.push(btn);
          row.append(btn);
        });

        card.append(row);
        scrollFeedToBottom();

        const ttl = Math.max(1000, data.expiresAt - Date.now());
        window.setTimeout(() => {
          buttons.forEach((b) => {
            b.disabled = true;
            b.classList.add("claimed");
          });
        }, ttl);
      }

      async function handleCollection() {
        appendTextMessage("You", "k!c", false);
        const res = await fetch("/api/collection");
        if (!res.ok) throw new Error("Failed to load collection");
        const data = await res.json();

        const card = createMessageCard("Kagera", true);

        if (!data.cards || data.cards.length === 0) {
          const empty = document.createElement("p");
          empty.className = "msg-body";
          empty.textContent = "Your collection is empty. Use k!d to drop cards!";
          card.append(empty);
          scrollFeedToBottom();
          return;
        }

        const title = document.createElement("p");
        title.className = "msg-body";
        title.textContent = "Your Collection (" + data.cards.length + ")";
        card.append(title);

        const list = document.createElement("ul");
        list.className = "collection-list";
        data.cards.forEach((item) => {
          const li = document.createElement("li");
          li.className = "collection-item";

          const meta = document.createElement("div");
          meta.className = "item-meta";

          const code = document.createElement("code");
          code.textContent = item.code;

          const name = document.createElement("strong");
          name.textContent = item.name + " (#" + item.print_number + ")";

          const wish = document.createElement("span");
          wish.className = "wish-count";
          wish.textContent = "♥ " + item.wishlist_count;

          const series = document.createElement("span");
          series.className = "collection-series";
          series.textContent = "— " + item.series;

          meta.append(code, name, wish, series);
          li.append(meta);
          list.append(li);
        });

        card.append(list);
        scrollFeedToBottom();
      }

      async function handleWishlistView() {
        appendTextMessage("You", "k!wl", false);
        const res = await fetch("/api/wishlist");
        if (!res.ok) throw new Error("Failed to load wishlist");
        const data = await res.json();

        const card = createMessageCard("Kagera", true);

        const title = document.createElement("p");
        title.className = "msg-body";
        title.textContent =
          data.items.length > 0
            ? "Your Wishlist (" + data.items.length + ") — toggle any character below:"
            : "Your wishlist is empty. Toggle characters below or type k!wl add <name>:";
        card.append(title);

        const list = document.createElement("ul");
        list.className = "collection-list";
        data.characters.forEach((char) => {
          const li = document.createElement("li");
          li.className = "collection-item";

          const meta = document.createElement("div");
          meta.className = "item-meta";

          const name = document.createElement("strong");
          name.textContent = char.name;

          const prints = document.createElement("code");
          prints.textContent = char.total_prints + " prints";

          const wish = document.createElement("span");
          wish.className = "wish-count";
          wish.textContent = "♥ " + char.wishlist_count;

          const series = document.createElement("span");
          series.className = "collection-series";
          series.textContent = "— " + char.series;

          meta.append(name, prints, wish, series);

          let wished = Boolean(char.is_wishlisted);
          const toggleBtn = document.createElement("button");
          toggleBtn.type = "button";
          toggleBtn.className = wished ? "btn-small active-wish" : "btn-small";
          toggleBtn.textContent = wished ? "♥ Wishlisted" : "+ Wishlist";
          toggleBtn.setAttribute("aria-label", (wished ? "Remove " : "Add ") + char.name + " wishlist");

          toggleBtn.addEventListener("click", async () => {
            toggleBtn.disabled = true;
            try {
              const method = wished ? "DELETE" : "POST";
              const mutRes = await fetch("/api/wishlist", {
                method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ query: char.name }),
              });
              const mutData = await mutRes.json();
              if (!mutRes.ok) {
                appendTextMessage("Kagera", mutData.error || "Could not update wishlist.", true);
                return;
              }
              wished = !wished;
              wish.textContent = "♥ " + mutData.wishlistCount;
              toggleBtn.className = wished ? "btn-small active-wish" : "btn-small";
              toggleBtn.textContent = wished ? "♥ Wishlisted" : "+ Wishlist";
              toggleBtn.setAttribute("aria-label", (wished ? "Remove " : "Add ") + char.name + " wishlist");
              appendTextMessage("Kagera", mutData.message, true);
            } finally {
              toggleBtn.disabled = false;
            }
          });

          li.append(meta, toggleBtn);
          list.append(li);
        });

        card.append(list);
        scrollFeedToBottom();
      }

      async function handleWishlistMutation(method, rawCmd, query) {
        appendTextMessage("You", rawCmd, false);
        const res = await fetch("/api/wishlist", {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query }),
        });
        const data = await res.json();
        if (!res.ok) {
          appendTextMessage("Kagera", data.error || "Could not update wishlist.", true);
          return;
        }
        appendTextMessage("Kagera", data.message, true);
      }

      async function runCommand(raw) {
        const trimmed = raw.trim();
        const cmd = trimmed.toLowerCase();
        errorEl.textContent = "";

        if (!cmd) {
          errorEl.textContent = "Enter a command: k!d, k!c, k!wl, k!wl add <name>, or k!ping.";
          return;
        }

        try {
          if (cmd === "k!ping") {
            await handlePing();
          } else if (cmd === "k!d") {
            await handleDrop();
          } else if (cmd === "k!c") {
            await handleCollection();
          } else if (cmd === "k!wl") {
            await handleWishlistView();
          } else if (cmd.startsWith("k!wl add ") || cmd.startsWith("k!wla ")) {
            const query = trimmed.replace(/^k!(?:wl add|wla)\\s+/i, "");
            await handleWishlistMutation("POST", trimmed, query);
          } else if (cmd.startsWith("k!wl remove ") || cmd.startsWith("k!wlr ")) {
            const query = trimmed.replace(/^k!(?:wl remove|wlr)\\s+/i, "");
            await handleWishlistMutation("DELETE", trimmed, query);
          } else {
            errorEl.textContent =
              "Unknown command. Supported: k!d, k!c, k!wl, k!wl add <name>, k!wl remove <name>, k!ping.";
          }
        } catch (err) {
          errorEl.textContent = err instanceof Error ? err.message : "Command failed.";
        }
      }

      document.getElementById("btn-drop").addEventListener("click", () => runCommand("k!d"));
      document.getElementById("btn-collection").addEventListener("click", () => runCommand("k!c"));
      document.getElementById("btn-wishlist").addEventListener("click", () => runCommand("k!wl"));
      document.getElementById("btn-ping").addEventListener("click", () => runCommand("k!ping"));

      formEl.addEventListener("submit", async (e) => {
        e.preventDefault();
        const value = inputEl.value;
        await runCommand(value);
        if (!errorEl.textContent) {
          inputEl.value = "";
        }
      });
    </script>
  </body>
</html>
`;

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on("data", (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > 16 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        resolve(typeof parsed === "object" && parsed !== null ? parsed : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });

    req.on("error", reject);
  });
}

export function createWebServer(
  database: DatabaseSync,
  sessions: DropSessionStore = new DropSessionStore(DROP_TTL_MS)
): http.Server {
  return http.createServer(async (req, res) => {
    try {
      const method = req.method ?? "GET";
      const parsedUrl = new URL(req.url ?? "/", "http://localhost");
      const pathname = parsedUrl.pathname;

      if ((method === "GET" || method === "HEAD") && (pathname === "/" || pathname === "/index.html")) {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Length": String(Buffer.byteLength(INDEX_HTML, "utf8")),
        });
        res.end(method === "HEAD" ? undefined : INDEX_HTML);
        return;
      }

      if ((method === "GET" || method === "HEAD") && pathname === "/favicon.ico") {
        res.writeHead(204);
        res.end();
        return;
      }

      if ((method === "GET" || method === "HEAD") && pathname === "/health") {
        if (method === "HEAD") {
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end();
          return;
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      if ((method === "GET" || method === "HEAD") && pathname === "/api/ping") {
        if (method === "HEAD") {
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
          res.end();
          return;
        }
        sendJson(res, 200, { reply: "Kagera is online and ready." });
        return;
      }

      if (method === "POST" && pathname === "/api/drop") {
        const dropCards = createDrop(database, DEFAULT_WEB_USER_ID);
        const imageBuffer = await renderDropImage(dropCards);
        const session = sessions.create(dropCards, imageBuffer);

        sendJson(res, 200, {
          dropId: session.id,
          cards: session.cards,
          expiresAt: session.expiresAt,
          imageUrl: `/api/drops/${encodeURIComponent(session.id)}/image`,
        });
        return;
      }

      const imageMatch = /^\/api\/drops\/([^/]+)\/image$/.exec(pathname);
      if (method === "GET" && imageMatch) {
        const dropId = decodeURIComponent(imageMatch[1]);
        const session = sessions.get(dropId);
        if (!session) {
          sendJson(res, 404, { error: "Drop image not found." });
          return;
        }
        res.writeHead(200, {
          "Content-Type": "image/png",
          "Cache-Control": "no-store",
          "Content-Length": String(session.imageBuffer.length),
        });
        res.end(session.imageBuffer);
        return;
      }

      const claimMatch = /^\/api\/drops\/([^/]+)\/claim$/.exec(pathname);
      if (method === "POST" && claimMatch) {
        const dropId = decodeURIComponent(claimMatch[1]);
        const body = await readJsonBody(req);
        const slot = typeof body.slot === "number" ? body.slot : Number(body.slot);

        const result = sessions.claim(database, dropId, slot, DEFAULT_WEB_USER_ID);
        if (!result.ok) {
          const statusByReason: Record<typeof result.reason, [number, string]> = {
            not_found: [404, "Drop not found."],
            expired: [410, "This drop has expired."],
            invalid_slot: [400, "Invalid card slot."],
            already_claimed: [409, "That card was already claimed."],
          };
          const [status, message] = statusByReason[result.reason];
          sendJson(res, status, { error: message });
          return;
        }

        sendJson(res, 200, {
          card: result.card,
          claimedSlots: result.claimedSlots,
          message: `You took ${result.card.name} (#${result.card.printNumber} · ♥ ${result.card.wishlistCount}) — ${result.card.code}`,
        });
        return;
      }

      if (method === "GET" && pathname === "/api/collection") {
        const cards = getUserCollection(database, DEFAULT_WEB_USER_ID, 10);
        sendJson(res, 200, { cards });
        return;
      }

      if (method === "GET" && pathname === "/api/wishlist") {
        const items = getUserWishlist(database, DEFAULT_WEB_USER_ID);
        const characters = listCharacters(database, DEFAULT_WEB_USER_ID);
        sendJson(res, 200, { items, characters });
        return;
      }

      if (method === "POST" && pathname === "/api/wishlist") {
        const body = await readJsonBody(req);
        const query = typeof body.query === "string" ? body.query : "";
        const result = addToWishlist(database, DEFAULT_WEB_USER_ID, query);
        if (!result.ok) {
          sendJson(res, result.reason === "empty_query" ? 400 : 404, {
            error:
              result.reason === "empty_query"
                ? "Specify a character name."
                : `No character matching "${query}" found.`,
          });
          return;
        }
        sendJson(res, 200, {
          character: result.character,
          wishlistCount: result.wishlistCount,
          message: result.alreadyPresent
            ? `${result.character.name} is already on your wishlist (♥ ${result.wishlistCount}).`
            : `Added ${result.character.name} to your wishlist (♥ ${result.wishlistCount} wishlists).`,
        });
        return;
      }

      if (method === "DELETE" && pathname === "/api/wishlist") {
        const body = await readJsonBody(req);
        const query = typeof body.query === "string" ? body.query : "";
        const result = removeFromWishlist(database, DEFAULT_WEB_USER_ID, query);
        if (!result.ok) {
          const status = result.reason === "empty_query" ? 400 : 404;
          sendJson(res, status, {
            error:
              result.reason === "not_in_wishlist"
                ? "That character is not on your wishlist."
                : `No character matching "${query}" found.`,
          });
          return;
        }
        sendJson(res, 200, {
          character: result.character,
          wishlistCount: result.wishlistCount,
          message: `Removed ${result.character.name} from your wishlist (♥ ${result.wishlistCount} wishlists).`,
        });
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Internal server error";
      sendJson(res, 500, { error: message });
    }
  });
}
