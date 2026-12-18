/** TEST-ONLY: ports of the two-server Playwright run (frontend and backend on different origins, FR-PL-01/02). */
export const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 4317);
export const API_PORT = Number(process.env.E2E_API_PORT ?? 4318);
export const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;
export const API_URL = `http://127.0.0.1:${API_PORT}`;
/** Test-only control port of the backend: changes the fixture "internet" between steps. */
export const CONTROL_URL = `http://127.0.0.1:${API_PORT + 1}`;
