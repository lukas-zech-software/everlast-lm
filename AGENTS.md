# Everlast LM

**Create a dedicated Git worktree on a task branch as the first action for every repository task.**
Work exclusively there. Use neither the root checkout nor `main` or `release/v4.5` directly.
For a v4.5 package, branch from and target `release/v4.5` (D26).

## Governing sources

1. [.specify/memory/constitution.md](.specify/memory/constitution.md)
2. [System requirements (SRS)](spec/System_Requirements_Specification_Gemeni_Notebook.md)
3. [FR cards and cross-package rules](spec/requirements/README.md)
4. [Architecture decisions](docs/solution-architecture.md)

## Required before changes

- Before any repository edit, read Constitution IV / CC-09 and the
  [architecture guardrail procedure](docs/agent-architecture-guardrails.md). Apply its boundary,
  behavior, exception, and verification requirements to the final diff. A missing checker is
  `UNAVAILABLE` and blocks a required gate.
- For feature implementation, changes, and fixes, read the constitution and load the applicable
  Spec Kit skills for the active client before editing the implementation. Use the matching
  `speckit-*` stages or `specify workflow run pipeline -i integration=<client>` with an installed
  integration. For existing work, refresh the feature spec, plan, and tasks as applicable and
  rerun `speckit-analyze` before `speckit-implement`. Finish with `speckit-converge`. Use the
  project-owned template overrides and workflow overlays. Leave managed templates and generated
  skills to Spec Kit.
- Work on one FR package per branch and feature directory. Load its FR card alongside the
  [cross-package rules](spec/requirements/README.md). Write generated specs in English. Pin the
  active directory in `.specify/feature.json`, including when carrying in
  `SPECIFY_FEATURE_DIRECTORY`, then unset that variable. Governance-only changes do not repoint
  the feature or create a placeholder. Qualify task IDs with the feature path.
- Follow CC-01 flow-back and traceability and CC-02 Red → Green → Refactor. Run
  `pnpm check:specs`, `pnpm check:kpi-sanity`, the three [architecture checks](docs/agent-architecture-guardrails.md#running-and-maintaining-the-checks),
  and the applicable constitution test/eval gates on the final result before PR. Apply D13,
  D24, and DEV-07 to latency, scale, and cost targets. If a target requires disproportionate
  measurement infrastructure or paid runs, propose a recorded recalibration before proceeding.
- Bootstrap delegated agents and integrations with these instructions, the constitution, the
  architecture procedure, the feature/package scope, allowed files, and exception evidence.
  Verify they loaded the instructions before authorizing work.

## Google Cloud

Before any task involving Google Cloud resources or APIs, including read-only inspection,
planning, SDK or IaC changes, shell commands, MCP, and console work, load the
[Google Cloud workflow skill](.agents/skills/google-cloud-workflow/SKILL.md) and follow its
official-catalog lookup. Apply the selected official guidance before operating on the service.
The same requirement applies to delegated work. Pause affected work if the lookup cannot be completed.
