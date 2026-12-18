import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { StudioArtifactSummaryDto } from "@everlast-lm/contracts";
import { StudioPanel } from "../src/features/studio/studio-panel.tsx";
import { fakeApi, renderSignedIn, type Handler } from "./support.tsx";
import { detail, NB, SRC_A, SRC_B, summary } from "./studio-fixtures.ts";

/**
 * [018-curation-text-studio] T072 — ported from v4.0-legacy apps/web/test/studio-reports-modal.test.ts (FR-ST-11,
 * C-02): the Create-report modal lists 3–4 suggestions for the current selection, a suggestion generates a `dynamic`
 * report from its prompt template, the pencil copies the template into the editable prompt, a custom prompt enables
 * Generate at one non-whitespace character, and standard formats plus the custom prompt stay usable while
 * suggestions load or are unavailable.
 */

const READY = {
  state: "SuggestionsReady",
  suggestions: [
    {
      title: "Treaty briefing",
      description: "Key treaties.",
      prompt_template: "Brief the treaties.",
    },
    { title: "Glossary", description: "Terms.", prompt_template: "Define the terms." },
    { title: "Debate prep", description: "Arguments.", prompt_template: "List the arguments." },
  ],
};

interface Body {
  subtype?: string;
  custom_prompt?: string;
  active_source_ids?: string[];
}

function created(call: { mock: { calls: unknown[][] } }): Body[] {
  return call.mock.calls
    .filter(([name]) => name === "createStudioArtifact")
    .map(([, options]) => (options as { body: Body }).body);
}

function openModal(suggestions: Handler) {
  const { api, call } = fakeApi({
    listStudioArtifacts: () => ({ artifacts: [] }),
    getReportSuggestions: suggestions,
    createStudioArtifact: (o) => ({
      artifact: detail(
        summary("Queued", {
          subtype: ((o.body as Body).subtype ?? "custom") as StudioArtifactSummaryDto["subtype"],
        }),
      ),
    }),
  });
  renderSignedIn(
    <StudioPanel
      notebookId={NB}
      activeSourceIds={[SRC_A, SRC_B]}
      sourceTitles={{}}
      onSelectCitation={() => undefined}
      onConverted={() => undefined}
      pollMs={10}
    />,
    api,
  );
  fireEvent.click(screen.getByTestId("create-report"));
  return { call, modal: screen.getByTestId("report-modal") };
}

describe("FR-ST-11: Create report modal", () => {
  it("lists 3–4 suggestions for the selection; a suggestion generates a dynamic report", async () => {
    const { call, modal } = openModal(() => READY);
    const cards = await within(modal).findAllByTestId("report-suggestion");
    expect(cards).toHaveLength(3);
    expect(call).toHaveBeenCalledWith("getReportSuggestions", {
      params: { notebookId: NB },
      body: { active_source_ids: [SRC_A, SRC_B] },
    });
    fireEvent.click(within(cards[0]!).getByRole("button", { name: /^Treaty briefing/ }));
    await waitFor(() => {
      expect(screen.queryByTestId("report-modal")).toBeNull();
    });
    expect(created(call)).toEqual([
      expect.objectContaining({
        subtype: "dynamic",
        custom_prompt: "Brief the treaties.",
        active_source_ids: [SRC_A, SRC_B],
      }) as Body,
    ]);
  });

  it("the pencil copies the template into the prompt; the edited prompt generates a dynamic report", async () => {
    const { call, modal } = openModal(() => READY);
    const cards = await within(modal).findAllByTestId("report-suggestion");
    fireEvent.click(within(cards[1]!).getByTestId("suggestion-edit"));
    const prompt = within(modal).getByTestId("custom-report-prompt");
    expect(prompt).toHaveProperty("value", "Define the terms.");
    fireEvent.change(prompt, { target: { value: "Define the terms with examples." } });
    fireEvent.click(within(modal).getByTestId("generate-report"));
    await waitFor(() => {
      expect(created(call)).toHaveLength(1);
    });
    expect(created(call)[0]).toMatchObject({
      subtype: "dynamic",
      custom_prompt: "Define the terms with examples.",
    });
  });

  it("a custom prompt enables Generate at one non-whitespace character and sends subtype custom", async () => {
    const { call, modal } = openModal(() => READY);
    const prompt = within(modal).getByTestId("custom-report-prompt");
    const generate = within(modal).getByTestId("generate-report");
    expect(generate).toHaveProperty("disabled", true);
    fireEvent.change(prompt, { target: { value: "   " } });
    expect(generate).toHaveProperty("disabled", true);
    fireEvent.change(prompt, { target: { value: "a" } });
    expect(generate).toHaveProperty("disabled", false);
    fireEvent.change(prompt, { target: { value: "x".repeat(5001) } });
    expect(generate).toHaveProperty("disabled", true);
    fireEvent.change(prompt, { target: { value: "Compare the two treaties." } });
    fireEvent.click(generate);
    await waitFor(() => {
      expect(created(call)).toHaveLength(1);
    });
    expect(created(call)[0]).toMatchObject({
      subtype: "custom",
      custom_prompt: "Compare the two treaties.",
    });
  });

  it("while suggestions load, standard formats and the custom prompt stay usable", async () => {
    const { call, modal } = openModal(() => ({ state: "SuggestionsLoading" }));
    expect(await within(modal).findByTestId("suggestions-loading")).toBeTruthy();
    expect(within(modal).queryAllByTestId("report-suggestion")).toHaveLength(0);
    fireEvent.change(within(modal).getByTestId("custom-report-prompt"), {
      target: { value: "Summarize." },
    });
    fireEvent.click(within(modal).getByTestId("generate-report"));
    await waitFor(() => {
      expect(created(call)).toHaveLength(1);
    });
    expect(created(call)[0]).toMatchObject({ subtype: "custom" });
  });

  it("when suggestions are unavailable the reason shows and a standard format still generates", async () => {
    const { call, modal } = openModal(() => ({
      state: "SuggestionsUnavailable",
      reason: "Suggested formats are unavailable right now.",
    }));
    expect((await within(modal).findByTestId("suggestions-unavailable")).textContent).toContain(
      "unavailable right now",
    );
    fireEvent.click(within(modal).getByTestId("modal-report-faq"));
    await waitFor(() => {
      expect(created(call)).toHaveLength(1);
    });
    expect(created(call)[0]).toMatchObject({ subtype: "faq" });
    expect(created(call)[0]).not.toHaveProperty("custom_prompt");
  });
});
