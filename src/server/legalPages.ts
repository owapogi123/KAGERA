import { DEFAULT_DISCORD_SERVER_INVITE } from "../web/landing/data/links";

export const LEGAL_EFFECTIVE_DATE = "December 16, 2026";
export const LEGAL_APP_NAME = "KAGERA";

function renderLegalShell(options: {
  title: string;
  kicker: string;
  subtitle: string;
  activePath: "/terms" | "/privacy";
  sectionsHtml: string;
}): string {
  const termsClass =
    options.activePath === "/terms" ? "nav-link active" : "nav-link";
  const privacyClass =
    options.activePath === "/privacy" ? "nav-link active" : "nav-link";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${options.title} · ${LEGAL_APP_NAME}</title>
  <meta name="description" content="${options.subtitle}" />
  <style>
    :root {
      color-scheme: dark;
      --bg: #0b0b0d;
      --panel: #121216;
      --border: rgba(239, 236, 228, 0.14);
      --text: #efece4;
      --muted: #b8b4a9;
      --accent: #d91b24;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      line-height: 1.65;
    }
    header {
      border-bottom: 1px solid var(--border);
      background: rgba(11, 11, 13, 0.94);
      position: sticky;
      top: 0;
      backdrop-filter: blur(8px);
    }
    .nav-wrap {
      max-width: 860px;
      margin: 0 auto;
      padding: 16px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .brand {
      font-weight: 900;
      letter-spacing: 0.22em;
      font-size: 13px;
      text-transform: uppercase;
      color: var(--text);
      text-decoration: none;
    }
    .brand span { color: var(--accent); }
    nav { display: flex; gap: 18px; align-items: center; }
    .nav-link {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--muted);
      text-decoration: none;
    }
    .nav-link:hover, .nav-link.active { color: var(--text); }
    .nav-link.active { border-bottom: 2px solid var(--accent); padding-bottom: 2px; }
    main {
      max-width: 860px;
      margin: 0 auto;
      padding: 48px 24px 80px;
    }
    .kicker {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.24em;
      text-transform: uppercase;
      color: var(--accent);
      margin-bottom: 12px;
    }
    h1 {
      margin: 0 0 12px;
      font-size: clamp(28px, 5vw, 42px);
      line-height: 1.1;
      letter-spacing: -0.02em;
    }
    .meta {
      color: var(--muted);
      font-size: 14px;
      margin-bottom: 36px;
      padding-bottom: 24px;
      border-bottom: 1px solid var(--border);
    }
    section {
      background: var(--panel);
      border: 1px solid var(--border);
      padding: 24px;
      margin-bottom: 18px;
    }
    h2 {
      margin: 0 0 10px;
      font-size: 18px;
      letter-spacing: 0.01em;
      color: var(--text);
    }
    p { margin: 0 0 12px; color: var(--muted); font-size: 15px; }
    p:last-child { margin-bottom: 0; }
    ul { margin: 8px 0 0; padding-left: 20px; color: var(--muted); font-size: 15px; }
    li { margin-bottom: 6px; }
    a { color: #ff575f; }
    footer {
      max-width: 860px;
      margin: 0 auto;
      padding: 0 24px 48px;
      font-size: 13px;
      color: var(--muted);
    }
  </style>
</head>
<body>
  <header>
    <div class="nav-wrap">
      <a class="brand" href="/">KAGERA <span>//</span> LEGAL</a>
      <nav>
        <a class="${termsClass}" href="/terms">Terms of Service</a>
        <a class="${privacyClass}" href="/privacy">Privacy Policy</a>
        <a class="nav-link" href="${DEFAULT_DISCORD_SERVER_INVITE}" target="_blank" rel="noopener noreferrer">Support Discord</a>
      </nav>
    </div>
  </header>
  <main>
    <div class="kicker">${options.kicker}</div>
    <h1>${options.title}</h1>
    <div class="meta">Effective Date: ${LEGAL_EFFECTIVE_DATE} · Applies to the ${LEGAL_APP_NAME} Discord Bot and Web Companion.</div>
    ${options.sectionsHtml}
  </main>
  <footer>
    &copy; 2026 ${LEGAL_APP_NAME}. Need help or a data removal request? Join the official support server at
    <a href="${DEFAULT_DISCORD_SERVER_INVITE}" target="_blank" rel="noopener noreferrer">${DEFAULT_DISCORD_SERVER_INVITE}</a>.
  </footer>
</body>
</html>`;
}

export function renderTermsOfServiceHtml(): string {
  return renderLegalShell({
    title: "Terms of Service",
    kicker: "✦ KAGERA // TERMS OF SERVICE",
    subtitle: "Terms of Service governing use of the KAGERA Discord Bot and companion website.",
    activePath: "/terms",
    sectionsHtml: `
    <section>
      <h2>1. Acceptance of Terms</h2>
      <p>By inviting, accessing, or interacting with the <strong>KAGERA</strong> Discord bot or its companion website (collectively, the "Service"), you agree to be bound by these Terms of Service and by <a href="https://discord.com/terms" target="_blank" rel="noopener noreferrer">Discord's Terms of Service</a> and <a href="https://discord.com/guidelines" target="_blank" rel="noopener noreferrer">Community Guidelines</a>.</p>
      <p>You must be at least 13 years old (or the minimum legal age required to use Discord in your jurisdiction) to use the Service.</p>
    </section>
    <section>
      <h2>2. Description of the Service</h2>
      <p>KAGERA is a free-to-play anime card collecting, framing, trading, leveling, and community utility bot for Discord. All cards, currencies (Gold, Dust, Ink, Gems, Drop Tickets), frames, albums, quests, and XP levels are virtual game items with no real-world monetary value.</p>
    </section>
    <section>
      <h2>3. Fair Play &amp; Prohibited Conduct</h2>
      <p>To keep the game fair for all collectors, you agree not to:</p>
      <ul>
        <li>Use macros, self-bots, auto-clickers, scripts, or automation to farm drops, claims, daily rewards, minigames, or XP.</li>
        <li>Operate alternate accounts ("alt-farming") to funnel cards, Gold, Tickets, or event rewards to a main account.</li>
        <li>Buy, sell, or trade KAGERA cards, currencies, or accounts for real-world money, Discord Nitro, gift cards, or external goods.</li>
        <li>Exploit bugs, race conditions, or rate limits, or attempt to disrupt or overload the Service.</li>
        <li>Scam, impersonate staff, harass other users, or violate Discord's platform rules.</li>
      </ul>
    </section>
    <section>
      <h2>4. Virtual Items &amp; Account Enforcement</h2>
      <p>We reserve the right to rebalance drop rates, economy values, card metadata, or features at any time. Violations of these Terms may result in trade reversals, inventory resets, or permanent suspension from KAGERA without prior notice.</p>
    </section>
    <section>
      <h2>5. Server Administration Features</h2>
      <p>Server administrators who configure KAGERA's welcome banners, auto-roles, announcements, or server organization tools are responsible for ensuring the bot's permissions and channel settings comply with their server's rules.</p>
    </section>
    <section>
      <h2>6. Availability &amp; Disclaimer</h2>
      <p>The Service is provided on an "AS IS" and "AS AVAILABLE" basis without warranties of any kind. We do not guarantee uninterrupted uptime or permanent preservation of virtual items, and we are not liable for any indirect or incidental damages arising from use of the Service.</p>
    </section>
    <section>
      <h2>7. Changes &amp; Contact</h2>
      <p>We may update these Terms from time to time; continued use of KAGERA after updates constitutes acceptance of the revised Terms. For questions or appeals, contact the KAGERA team in our official Discord server: <a href="${DEFAULT_DISCORD_SERVER_INVITE}" target="_blank" rel="noopener noreferrer">${DEFAULT_DISCORD_SERVER_INVITE}</a>.</p>
    </section>`,
  });
}

export function renderPrivacyPolicyHtml(): string {
  return renderLegalShell({
    title: "Privacy Policy",
    kicker: "✦ KAGERA // PRIVACY POLICY",
    subtitle: "Privacy Policy explaining what data the KAGERA Discord Bot collects, how it is used, and how to delete it.",
    activePath: "/privacy",
    sectionsHtml: `
    <section>
      <h2>1. Information We Collect</h2>
      <p>KAGERA only stores the minimum Discord and gameplay data required to operate its commands and community features:</p>
      <ul>
        <li><strong>Discord Identifiers:</strong> Your Discord User ID, Server (Guild) ID, and Channel/Role IDs configured by server admins (for welcome banners, announcements, join logs, reminders, and milestone roles).</li>
        <li><strong>Gameplay &amp; Progression Data:</strong> Your collected cards, print numbers, frames, dyes/cosmetics, virtual currency balances, quests, albums, wishlists, trade/market listings, cooldown timers, custom prefix preference, and per-server chat/voice XP levels.</li>
        <li><strong>Optional Web Login (OAuth2):</strong> If you sign into the KAGERA web companion with Discord, we receive your basic Discord profile (User ID, username, avatar) via Discord OAuth2 to maintain a signed session cookie.</li>
      </ul>
    </section>
    <section>
      <h2>2. Message Content &amp; Ephemeral Processing</h2>
      <p>KAGERA reads incoming guild messages solely in real time to recognize prefix commands (such as <code>k!d</code> / <code>kd</code>), live trade inputs, suggestion thread creation, anti-spam chat XP cooldowns, and server join welcome routing. <strong>We do not permanently log, sell, or archive your private conversations or general chat message contents.</strong></p>
    </section>
    <section>
      <h2>3. How We Use Data</h2>
      <p>Collected data is used strictly to:</p>
      <ul>
        <li>Deliver card drops, inventory management, trading, marketplace, leveling, and reminder commands.</li>
        <li>Post automatic welcome notifications and assign configured starter or milestone roles in servers where KAGERA is installed.</li>
        <li>Prevent abuse, rate-limit spam, and maintain service stability.</li>
      </ul>
    </section>
    <section>
      <h2>4. Data Sharing &amp; Storage</h2>
      <p>We <strong>never</strong> sell, rent, or trade user data to third parties. Data is stored in an isolated application database hosted for KAGERA and is only transmitted to Discord's official API as needed to render embeds, images, and interactions.</p>
    </section>
    <section>
      <h2>5. Data Retention &amp; Deletion Requests</h2>
      <p>Gameplay and server configuration data is retained while your account or server uses KAGERA. You may request complete deletion of your personal user data (or server configuration data if you are a server administrator) at any time by contacting our staff in the official KAGERA Discord server: <a href="${DEFAULT_DISCORD_SERVER_INVITE}" target="_blank" rel="noopener noreferrer">${DEFAULT_DISCORD_SERVER_INVITE}</a>. Verified deletion requests are processed within 14 days.</p>
    </section>
    <section>
      <h2>6. Children's Privacy</h2>
      <p>KAGERA is not intended for children under 13 (or the applicable digital consent age in their country). If we learn we have collected data from an underage user in violation of Discord's Terms, we will promptly delete it.</p>
    </section>
    <section>
      <h2>7. Policy Updates</h2>
      <p>We may revise this Privacy Policy as KAGERA evolves. Material changes will be reflected by updating the Effective Date at the top of this page.</p>
    </section>`,
  });
}
