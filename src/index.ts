import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { enqueue, onJob, depth, type Job } from "./queue.js";
import { simulate } from "./simulator.js";
import { deadLetterCount } from "./callback.js";

const app = new Hono();

// Wire the queue worker to the lifecycle simulator.
onJob(simulate);

app.get("/health", (c) =>
  c.json({
    ok: true,
    service: "channel-service",
    queueDepth: depth(),
    deadLetters: deadLetterCount(),
  }),
);

// CRM calls this when a campaign launches. Accept a batch, enqueue, and
// return 202 immediately — delivery is async and rate-limited.
app.post("/send", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const messages = body.messages as Job[] | undefined;
  if (!Array.isArray(messages) || messages.length === 0) {
    return c.json({ error: "messages[] required" }, 400);
  }
  enqueue(messages);
  return c.json({ accepted: messages.length, queueDepth: depth() }, 202);
});

const port = Number(process.env.CHANNEL_PORT ?? 4000);
serve({ fetch: app.fetch, port }, () =>
  console.log(`channel-service listening on :${port}`),
);

export { app };
