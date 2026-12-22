import ts from "typescript-compiler";
import { HARNESS_PACKAGES, isHarnessPath } from "../roles.mjs";

const PERSISTENCE_PACKAGE = "@everlast-lm/db";
const TEST_ONLY_PACKAGE = "@everlast-lm/testkit";

// Upper-case keywords only, so prompts and UI copy such as "Select a source from the list" stay valid.
const SQL_STATEMENT =
  /^\s*(?:SELECT\s[\s\S]*?\sFROM\s|INSERT\s+INTO\s|UPDATE\s+\S+\s+SET\s|DELETE\s+FROM\s|WITH\s+(?:RECURSIVE\s+)?\w+\s+AS\s*\()/;
// A literal passed straight to `.query()` is SQL in any letter case.
const SQL_KEYWORD = /^\s*(?:select|insert|update|delete|with|call|truncate|create|alter|drop)\b/i;
// Kysely statement builders: typed SQL is still SQL.
const QUERY_BUILDERS = new Set(["selectFrom", "insertInto", "updateTable", "deleteFrom"]);

function literalText(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isTemplateExpression(node)) {
    // A placeholder stands in for each interpolation, so `FROM ${table}` still matches.
    return node.head.text + node.templateSpans.map((span) => `x${span.literal.text}`).join("");
  }
  return undefined;
}

function isSql(node) {
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const method = node.expression.name.text;
    const argument = node.arguments[0];
    return (
      QUERY_BUILDERS.has(method) ||
      (method === "query" &&
        argument !== undefined &&
        SQL_KEYWORD.test(literalText(argument) ?? ""))
    );
  }
  const text = literalText(node);
  return text !== undefined && SQL_STATEMENT.test(`${text} `);
}

export const noSqlOutsideDbRule = {
  id: "no-sql-outside-db",
  category: "package-role",
  description:
    "Forbid SQL statements and Kysely query builders in production modules outside @everlast-lm/db (D31).",
  docPath: "docs/architecture-rules/no-sql-outside-db.md",
  checkSourceFile({ from, pkg, sf }, ctx) {
    const name = pkg.data.name;
    if (
      name === PERSISTENCE_PACKAGE ||
      name === TEST_ONLY_PACKAGE ||
      HARNESS_PACKAGES.has(name) ||
      isHarnessPath(from)
    ) {
      return;
    }
    const visit = (node) => {
      if (isSql(node)) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        ctx.add("no-sql-outside-db", from, PERSISTENCE_PACKAGE, node.getText(sf), line);
        return; // One finding per statement: do not report the literal inside a flagged call again.
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  },
};
