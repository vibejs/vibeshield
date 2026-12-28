import { cors, Module, type AppOptions } from "@usevibejs/server";
import { createShield } from "@usevibejs/shield";
import { ContactModule } from "./contact/contact.module.ts";

@Module({ imports: [ContactModule] })
export class AppModule {}

export const appOptions: AppOptions = {
  basePath: "/api",
  middleware: [
    cors({ origin: ["https://shop.example"], exposeHeaders: ["retry-after"] }),
    createShield({
      limit: 100,
      windowMs: 60_000,
      paths: {
        "/api/contact": { limit: 3, windowMs: 60_000 },
        "/api/contact/topics": false,
      },
    }),
  ],
};
