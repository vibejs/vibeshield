import { Module } from "@usevibejs/server";
import { ContactController } from "./contact.controller.ts";

@Module({ controllers: [ContactController] })
export class ContactModule {}
