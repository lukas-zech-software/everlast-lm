import type { ReactNode } from "react";
import { AppGate } from "../../../components/app-gate.tsx";
import { WorkspacePage } from "../../../features/workspace/workspace-page.tsx";

/** `/notebook/<id>` — direct loads and refreshes show that notebook (FR-018, FR-037). */
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactNode> {
  const { id } = await params;
  return (
    <AppGate>
      <WorkspacePage key={id} notebookId={id} />
    </AppGate>
  );
}
