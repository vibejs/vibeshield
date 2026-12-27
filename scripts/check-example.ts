import { deepEqual, equal, ok } from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { createInterface } from "node:readline";

// Starts the built example and sends more messages than it allows.
const server = spawn(process.execPath, ["server/dist/main.js"], {
  cwd: join(import.meta.dirname, "../examples/contact"),
  env: { ...process.env, PORT: "0" },
  stdio: ["ignore", "pipe", "inherit"],
});
const exited = once(server, "exit");

async function listening(): Promise<string> {
  for await (const line of createInterface({ input: server.stdout })) {
    const { msg, url } = JSON.parse(line) as { msg: string; url: string };
    if (msg === "listening") return url;
  }
  throw new Error("The example stopped before it listened.");
}

try {
  const url = await listening();
  const origin = "https://shop.example";
  const send = () =>
    fetch(new URL("/api/contact", url), {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify({ topic: "Order", text: "Where is it?" }),
    });
  const answers = [await send(), await send(), await send(), await send()];
  deepEqual(
    answers.map(({ status }) => status),
    [200, 200, 200, 429],
  );
  const { headers } = answers[3];
  ok(Number(headers.get("retry-after")) > 0);
  equal(headers.get("access-control-allow-origin"), origin);
  const topics = await fetch(new URL("/api/contact/topics", url));
  equal(topics.status, 200);
  equal(topics.headers.get("ratelimit-limit"), null);
  const page = await fetch(url);
  ok((await page.text()).includes('<div id="app">'));
  ok(page.headers.get("content-security-policy")?.includes("default-src 'self'"));
} finally {
  server.kill();
  await exited;
}
