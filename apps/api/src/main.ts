import { createApp, startListening } from "./bootstrap.ts";
import { loadApiConfig } from "./config/api-config.ts";

/** Backend entry point (FR-PL-01): configuration → migrations → restart sweeps → listen → ready. */
const config = loadApiConfig(process.env);
const app = await createApp(config);
await startListening(app, config.port);
