// FR-021 (specs/016 T104): the frontend process gets no database, storage, identity or model settings; it keeps the
// process basics and its own variables (API_BASE_URL, NODE_ENV, PORT, HOSTNAME).
import assert from "node:assert/strict";
import { test } from "node:test";
import { frontendEnv } from "../serve-web.mjs";

const SERVICE_ENV = {
  DATABASE_URL: "postgres://u:p@h/db",
  TEST_DATABASE_URL: "postgres://u:p@h/test",
  LOCAL_STORAGE_DIR: ".local/storage",
  LOCAL_STORAGE_SIGNING_KEY: "secret",
  PUBLIC_BASE_URL: "http://localhost:8080",
  VERTEX_PROJECT: "p",
  VERTEX_LOCATION: "europe-west4",
  GOOGLE_CLOUD_PROJECT: "p",
  GOOGLE_APPLICATION_CREDENTIALS: "/k.json",
  GEMINI_API_KEY: "k",
  GCS_WORKSPACE_BUCKET: "b",
  IDENTITY_PLATFORM_API_KEY: "k",
  AUTH_MODE: "local",
  CORS_ORIGIN: "http://localhost:3000",
  EVERLAST_DEV_TEST_EMBEDDER: "1",
  SOME_SERVICE_TOKEN: "t",
  SOME_PASSWORD: "pw",
};

test("FR-021: service, credential and model variables never reach the frontend", () => {
  const env = frontendEnv(
    { PATH: "/bin", HOME: "/home/u", ...SERVICE_ENV },
    { API_BASE_URL: "http://api" },
  );
  for (const name of Object.keys(SERVICE_ENV)) assert.equal(env[name], undefined, name);
});

test("FR-019: the frontend keeps the process basics and its own variables", () => {
  const env = frontendEnv(
    { PATH: "/bin", HOME: "/home/u", NODE_ENV: "development" },
    { API_BASE_URL: "http://api", PORT: "3000" },
  );
  assert.deepEqual(env, {
    PATH: "/bin",
    HOME: "/home/u",
    NODE_ENV: "development",
    API_BASE_URL: "http://api",
    PORT: "3000",
  });
});
