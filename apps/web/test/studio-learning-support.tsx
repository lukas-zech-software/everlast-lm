import { fireEvent, screen } from "@testing-library/react";
import { vi } from "vitest";
import { StudioPanel } from "../src/features/studio/studio-panel.tsx";
import type { ApiClient } from "../src/lib/api/client.ts";
import { renderSignedIn } from "./support.tsx";
import { NB, SRC_A } from "./studio-fixtures.ts";

/** TEST-ONLY: the Studio panel over one scripted API. */
export function renderStudio(api: ApiClient, activeSourceIds: readonly string[] = [SRC_A]) {
  const onSelectCitation = vi.fn();
  const onChatMessages = vi.fn();
  renderSignedIn(
    <StudioPanel
      notebookId={NB}
      activeSourceIds={activeSourceIds}
      sourceTitles={{ [SRC_A]: "A.pdf" }}
      onSelectCitation={onSelectCitation}
      onConverted={() => undefined}
      onChatMessages={onChatMessages}
      pollMs={10}
    />,
    api,
  );
  return { onSelectCitation, onChatMessages };
}

export async function openArtifact() {
  fireEvent.click(await screen.findByTestId("studio-artifact-open"));
  await screen.findByTestId("studio-viewer-close");
}

export const click = (testId: string) => fireEvent.click(screen.getByTestId(testId));
export const text = (testId: string) => screen.getByTestId(testId).textContent;
