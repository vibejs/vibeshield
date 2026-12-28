import { Controller, Handle, inject, Logger, type Ctx } from "@usevibejs/server";
import { contactContract } from "../../../contracts/src/contact.contract.ts";

@Controller(contactContract)
export class ContactController {
  private readonly logger = inject(Logger);

  @Handle(contactContract.topics)
  topics(): string[] {
    return ["Order", "Return", "Something else"];
  }

  @Handle(contactContract.send)
  send(ctx: Ctx<typeof contactContract.send>): { sent: true } {
    this.logger.info("message received", { topic: ctx.body.topic });
    return { sent: true };
  }
}
