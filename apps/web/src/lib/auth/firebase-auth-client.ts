import { FirebaseError, initializeApp } from "firebase/app";
import {
  getAuth,
  getRedirectResult,
  OAuthProvider,
  onAuthStateChanged,
  SAMLAuthProvider,
  signInWithEmailAndPassword,
  signInWithRedirect,
  signOut,
  type User,
} from "firebase/auth";
import type { SignInMethod } from "@everlast-lm/contracts";
import { createListeners, type AuthClient, type SessionUser } from "./auth-client.ts";

/**
 * Identity Platform adapter (FR-WM-04, D6, D22, NFR-SEC-02): email/password or the v4.0 redirect flow for
 * OIDC/SAML; ID tokens refresh through `getIdToken()` (FR-024).
 */

type IdentityPlatformMethod = Exclude<SignInMethod, { kind: "local" }>;

const toUser = (user: User | null): SessionUser | null =>
  user === null ? null : { email: user.email, displayName: user.displayName };

export function createFirebaseAuthClient(method: IdentityPlatformMethod): AuthClient {
  const app = initializeApp(
    { apiKey: method.firebase.api_key, authDomain: method.firebase.auth_domain },
    `everlast-${method.kind}`,
  );
  const auth = getAuth(app);
  if (method.firebase.tenant_id !== undefined) auth.tenantId = method.firebase.tenant_id;
  const listeners = createListeners();
  let ready: Promise<SessionUser | null> | undefined;

  return {
    init() {
      ready ??= getRedirectResult(auth)
        .catch(() => null)
        .then(
          () =>
            new Promise<SessionUser | null>((resolve) => {
              const stop = onAuthStateChanged(auth, (user) => {
                stop();
                resolve(toUser(user));
              });
            }),
        );
      return ready;
    },
    async signIn({ email, password = "" }) {
      const credential = await signInWithEmailAndPassword(auth, email, password);
      listeners.emit(toUser(credential.user));
    },
    async signInWithProvider() {
      if (method.kind === "password") throw new Error("Password sign-in has no identity provider");
      const provider =
        method.kind === "saml"
          ? new SAMLAuthProvider(method.provider_id)
          : new OAuthProvider(method.provider_id);
      await signInWithRedirect(auth, provider);
    },
    async signOut() {
      await signOut(auth);
      listeners.emit(null);
    },
    async getToken() {
      const user = auth.currentUser;
      if (user === null) return null;
      try {
        return await user.getIdToken();
      } catch (err) {
        const code = err instanceof FirebaseError ? err.code : undefined;
        if (
          code !== "auth/user-token-expired" &&
          code !== "auth/user-disabled" &&
          code !== "auth/invalid-user-token" &&
          code !== "auth/user-not-found"
        )
          throw err;
        if (auth.currentUser?.uid !== user.uid) return null;
        await signOut(auth).catch(() => undefined);
        listeners.emit(null);
        return null;
      }
    },
    subscribe: listeners.add,
  };
}
