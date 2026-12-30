// FR-PL-03 / FR-032. Resolve generated columns at the row or query that consumes them.
import assert from "node:assert/strict";
import ts from "typescript-compiler";
import { declaredFunction, nodes, propertyOrigins, selections, unalias } from "./compiler.mjs";

const generated = "packages/db/src/generated/db.ts";

// A conditional alias can reduce to the generated type today but silently
// manufacture the column if it disappears. Inspect local projections before
// TypeScript reduces them. Kysely and standard library internals are external.
function hasConditionalProjection(checker, type, seen = new Set()) {
  if (!type || seen.has(type)) return false;
  seen.add(type);
  if (nodes(type, ts.isConditionalTypeNode).length) return true;
  return nodes(type, ts.isTypeReferenceNode).some((ref) => {
    const symbol = unalias(checker, checker.getSymbolAtLocation(ref.typeName));
    return symbol?.declarations?.some(
      (decl) =>
        ts.isTypeAliasDeclaration(decl) &&
        !decl.getSourceFile().isDeclarationFile &&
        hasConditionalProjection(checker, decl.type, seen),
    );
  });
}

export function rowColumn(mapper, table, column) {
  return ({ checker, exported, unit }) => {
    const fn = declaredFunction(unit, mapper);
    const [input] = fn.parameters;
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
    assert.ok(
      !hasConditionalProjection(checker, input.type),
      `${mapper} must use ${table}.${column} without a conditional fallback`,
    );
    const mapped = nodes(fn.body, ts.isPropertyAssignment).some((entry) => {
      const read = entry.initializer;
      return (
        entry.name.text === column &&
        ts.isReturnStatement(entry.parent.parent) &&
        ts.findAncestor(entry, ts.isFunctionLike) === fn &&
        ts.isPropertyAccessExpression(read) &&
        read.name.text === column &&
        checker.getSymbolAtLocation(read.expression)?.valueDeclaration === input
      );
    });
    assert.ok(mapped, `${mapper} must return row.${column} from its input`);
  };
}

// Follow only the same builder chain. Constructing another query and leaving
// it unused must not validate the query returned or awaited by the repository.
function consumedQuery(call) {
  let current = call;
  while (
    ts.isPropertyAccessExpression(current.parent) &&
    ts.isCallExpression(current.parent.parent)
  ) {
    current = current.parent.parent;
  }
  return ts.isAwaitExpression(current.parent) || ts.isReturnStatement(current.parent);
}

function ticketQuery(context, scope, method, builder) {
  const { checker, exported } = context;
  const expectedBuilder = exported(selections, builder);
  const tickets = checker.getDeclaredTypeOfSymbol(exported(generated, "OauthStartTickets"));
  const relation = checker
    .getDeclaredTypeOfSymbol(exported(generated, "DB"))
    .getProperty("oauth_start_tickets");
  assert.ok(
    relation && !hasConditionalProjection(checker, relation.valueDeclaration?.type),
    "The generated ticket mapping must have no conditional fallback",
  );
  const hash = tickets.getProperty("ticket_hash");
  assert.ok(hash, "Missing generated OauthStartTickets.ticket_hash");

  return nodes(scope, ts.isCallExpression).some((call) => {
    const access = call.expression;
    if (
      !ts.isPropertyAccessExpression(access) ||
      access.name.text !== method ||
      !consumedQuery(call)
    ) {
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
    if (
      database.getProperty(table.value) !== relation ||
      ts.findAncestor(call, ts.isFunctionLike) !== scope
    ) {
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
