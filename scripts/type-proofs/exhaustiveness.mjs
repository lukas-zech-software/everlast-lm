// FR-PL-03 / FR-032. A copied string union can have the same type as a shared
// union. Check its declaration as well as control-flow narrowing to never.
import assert from "node:assert/strict";
import ts from "typescript-compiler";
import { conditions, declaredFunction, nodes, unalias } from "./compiler.mjs";
import { schemaOutput } from "./contracts.mjs";

function annotation(checker, variable, parameter) {
  const declaration = variable.valueDeclaration;
  if (declaration && ts.isBindingElement(declaration) && declaration.parent === parameter?.name) {
    const props = checker.getTypeAtLocation(declaration.parent);
    const key = declaration.propertyName?.text ?? variable.name;
    return props.getProperty(key)?.valueDeclaration?.type;
  }
  return declaration === parameter ? declaration?.type : undefined;
}

function guardsDefault(checker, statement, variable, guard) {
  const fallback = statement.caseBlock.clauses.find(ts.isDefaultClause);
  // No preceding fallback may consume a member before the guard sees it.
  const first = fallback?.statements[0];
  const branch = first && ts.isBlock(first) ? first.statements[0] : first;
  const call = branch && ts.isReturnStatement(branch) && branch.expression;
  if (!call || !ts.isCallExpression(call)) {
    return false;
  }
  const [arg] = call.arguments;
  return (
    arg &&
    ts.isIdentifier(arg) &&
    checker.getSymbolAtLocation(arg) === variable &&
    unalias(checker, checker.getSymbolAtLocation(call.expression)) === guard &&
    checker.getTypeAtLocation(arg).flags === ts.TypeFlags.Never &&
    checker.getContextualType(arg)?.flags === ts.TypeFlags.Never
  );
}

export function exhaustiveUnion(consumer, module, name, discriminant) {
  return (context) => {
    const { checker, exported, unit } = context;
    const contract = exported(`packages/contracts/src/${module}.ts`, name);
    const schema = exported(`packages/contracts/src/${module}.ts`, `${name}Schema`);
    const output = schemaOutput(context, module, name);
    const guard = exported("packages/contracts/src/assert-never.ts", "assertNever");
    const derivesFromSchema = contract.declarations?.some((declaration) =>
      nodes(declaration, ts.isTypeQueryNode).some(
        (query) => checker.getSymbolAtLocation(query.exprName) === schema,
      ),
    );
    assert.ok(derivesFromSchema && output.isUnion(), `${name} must derive from ${name}Schema`);

    const handler = declaredFunction(unit, consumer);
    const exhaustive = nodes(handler.body, ts.isSwitchStatement).some((statement) => {
      let value = statement.expression;
      if (discriminant) {
        if (!ts.isPropertyAccessExpression(value) || value.name.text !== discriminant) {
          return false;
        }
        value = value.expression;
      }
      const variable = checker.getSymbolAtLocation(value);
      if (!variable || checker.getTypeAtLocation(value) !== output) {
        return false;
      }
      // A hard-coded allowlist before the switch can swallow new variants.
      const filtered = conditions(handler.body).some(
        (condition) =>
          condition.pos < statement.pos &&
          nodes(condition, ts.isIdentifier).some(
            (use) => checker.getSymbolAtLocation(use) === variable,
          ),
      );
      assert.ok(!filtered, `Switch on ${name} before filtering its variants`);
      const ref = annotation(checker, variable, handler.parameters[0]);
      return (
        ref &&
        ts.isTypeReferenceNode(ref) &&
        unalias(checker, checker.getSymbolAtLocation(ref.typeName)) === contract &&
        guardsDefault(checker, statement, variable, guard)
      );
    });
    assert.ok(exhaustive, `Switch over the shared ${name} and narrow it to never at assertNever`);
  };
}
