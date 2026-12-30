// FR-PL-03 / FR-032. Resolve Zod output fields, including fields inherited through .extend().
import assert from "node:assert/strict";
import ts from "typescript-compiler";
import { conditions, declaredFunction, nodes, propertyOrigins, unalias } from "./compiler.mjs";

export function schemaOutput({ checker, exported }, module, name) {
  const schema = exported(`packages/contracts/src/${module}.ts`, `${name}Schema`);
  const output = checker.getTypeOfSymbol(schema).getProperty("_output");
  assert.ok(output, `Cannot resolve ${name}Schema output`);
  return checker.getTypeOfSymbol(output);
}

function fieldOrigin(context, module, name, key) {
  const type = schemaOutput(context, module, name);
  const roots = propertyOrigins(context.checker, type, key);
  assert.equal(roots.length, 1, `Expected a single origin for ${name}.${key}`);
  return roots[0];
}

function hasOrigin(checker, type, key, expected) {
  const roots = propertyOrigins(checker, type, key);
  return roots.length === 1 && roots[0] === expected;
}

function reads({ checker, unit }, consumer, key, origin) {
  const component = declaredFunction(unit, consumer);
  const props = component.parameters[0]?.name;
  const keyName = consumer === "NotebookCard" ? "notebook" : "list";
  const binding =
    props &&
    ts.isObjectBindingPattern(props) &&
    props.elements.find((entry) => (entry.propertyName ?? entry.name).text === keyName);
  assert.ok(binding, `Missing ${keyName} prop on ${consumer}`);
  // Type or presence tests can make an incompatible shared field disappear
  // from the render path while the formatter still receives a valid value.
  const fromProp = (expression) =>
    checker.getSymbolAtLocation(expression)?.valueDeclaration === binding;
  const guarded = conditions(component.body).some(
    (condition) =>
      nodes(condition, ts.isTypeOfExpression).some(
        ({ expression }) =>
          ts.isPropertyAccessExpression(expression) &&
          expression.name.text === key &&
          fromProp(expression.expression),
      ) ||
      nodes(condition, ts.isBinaryExpression).some(
        (test) =>
          test.operatorToken.kind === ts.SyntaxKind.InKeyword &&
          ts.isStringLiteral(test.left) &&
          test.left.text === key &&
          fromProp(test.right),
      ),
  );
  assert.ok(
    !guarded,
    `${consumer} must rely on the contract for ${key} without a type or presence guard`,
  );
  return nodes(component.body, ts.isPropertyAccessExpression).filter(
    (node) =>
      node.name.text === key &&
      ts.findAncestor(node, ts.isFunctionLike) === component &&
      ts.findAncestor(node, ts.isReturnStatement) &&
      fromProp(node.expression) &&
      hasOrigin(checker, checker.getTypeAtLocation(node.expression), key, origin),
  );
}

export function notebookTitle(context) {
  const origin = fieldOrigin(context, "workspace", "NotebookCoreDto", "title");
  assert.ok(
    reads(context, "NotebookCard", "title", origin).length,
    "The notebook card must read NotebookCoreDto.title",
  );
}

function formattedField(context, consumer, field, formatter, scalar) {
  const { checker, exported } = context;
  const format = exported("apps/web/src/lib/format/format.ts", formatter);
  const { key, origin } = field;
  const formatted = reads(context, consumer, key, origin).some((read) => {
    const call = read.parent;
    if (!ts.isCallExpression(call) || call.arguments[0] !== read) {
      return false;
    }
    const fn = unalias(checker, checker.getSymbolAtLocation(call.expression));
    return (
      fn === format &&
      checker.getTypeAtLocation(read) === scalar &&
      checker.getContextualType(read) === scalar
    );
  });
  assert.ok(
    formatted,
    `Expected ${formatter} to require the shared ${key} as a ${checker.typeToString(scalar)}`,
  );
}

export function notebookCount(context) {
  const origin = fieldOrigin(context, "notebooks", "NotebookListResponse", "notebooks_used");
  formattedField(
    context,
    "NotebookCounter",
    { key: "notebooks_used", origin },
    "formatCount",
    context.checker.getNumberType(),
  );
}

export function notebookDate(context) {
  const origin = fieldOrigin(context, "workspace", "NotebookCoreDto", "updated_at");
  formattedField(
    context,
    "NotebookCard",
    { key: "updated_at", origin },
    "formatDateTime",
    context.checker.getStringType(),
  );
}

export function notebookTimestamp(context) {
  const { checker, unit } = context;
  const origin = fieldOrigin(context, "workspace", "NotebookCoreDto", "updated_at");
  const mapper = declaredFunction(unit, "toNotebookDto");
  const typed = nodes(mapper.body, ts.isPropertyAssignment).some(
    (entry) =>
      entry.name.text === "updated_at" &&
      ts.isReturnStatement(entry.parent.parent) &&
      ts.findAncestor(entry, ts.isFunctionLike) === mapper &&
      hasOrigin(checker, checker.getContextualType(entry.parent), "updated_at", origin) &&
      checker.getTypeAtLocation(entry.initializer) === checker.getStringType() &&
      checker.getContextualType(entry.initializer) === checker.getStringType(),
  );
  assert.ok(typed, "toNotebookDto must produce a string for NotebookCoreDto.updated_at");
}

function progressOrigin(context) {
  return fieldOrigin(context, "studio-learning", "LearningProgressDto", "item_states_json");
}

function returnedField(checker, body, name) {
  const returned = body.statements.find(ts.isReturnStatement)?.expression;
  assert.ok(returned && ts.isObjectLiteralExpression(returned), `Missing object returning ${name}`);
  const field = returned.properties.find((entry) => entry.name?.text === name);
  assert.ok(field, `Missing returned field ${name}`);
  const symbol = ts.isShorthandPropertyAssignment(field)
    ? checker.getShorthandAssignmentValueSymbol(field)
    : ts.isPropertyAssignment(field) && checker.getSymbolAtLocation(field.initializer);
  assert.ok(symbol?.valueDeclaration, `Cannot resolve returned ${name}`);
  return { returned, declaration: symbol.valueDeclaration };
}

export function progressResponse(context) {
  const { checker, unit } = context;
  const origin = progressOrigin(context);
  const service = unit.statements.find(
    (node) => ts.isClassDeclaration(node) && node.name?.text === "LearningService",
  );
  const method = service?.members.find(
    (node) => ts.isMethodDeclaration(node) && node.name.text === "getProgress",
  );
  assert.ok(method?.body, "Missing LearningService.getProgress");
  const { returned, declaration } = returnedField(checker, method.body, "progress");
  const response = checker.getAwaitedType(checker.getContextualType(returned));
  const progress = response?.getProperty("progress");
  assert.ok(
    progress && hasOrigin(checker, checker.getTypeOfSymbol(progress), "item_states_json", origin),
    "getProgress must return LearningProgressDto.item_states_json",
  );

  const value = declaration.initializer;
  assert.ok(
    value &&
      ts.isBinaryExpression(value) &&
      value.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
      ts.isObjectLiteralExpression(value.right) &&
      value.right.properties.some(
        (entry) => ts.isPropertyAssignment(entry) && entry.name.text === "item_states_json",
      ),
    "The default progress response must supply item_states_json",
  );
  const contract = checker.getTypeOfSymbol(progress);
  const fields = checker.getTypeAtLocation(value.right).getProperties();
  assert.ok(
    fields.every((field) => contract.getProperty(field.name)),
    "The default progress response must contain only shared fields",
  );
}

export function progressReads(context) {
  const origin = progressOrigin(context);
  const { checker, unit } = context;
  const hook = declaredFunction(unit, "useLearningProgress");
  const { declaration } = returnedField(checker, hook.body, "states");
  const tuple = declaration.parent;
  assert.ok(
    ts.isArrayBindingPattern(tuple) && tuple.elements[0] === declaration && tuple.elements[1],
    "Missing state setter for the learning hook",
  );
  const calls = nodes(hook, ts.isCallExpression).filter(
    (call) => checker.getSymbolAtLocation(call.expression)?.valueDeclaration === tuple.elements[1],
  );
  assert.ok(
    calls.length &&
      calls.every((call) => {
        const [arg] = call.arguments;
        return (
          arg &&
          ts.isPropertyAccessExpression(arg) &&
          arg.name.text === "item_states_json" &&
          hasOrigin(checker, checker.getTypeAtLocation(arg.expression), arg.name.text, origin)
        );
      }),
    "The learning hook must pass LearningProgressDto.item_states_json to its state setter",
  );
}
