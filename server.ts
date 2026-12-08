import express from "express";
import path from "node:path";
import { createServer as createViteServer } from "vite";
import { handleSafebooruSearchRequest } from "./src/server/artSearchProxy";
import { getSharedKageraDatabase } from "./src/server/db";
import { createEconomyRouter } from "./src/server/economyRoutes";
import { handleImageProxyRequest } from "./src/server/imageProxy";

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";

async function startServer() {
  const app = express();
  const db = getSharedKageraDatabase();

  app.use(express.json({ limit: "6mb" }));
  app.use("/api", createEconomyRouter(db));
  app.get("/api/image-proxy", handleImageProxyRequest);
  app.get("/api/art-search/safebooru", handleSafebooruSearchRequest);

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`KAGERA server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start KAGERA server:", err);
  process.exit(1);
});
