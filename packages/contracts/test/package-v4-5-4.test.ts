import { describe, expect, it } from "vitest";
import {
  AppErrorCodeSchema,
  AuthorizeDriveBodySchema,
  CreateStudioArtifactBodySchema,
  DelegatedConnectionListResponseSchema,
  ENDPOINTS,
  MindmapDrilldownRequestSchema,
  MindmapExportRequestSchema,
} from "../src/index.ts";

/**
 * [019-multimodal-analytics] T003 — Package 4.5.4 contracts (FR-PL-01/03, FR-SI-01/05, FR-ST-08/09/18).
 */

const NB_ID = "0194b1a0-0000-7000-8000-000000000001";
const SRC_ID = "0194b1a0-0000-7000-8000-000000000002";
const REQ_ID = "0194b1a0-0000-7000-8000-000000000003";

describe("Package 4.5.4 shared contracts", () => {
  it("keeps distinct domain error codes in AppErrorCodeSchema", () => {
    for (const code of [
      "OperationNotFound",
      "ConnectionNotFound",
      "DestinationBlocked",
      "InvalidOAuthTicket",
      "ChartArtifactGone",
      "ChartArtifactNotFound",
      "StudioDrilldownUnsupported",
    ]) {
      expect(AppErrorCodeSchema.safeParse(code).success).toBe(true);
    }
  });

  it("validates AuthorizeDriveBodySchema with optional safe return_to", () => {
    expect(AuthorizeDriveBodySchema.parse({})).toEqual({});
    expect(AuthorizeDriveBodySchema.parse({ return_to: `/notebook/${NB_ID}?tab=drive` })).toEqual({
      return_to: `/notebook/${NB_ID}?tab=drive`,
    });
    expect(
      AuthorizeDriveBodySchema.safeParse({ return_to: "https://evil.example/steal" }).success,
    ).toBe(false);
  });

  it("rejects return_to values that leave the origin once the URL parser drops control characters (FR-SI-01, NFR-SEC-02)", () => {
    for (const return_to of ["/\t/evil.example", "/\n/evil.example", "/\r/evil.example"]) {
      expect(AuthorizeDriveBodySchema.safeParse({ return_to }).success).toBe(false);
    }
  });

  it("exposes 4.5.4 manifest routes in ENDPOINTS", () => {
    for (const key of [
      "importSource",
      "renameSource",
      "deleteSource",
      "syncSource",
      "getSourceOperation",
      "listDriveConnections",
      "authorizeGoogleDrive",
      "revokeGoogleDrive",
      "mindmapDrilldown",
      "exportMindmap",
    ] as const) {
      expect(ENDPOINTS[key]).toBeDefined();
    }
  });

  it("offers only public Picker identifiers with the connections (FR-SI-01, D11)", () => {
    const picker = {
      developer_key: "public-browser-key",
      app_id: "123456789",
      client_id: "client.apps.example.test",
      scope: "https://www.googleapis.com/auth/drive.file",
    };
    const parse = (value: unknown) =>
      DelegatedConnectionListResponseSchema.safeParse({ connections: [], picker: value }).success;
    expect(parse(picker)).toBe(true);
    expect(parse(null)).toBe(true);
    expect(parse({ ...picker, access_token: "x" })).toBe(false);
    expect(ENDPOINTS).not.toHaveProperty("getDrivePickerToken");
  });

  it("accepts report, mindmap, and data_table in CreateStudioArtifactBodySchema", () => {
    expect(
      CreateStudioArtifactBodySchema.safeParse({
        plugin_type: "mindmap",
        subtype: "default",
        active_source_ids: [SRC_ID],
        request_id: REQ_ID,
      }).success,
    ).toBe(true);
    expect(
      CreateStudioArtifactBodySchema.safeParse({
        plugin_type: "data_table",
        subtype: "default",
        active_source_ids: [SRC_ID],
        focus_prompt: "Compare pricing",
        schema_id: "vendor_comparison",
        request_id: REQ_ID,
      }).success,
    ).toBe(true);
    expect(
      CreateStudioArtifactBodySchema.safeParse({
        plugin_type: "data_table",
        subtype: "default",
        active_source_ids: [SRC_ID],
        focus_prompt: "a".repeat(2001),
        request_id: REQ_ID,
      }).success,
    ).toBe(false);
    // The other kinds are accepted since 4.5.5 (package-v4-5-5.test.ts); unknown kinds stay rejected.
    expect(
      CreateStudioArtifactBodySchema.safeParse({
        plugin_type: "podcast",
        subtype: "default",
        active_source_ids: [SRC_ID],
        request_id: REQ_ID,
      }).success,
    ).toBe(false);
  });

  it("validates MindmapDrilldownRequestSchema and MindmapExportRequestSchema", () => {
    expect(
      MindmapDrilldownRequestSchema.safeParse({
        node_id: "n_1",
        active_source_ids: [SRC_ID],
      }).success,
    ).toBe(true);
    expect(
      MindmapExportRequestSchema.safeParse({
        format: "png",
        expanded_node_ids: ["root"],
      }).success,
    ).toBe(true);
  });
});
