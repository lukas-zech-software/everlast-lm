import { useSession, type Session } from "./session.tsx";

/** The signed-in session; views below `AppGate` only render when signed in. */
export function useSignedInSession(): Extract<Session, { status: "signed-in" }> {
  const session = useSession();
  if (session.status !== "signed-in")
    throw new Error("useSignedInSession outside a signed-in view");
  return session;
}
