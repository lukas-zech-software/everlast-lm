import "reflect-metadata";
import { NestApplicationContextOptions } from "@nestjs/common/interfaces/nest-application-context-options.interface.js";
import { NestFactory } from "@nestjs/core";
import { executeCommand, parseCommand, writeHelp } from "./cli.ts";
import { GuestAdminModule } from "./guest-admin.module.ts";
import { GuestAdminService } from "./guest-admin.service.ts";

try {
  const command = parseCommand(process.argv.slice(2));
  if (command.kind === "help") {
    writeHelp();
  } else {
    const options = new NestApplicationContextOptions();
    options.logger = false;
    options.abortOnError = false;
    const app = await NestFactory.createApplicationContext(GuestAdminModule.register(), options);
    try {
      await app.get(GuestAdminModule).assertSchemaCurrent();
      await executeCommand(command, app.get(GuestAdminService));
    } finally {
      await app.close();
    }
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
