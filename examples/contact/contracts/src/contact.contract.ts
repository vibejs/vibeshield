import { defineContract, get, post } from "@usevibejs/contract";
import * as v from "valibot";

const text = v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(2000));

export const contactContract = defineContract("/contact", {
  topics: get("/topics", { access: "public", response: v.array(v.string()) }),
  send: post("/", {
    access: "public",
    invalidates: [],
    body: v.object({ topic: text, text }),
    response: v.object({ sent: v.literal(true) }),
  }),
});
