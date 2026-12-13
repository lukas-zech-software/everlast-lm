"use client";

import { useState, type ReactElement, type ReactNode } from "react";
import {
  assertNever,
  DATA_TABLE_MISSING_MARKER,
  type DataTableCell,
  type DataTableExportFormat,
  type DataTableRow,
  type StudioDataTablePayload,
  type StudioEvidenceRef,
} from "@everlast-lm/contracts";
import styles from "./table-viewer.module.css";

/**
 * Sortable data table with cell citations, missing and conflicting values (FR-ST-18, FR-PL-02;
 * [019-multimodal-analytics] T054). Exports receive every row id in the shown order.
 */

const ITEM_COLUMN = "__item__";
type Sort = { column: string; direction: 1 | -1 } | null;

function sortRows(rows: readonly DataTableRow[], sort: Sort): DataTableRow[] {
  if (!sort) return [...rows];
  const text = (row: DataTableRow) =>
    sort.column === ITEM_COLUMN
      ? row.item_label
      : (row.cells[sort.column]?.display_text ?? DATA_TABLE_MISSING_MARKER);
  return [...rows].sort(
    (a, b) =>
      text(a).localeCompare(text(b), undefined, { numeric: true, sensitivity: "base" }) *
      sort.direction,
  );
}

type SelectCitation = (citation: StudioEvidenceRef) => void;

function Badges({
  citations,
  onSelect,
}: {
  citations: readonly StudioEvidenceRef[];
  onSelect: SelectCitation;
}): ReactNode {
  return citations.map((citation) => (
    <button
      key={`${citation.badge_number}-${citation.chunk_id}`}
      type="button"
      className={styles.badge}
      data-testid="table-citation-badge"
      aria-label={`Citation ${citation.badge_number}`}
      title={citation.snippet}
      onClick={() => onSelect(citation)}
    >
      [{citation.badge_number}]
    </button>
  ));
}

function Cell({
  cell,
  onSelect,
}: {
  cell: DataTableCell | undefined;
  onSelect: SelectCitation;
}): ReactElement {
  const missing = (
    <td className={styles.missing} data-testid="table-cell-missing">
      {DATA_TABLE_MISSING_MARKER}
    </td>
  );
  if (!cell) return missing;
  switch (cell.state) {
    case "missing": {
      return missing;
    }
    case "supported": {
      const entry = cell.values[0];
      return (
        <td data-testid="table-cell-supported">
          {entry?.value ?? cell.display_text}{" "}
          <Badges citations={entry?.citations ?? []} onSelect={onSelect} />
        </td>
      );
    }
    case "conflict": {
      return (
        <td data-testid="table-cell-conflict">
          <span className={styles.conflict} data-testid="table-conflict-badge">
            Conflict
          </span>
          {cell.values.map((alternative) => (
            <div key={alternative.value} data-testid="table-conflict-value">
              {alternative.value} <Badges citations={alternative.citations} onSelect={onSelect} />
            </div>
          ))}
        </td>
      );
    }
    default: {
      return assertNever(cell);
    }
  }
}

export function TableViewer({
  title,
  payload,
  onSelectCitation,
  onExport,
  onClose,
  children,
}: {
  title: string;
  payload: StudioDataTablePayload;
  onSelectCitation: SelectCitation;
  onExport: (format: DataTableExportFormat, orderedRowIds: string[]) => void;
  onClose: () => void;
  children?: ReactNode;
}): ReactElement {
  const [sort, setSort] = useState<Sort>(null);
  const rows = sortRows(payload.rows, sort);
  const hasEntityColumn = payload.columns[0]?.id === "entity";
  const toggleSort = (column: string) =>
    setSort((current) => ({
      column,
      direction: current?.column === column && current.direction === 1 ? -1 : 1,
    }));
  const indicator = (column: string) => {
    if (sort?.column !== column) return "↕";
    return sort.direction === 1 ? "↑" : "↓";
  };
  const header = (column: string, label: string) => (
    <button
      type="button"
      className={styles.sort}
      data-testid="table-sort-column"
      aria-label={`Sort by ${label}`}
      onClick={() => toggleSort(column)}
    >
      {label} {indicator(column)}
    </button>
  );
  const exportRows = (format: DataTableExportFormat) =>
    onExport(
      format,
      rows.map((r) => r.item_id),
    );

  return (
    <article className={styles.viewer} data-testid="studio-table-viewer" aria-label={title}>
      <header className={styles.toolbar}>
        <button type="button" data-testid="studio-viewer-close" onClick={onClose}>
          Back
        </button>
        <button type="button" data-testid="table-export-csv" onClick={() => exportRows("csv")}>
          Export CSV
        </button>
        <button type="button" data-testid="table-export-xlsx" onClick={() => exportRows("xlsx")}>
          Export XLSX
        </button>
      </header>
      <h3>{title}</h3>
      <p className={styles.note} data-testid="studio-table-ai-label">
        AI-generated from selected sources
      </p>
      {children}
      <div className={styles.scroll}>
        <table className={styles.table} data-testid="studio-data-table">
          <thead>
            <tr>
              {hasEntityColumn ? null : <th scope="col">{header(ITEM_COLUMN, "Entity")}</th>}
              {payload.columns.map((column) => (
                <th key={column.id} scope="col">
                  {header(column.id, column.label)}{" "}
                  <Badges citations={column.citations} onSelect={onSelectCitation} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.item_id} data-testid="table-row" data-row-id={row.item_id}>
                {hasEntityColumn ? null : (
                  <th scope="row" data-testid="table-row-item">
                    {row.item_label}{" "}
                    <Badges citations={row.item_citations} onSelect={onSelectCitation} />
                  </th>
                )}
                {payload.columns.map((column) => (
                  <Cell key={column.id} cell={row.cells[column.id]} onSelect={onSelectCitation} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}
