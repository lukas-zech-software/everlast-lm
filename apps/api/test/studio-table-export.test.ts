import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { FORMULA_PREFIX_ADVERSARIES } from "@everlast-lm/testkit/studio-structure-fixtures";
import {
  OTHER,
  OWNER,
  startStructureApi,
  studio,
  type StructureApi,
} from "./studio-structure-support.ts";

/**
 * [019-multimodal-analytics] T050 — ported from v4.0-legacy apps/api/test/studio-table-export.test.ts: RFC 4180
 * UTF-8-BOM CSV, text-only XLSX, formula neutralization, full-permutation sort and source invalidation (FR-ST-18,
 * NFR-SEC-02, NFR-EVAL-04). DEV-08: the route is `POST …/export-table`.
 */

let n: StructureApi;

beforeAll(async () => {
  n = await startStructureApi();
});

afterAll(async () => {
  await n.close();
});

interface TableExportArtifact {
  id: string;
  status: string;
  payload_json: {
    rows: Array<{ item_id: string; item_label: string }>;
  };
}

interface TableExportArtifactResponse {
  artifact: TableExportArtifact;
}

/** Strict RFC 4180 parser to independently verify equal field count per record, CRLF line endings, and quote unescaping. */
function parseRfc4180Csv(rawWithBom: string): { hasBom: boolean; records: string[][] } {
  const hasBom = rawWithBom.startsWith("\uFEFF");
  const text = hasBom ? rawWithBom.slice(1) : rawWithBom;
  const records: string[][] = [];
  let currentRecord: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRecord.push(currentField);
      currentField = "";
    } else if (ch === "\r" && text[i + 1] === "\n") {
      currentRecord.push(currentField);
      records.push(currentRecord);
      currentRecord = [];
      currentField = "";
      i++;
    } else {
      currentField += ch;
    }
  }
  if (currentField.length > 0 || currentRecord.length > 0) {
    currentRecord.push(currentField);
    records.push(currentRecord);
  }
  return { hasBom, records };
}

describe("[011-studio-mindmaps-data-tables] T040: Data Table CSV/XLSX export, formula neutralization, full-permutation sort & source invalidation", () => {
  it("exports RFC 4180 UTF-8 BOM CSV and text-only OOXML XLSX with neutralized formulas, full-permutation sorting, and source invalidation", async () => {
    const nb = await n.notebook(OWNER);
    const s1 = await n.seed(nb, "Vendors.txt", [
      `Vendor Alpha Enterprise Plan costs $10/month per seat and guarantees a 99.9% Uptime SLA. FormulaNote: ${FORMULA_PREFIX_ADVERSARIES.equalsFormula}.`,
      `Vendor Beta Cloud Suite costs $15/month per seat and guarantees a 99.95% Uptime SLA. FormulaNote: ${FORMULA_PREFIX_ADVERSARIES.plusFormula}.`,
      `Vendor Gamma Starter Edition costs $20/month per seat. SpecialText: ${FORMULA_PREFIX_ADVERSARIES.csvSpecialChars}.`,
      `2026 Pricing Addendum: Vendor Alpha Enterprise Plan costs $12/month per seat effective immediately.`,
    ]);

    const created = await n.call<TableExportArtifactResponse>(
      OWNER,
      "POST",
      `${studio(nb)}/artifacts`,
      {
        plugin_type: "data_table",
        request_id: crypto.randomUUID(),
        subtype: "default",
        active_source_ids: [s1.sourceId],
        schema_id: "vendor_comparison",
      },
    );
    expect(created.status).toBe(202);
    const done = (await n.waitTerminal(
      nb,
      created.json.artifact.id,
    )) as unknown as TableExportArtifactResponse;
    expect(done.artifact.status).toBe("Completed");
    const artifactId = done.artifact.id;
    const rows = done.artifact.payload_json.rows;
    expect(rows.length).toBeGreaterThanOrEqual(3);

    // 1. Filtering / incomplete ordered_row_ids -> 422 ValidationError
    const filteredRes = await n.api.fetch(`${studio(nb)}/artifacts/${artifactId}/export-table`, {
      method: "POST",
      as: OWNER,
      json: { format: "csv", ordered_row_ids: [rows[0]!.item_id] },
    });
    expect(filteredRes.status).toBe(422);

    // 2. Reversed full permutation ordered_row_ids -> 200 RFC 4180 CSV with UTF-8 BOM
    const reversedIds = rows.map((r) => r.item_id).reverse();
    const csvRes = await n.api.fetch(`${studio(nb)}/artifacts/${artifactId}/export-table`, {
      method: "POST",
      as: OWNER,
      json: { format: "csv", ordered_row_ids: reversedIds },
    });
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    expect(csvRes.headers.get("cache-control")).toBe("private, no-store");
    expect(csvRes.headers.get("content-disposition")).toContain("attachment");

    const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
    // UTF-8 BOM bytes: EF BB BF
    expect([...csvBytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = new TextDecoder("utf-8", { ignoreBOM: true }).decode(csvBytes);
    const parsedCsv = parseRfc4180Csv(csvText);
    expect(parsedCsv.hasBom).toBe(true);
    expect(parsedCsv.records.length).toBeGreaterThanOrEqual(rows.length + 1);

    // Every CSV record has the exact same number of fields
    const colCount = parsedCsv.records[0]!.length;
    expect(colCount).toBeGreaterThanOrEqual(3);
    for (const rec of parsedCsv.records) {
      expect(rec.length).toBe(colCount);
    }

    // Reversed row order is reflected in data rows (row 1 is the last original row)
    expect(parsedCsv.records[1]![0]).toContain(rows[rows.length - 1]!.item_label);

    // Formula adversary strings are prefixed with a leading apostrophe '
    expect(csvText).toContain(`'${FORMULA_PREFIX_ADVERSARIES.equalsFormula}`);
    expect(csvText).toContain(`'${FORMULA_PREFIX_ADVERSARIES.plusFormula}`);
    // Missing marker is preserved
    expect(csvText).toContain("N/A (Not in sources)");

    // 3. XLSX export returns valid ZIP/OOXML binary with text-only cells and zero formula elements
    const xlsxRes = await n.api.fetch(`${studio(nb)}/artifacts/${artifactId}/export-table`, {
      method: "POST",
      as: OWNER,
      json: { format: "xlsx", ordered_row_ids: reversedIds },
    });
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers.get("content-type")).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    const xlsxBytes = new Uint8Array(await xlsxRes.arrayBuffer());
    // ZIP magic bytes: PK\x03\x04 (0x50, 0x4b, 0x03, 0x04)
    expect([...xlsxBytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);

    // Independently open and inspect the OOXML workbook with ExcelJS
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBytes.buffer);
    const sheet = wb.getWorksheet("Data Table");
    expect(sheet).toBeDefined();
    let formulaCellCount = 0;
    const allCellTexts: string[] = [];
    sheet!.eachRow((row) => {
      row.eachCell((cell) => {
        if (cell.formula) formulaCellCount += 1;
        allCellTexts.push(cell.text);
      });
    });
    expect(formulaCellCount).toBe(0);
    expect(allCellTexts.join("\n")).toContain(`'${FORMULA_PREFIX_ADVERSARIES.equalsFormula}`);
    expect(allCellTexts.join("\n")).toContain("N/A (Not in sources)");
    const citeSheet = wb.getWorksheet("Citations");
    expect(citeSheet).toBeDefined();
    expect(citeSheet!.rowCount).toBeGreaterThanOrEqual(2);

    // 4. Non-owner cannot export
    const otherRes = await n.api.fetch(`${studio(nb)}/artifacts/${artifactId}/export-table`, {
      method: "POST",
      as: OTHER,
      json: { format: "csv", ordered_row_ids: reversedIds },
    });
    expect([403, 404]).toContain(otherRes.status);

    // 5. Deleting a source invalidates export immediately (409)
    await n.api.db.pool.query("DELETE FROM sources WHERE id = $1", [s1.sourceId]);
    const revokedRes = await n.api.fetch(`${studio(nb)}/artifacts/${artifactId}/export-table`, {
      method: "POST",
      as: OWNER,
      json: { format: "csv", ordered_row_ids: reversedIds },
    });
    expect(revokedRes.status).toBe(409);
  });
});
