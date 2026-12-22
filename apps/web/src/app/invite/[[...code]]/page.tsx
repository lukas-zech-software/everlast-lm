import type { ReactNode } from "react";
import { InvitePageClient } from "../../../features/guest/invite-page-client.tsx";

/**
 * Guest invitation entry route (`/invite/<code>` and `/invite`) (FR-GA-01, FR-GA-04).
 */
export default async function InvitePage({
  params,
}: {
  params: Promise<{ code?: string[] }>;
}): Promise<ReactNode> {
  const resolved = await params;
  const code =
    resolved.code && resolved.code.length > 0 ? decodeURIComponent(resolved.code[0] ?? "") : null;
  return <InvitePageClient code={code} />;
}
