import http from "node:http";
import express from "express";
import { config } from "./config.js";
import { waitForDatabase } from "./db/pool.js";
import { migrate } from "./db/migrate.js";
import { seedIfEmpty } from "./db/seed.js";
import { initRealtime } from "./realtime.js";
import { api, webhooks } from "./routes.js";
import { expireHolds } from "./services/seats.js";

await waitForDatabase();
await migrate();
await seedIfEmpty();

const app = express();
app.use("/api", webhooks);          // raw body, signature-checked
app.use(express.json());
app.use("/api", api);

const server = http.createServer(app);
initRealtime(server);

// Release expired holds every few seconds and tell everyone watching.
setInterval(() => {
  expireHolds().catch((err) => console.error("expireHolds failed:", err));
}, 3000);

server.listen(config.port, () => {
  console.log(`API on http://localhost:${config.port}  (payments: ${config.payment.provider})`);
});
