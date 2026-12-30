// FR-PL-03 / FR-032. A copied string union can have the same type as a shared
// union. Check its declaration as well as control-flow narrowing to never.
import assert from "node:assert/strict";
import ts from "typescript-compiler";
import { declaredFunction, nodes, unalias } from "./compiler.mjs";
import { schemaOutput } from "./contracts.mjs";

function annotation(checker, variable) {
  const declaration = variable.valueDeclaration;
  if (declaration && ts.isBindingElement(declaration)) {
    const props = checker.getTypeAtLocation(declaration.parent);
    const key = declaration.propertyName?.text ?? variable.name;
    return props.getProperty(key)?.valueDeclaration?.type;
  }
  return declaration?.type;
}

function guardsDefault(checker, statement, variable, guard) {
  const fallback = statement.caseBlock.clauses.find(ts.isDefaultClause);
  if (!fallback) {
    return false;
  }
  return nodes(fallback, ts.isCallExpression).some((call) => {
    const [arg] = call.arguments;
    return (
      arg &&
      ts.isIdentifier(arg) &&
      checker.getSymbolAtLocation(arg) === variable &&
      unalias(checker, checker.getSymbolAtLocation(call.expression)) === guard &&
      checker.getTypeAtLocation(arg).flags === ts.TypeFlags.Never &&
      checker.getContextualType(arg)?.flags === ts.TypeFlags.Never
    );
  });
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

    const exhaustive = nodes(declaredFunction(unit, consumer), ts.isSwitchStatement).some(
      (statement) => {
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
        const ref = annotation(checker, variable);
        return (
          ref &&
          ts.isTypeReferenceNode(ref) &&
          unalias(checker, checker.getSymbolAtLocation(ref.typeName)) === contract &&
          guardsDefault(checker, statement, variable, guard)
        );
      },
    );
    assert.ok(exhaustive, `Switch over the shared ${name} and narrow it to never at assertNever`);
  };
}
