/** Frontend liveness (FR-017): answers without calling the backend. */
export const dynamic = "force-dynamic";

export function GET(): Response {
  return Response.json({ status: "ok" });
}
