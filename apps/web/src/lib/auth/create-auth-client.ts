import { assertNever, type SignInMethod } from "@everlast-lm/contracts";
import type { ApiClient } from "../api/client.ts";
import type { AuthClient } from "./auth-client.ts";
import { createFirebaseAuthClient } from "./firebase-auth-client.ts";
import { createLocalAuthClient } from "./local-auth-client.ts";

/** Chooses the adapter for the configured sign-in method (FR-WM-04, D6). */
export function createAuthClient(method: SignInMethod, publicApi: ApiClient): AuthClient {
  switch (method.kind) {
    case "local":
      return createLocalAuthClient(publicApi);
    case "password":
    case "oidc":
    case "saml":
      return createFirebaseAuthClient(method);
    default:
      return assertNever(method, "Unknown sign-in method");
  }
}
