// FR-PL-03 / FR-032. Resolve generated columns at the row or query that consumes them.
import assert from "node:assert/strict";
import ts from "typescript-compiler";
import { declaredFunction, nodes, propertyOrigins, selections } from "./compiler.mjs";

const generated = "packages/db/src/generated/db.ts";

export function rowColumn(mapper, table, column) {
  return ({ checker, exported, unit }) => {
    const [input] = declaredFunction(unit, mapper).parameters;
    assert.ok(input, `Missing ${mapper} row parameter`);
    const row = checker.getTypeAtLocation(input);
    const raw = checker.getDeclaredTypeOfSymbol(exported(generated, table));
    const selected = checker.getDeclaredTypeOfSymbol(exported(selections, `${table}Row`));
    const allowed = [raw.getProperty(column), selected.getProperty(column)];
    assert.ok(allowed.every(Boolean), `Missing generated ${table}.${column}`);

    // toSourceDto also accepts a legacy SourceRecord. Its matching string
    // property cannot by itself establish the generated column dependency.
    let origins = propertyOrigins(checker, row, column);
    if (table === "Sources" && origins.length > 1) {
      const legacy = exported("packages/db/src/quota.ts", "SourceRecord");
      const title = checker.getDeclaredTypeOfSymbol(legacy).getProperty(column);
      origins = origins.filter((symbol) => symbol !== title);
    }
    assert.ok(
      origins.length === 1 && allowed.includes(origins[0]),
      `${mapper} must derive ${column} from ${table}.${column}`,
    );
  };
}

function ticketQuery(context, scope, method, builder) {
  const { checker, exported } = context;
  const expectedBuilder = exported(selections, builder);
  const tickets = checker.getDeclaredTypeOfSymbol(exported(generated, "OauthStartTickets"));
  const hash = tickets.getProperty("ticket_hash");
  assert.ok(hash, "Missing generated OauthStartTickets.ticket_hash");

  return nodes(scope, ts.isCallExpression).some((call) => {
    const access = call.expression;
    if (!ts.isPropertyAccessExpression(access) || access.name.text !== method) {
      return false;
    }
    const receiver = checker.getTypeAtLocation(access.expression);
    if (receiver.getSymbol() !== expectedBuilder) {
      return false;
    }
    const [database, table] = checker.getTypeArguments(receiver);
    if (table?.value !== "oauth_start_tickets") {
      return false;
    }
    const relation = database.getProperty(table.value);
    if (!relation) {
      return false;
    }
    const row = checker.getTypeOfSymbol(relation);
    if (!propertyOrigins(checker, row, "ticket_hash").includes(hash)) {
      return false;
    }
    const [input] = call.arguments;
    if (method === "where") {
      return ts.isStringLiteral(input) && input.text === "ticket_hash";
    }
    return (
      ts.isObjectLiteralExpression(input) &&
      input.properties.some(
        (entry) => ts.isPropertyAssignment(entry) && entry.name.text === "ticket_hash",
      )
    );
  });
}

export function ticketColumns(context) {
  const { unit } = context;
  const create = declaredFunction(unit, "createOAuthStartTicket");
  const consume = declaredFunction(unit, "consumeOAuthStartTicket");
  assert.ok(
    ticketQuery(context, create, "values", "InsertQueryBuilder"),
    "The ticket insert must write the generated ticket_hash column",
  );
  assert.ok(
    ticketQuery(context, consume, "where", "UpdateQueryBuilder"),
    "The ticket lookup must filter on the generated ticket_hash column",
  );
}
