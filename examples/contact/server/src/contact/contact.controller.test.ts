import { createClient } from "@usevibejs/contract";
import { JsonLogger, VibeFactory } from "@usevibejs/server";
import { expect, it } from "vitest";
import { contactContract } from "../../../contracts/src/contact.contract.ts";
import { AppModule, appOptions } from "../app.module.ts";

it("takes three messages a minute from one address", async () => {
  const app = await VibeFactory.create(AppModule, {
    ...appOptions,
    logger: new JsonLogger({ level: "silent" }),
  });
  // The limit counts the address of a connection, so the test needs one.
  const { url } = await app.listen(0, "127.0.0.1");
  const { contact } = createClient({ contact: contactContract }, { baseUrl: `${url}api` });
  const topics = await contact.topics();
  expect(topics).toMatchObject({ ok: true, data: ["Order", "Return", "Something else"] });
  const body = { topic: "Order", text: "Where is it?" };
  for (let i = 0; i < 3; i++) expect(await contact.send({ body })).toMatchObject({ ok: true });
  const refused = await contact.send({ body });
  expect(refused).toMatchObject({ ok: false, error: { status: 429, code: "SHIELD_RATE_LIMITED" } });
  expect(Number(refused.response?.headers.get("retry-after"))).toBeGreaterThan(50);
  await app.close();
});
