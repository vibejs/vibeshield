import { flushPromises, mount } from "@usevibejs/ui/testing";
import { expect, it } from "vitest";
import { API, createApi } from "./api.ts";
import App from "./App.vibe";

async function send(answer: Response): Promise<string> {
  const api = createApi(async ({ method }) =>
    method === "GET" ? Response.json(["Order"]) : answer,
  );
  const page = mount(App, { provide: { [API]: api } });
  await flushPromises();
  await page.get("select").setValue("Order");
  await page.get("textarea").setValue("Where is it?");
  await page.get("form").trigger("submit");
  await flushPromises();
  return page.get("[role=status]").text();
}

it("thanks for a message", async () => {
  expect(await send(Response.json({ sent: true }))).toBe("Thank you for your message.");
});

it("says when to try again after too many messages", async () => {
  const problem = { status: 429, code: "SHIELD_RATE_LIMITED" };
  const headers = { "content-type": "application/problem+json", "retry-after": "42" };
  const refused = new Response(JSON.stringify(problem), { status: 429, headers });
  expect(await send(refused)).toBe("Too many messages. Try again in 42 seconds.");
});
