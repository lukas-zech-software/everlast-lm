// FR-PL-03 / FR-032. Each symbol comparison stays inside one consumer's TypeChecker.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import ts from "typescript-compiler";

const root = resolve(import.meta.dirname, "../..");
export const selections = "packages/db/type-proof-selections.ts";

// Kysely creates fresh symbols for Selectable<T>. Ask the same compiler for the
// canonical projections so Pick and a direct selection can share the check.
const dbTypes = `
  import type { Selectable } from "kysely";
  import type { Notebooks, Sources, Notes } from "./src/generated/db.ts";
  export type { InsertQueryBuilder, UpdateQueryBuilder } from "kysely";
  export type NotebooksRow = Selectable<Notebooks>;
  export type SourcesRow = Selectable<Sources>;
  export type NotesRow = Selectable<Notes>;
`;

function message(diagnostic) {
  return ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
}

function openProject(directory, modules) {
  const config = ts.getParsedCommandLineOfConfigFile(
    resolve(root, directory, "tsconfig.json"),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic(diagnostic) {
        throw new Error(message(diagnostic));
      },
    },
  );
  assert.deepEqual(config.errors.map(message), []);
  const host = ts.createCompilerHost(config.options);
  const extra = new Map();
  for (const [file, text] of Object.entries(modules)) {
    if (file.startsWith(`${directory}/`)) {
      const path = resolve(root, file);
      assert.ok(!host.fileExists(path), `A proof module would shadow ${file}`);
      extra.set(path, text);
    }
  }
  const readFile = host.readFile;
  host.readFile = (file) => extra.get(resolve(file)) ?? readFile(file);
  const program = ts.createProgram([...config.fileNames, ...extra.keys()], config.options, host);
  const checker = program.getTypeChecker();

  function source(file) {
    const unit = program.getSourceFile(resolve(root, file));
    assert.ok(unit, `${file} missing from ${directory}/tsconfig.json`);
    return unit;
  }

  function exported(file, name) {
    const module = checker.getSymbolAtLocation(source(file));
    assert.ok(module, `Cannot resolve ${file}`);
    const symbol = checker.getExportsOfModule(module).find((entry) => entry.name === name);
    assert.ok(symbol, `Missing export ${name} in ${file}`);
    return unalias(checker, symbol);
  }

  function consumer(file) {
    const unit = source(file);
    const errors = [
      ...program.getSyntacticDiagnostics(unit),
      ...program.getSemanticDiagnostics(unit),
    ];
    assert.deepEqual(errors.map(message), []);
    return { checker, exported, unit };
  }

  if (directory === "packages/db") {
    consumer(selections);
  }
  return consumer;
}

export function createConsumerLoader(fixtures = {}) {
  const projects = new Map();
  return (file) => {
    const directory = file.split("/").slice(0, 2).join("/");
    if (!projects.has(directory)) {
      projects.set(directory, openProject(directory, { ...fixtures, [selections]: dbTypes }));
    }
    return projects.get(directory)(file);
  };
}

export function unalias(checker, symbol) {
  return symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
}

export function declaredFunction(unit, name) {
  const declaration = unit.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === name && node.body,
  );
  assert.ok(declaration, `Missing function ${name}`);
  return declaration;
}

export function nodes(scope, predicate) {
  const matches = [];
  function visit(node) {
    if (predicate(node)) {
      matches.push(node);
    }
    ts.forEachChild(node, visit);
  }
  visit(scope);
  return matches;
}

export function conditions(scope) {
  return nodes(
    scope,
    (node) =>
      ts.isIfStatement(node) ||
      ts.isConditionalExpression(node) ||
      (ts.isBinaryExpression(node) &&
        (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
          node.operatorToken.kind === ts.SyntaxKind.BarBarToken)),
  ).map((node) => node.condition ?? node.expression ?? node.left);
}

export function propertyOrigins(checker, type, field) {
  const property = type?.getProperty(field);
  return property ? checker.getRootSymbols(property) : [];
}
