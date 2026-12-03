import { isInternalUnresolved } from "../resolve.mjs";
import {
  LEGACY_WORKSPACE_SCOPE,
  MANIFEST_DEPENDENCY_SECTIONS,
  WORKSPACE_SCOPE,
} from "../utils.mjs";

export const unresolvedInternalRule = {
  id: "unresolved-internal",
  category: "integrity",
  description:
    "Fail closed when internal, relative, subpath, or @everlast-lm/* references do not resolve.",
  docPath: "docs/architecture-rules/unresolved-internal.md",
  checkPackageManifest(pkg, ctx) {
    for (const section of MANIFEST_DEPENDENCY_SECTIONS) {
      for (const [name, version] of Object.entries(pkg.data[section] || {})) {
        if (
          name.startsWith(LEGACY_WORKSPACE_SCOPE) ||
          (name.startsWith(WORKSPACE_SCOPE) && !ctx.byName.has(name))
        ) {
          ctx.add("unresolved-internal", ctx.rel(pkg.path), name, [section, name, version]);
        }
      }
    }
  },
  checkModuleReference(ref, ctx) {
    if (
      ref.specifier.startsWith(LEGACY_WORKSPACE_SCOPE) ||
      (!ref.target && isInternalUnresolved(ref.specifier, ref.options))
    ) {
      ctx.add("unresolved-internal", ref.from, ref.specifier, ref.statement, ref.line);
    }
  },
};
