import { fresh, attemptOf } from "./evidence.mjs";
import { scopeFor, validatePlan } from "./model.mjs";
import { projections } from "./store.mjs";
import { planningStatus, releaseDocuments } from "./planning.mjs";

export function approvalText(request) {
  const scope = request.releasePlan;
  const release = scope
    ? ` and Release Plan ${scope.id} revision ${scope.revision} hash ${scope.integrityHash}`
    : "";
  return `Approve release run ${request.runId} for plan ${request.planDigest}${release} and scope ${request.scopeDigest} (${request.id}).`;
}

function planningProgress(store, context, schedule) {
  const state = context.state;
  const planning = planningStatus(store, context, schedule.drift);
  const items = Object.entries(planning.analysis).map(
    ([id, entry]) => `- ${id} · ${entry.status} · [Evidence](${entry.path})`,
  );
  if (planning.facts) items.unshift(`- [Discovery evidence](${planning.facts})`);
  if (planning.releasePlan)
    items.unshift(
      `- [Release Plan](release-plan.md) · revision ${planning.releasePlan.revision} · ${planning.releasePlan.integrityHash}`,
    );
  return [
    "# Release progress",
    "",
    `Run ${state.runId}, revision ${state.revision}`,
    "",
    `${state.phase} / ${state.status} · Release Plan ${planning.status}`,
    "",
    ...items,
    ...planning.blockers.map((reason) => `- ${reason}`),
    ...planning.executionBlockers.map((reason) => `- Execution hold · ${reason}`),
    ...planning.decisions.map(
      (decision) => `- Open decision ${decision.id} · ${decision.description}`,
    ),
    "",
    `Last checkpoint: ${state.checkpoint.type} · ${state.checkpoint.at}`,
    "",
    "[Audit](execution-log.md)",
    "",
  ].join("\n");
}

export function renderReports(store, context, schedule) {
  const { state, plan } = context;
  const releaseProjections = releaseDocuments(store, context);
  if (state.phase === "PLANNING" || !plan) {
    projections(store, context, {
      ...releaseProjections,
      "progress.md": planningProgress(store, context, schedule),
    });
    return;
  }
  const { eligible, blocked, drift: changed } = schedule;
  const counts = Object.values(state.tasks).reduce((total, task) => {
    total[task.status] = (total[task.status] ?? 0) + 1;
    return total;
  }, {});
  const progress = `${[
    "# Release progress",
    "",
    `Run ${state.runId}, revision ${state.revision}${state.simulation ? " (simulation)" : ""}`,
    "",
    `${state.phase} / ${state.status}`,
    "",
    `Execution Plan digest ${state.planDigest}`,
    ...(plan.releasePlan
      ? [
          `[Release Plan](release-plan.md) revision ${plan.releasePlan.revision} · ${plan.releasePlan.integrityHash}`,
        ]
      : []),
    `Expected candidate ${state.expectedHead}`,
    "",
    "## Tasks",
    "",
    Object.entries(counts)
      .map(([name, count]) => `${count} ${name}`)
      .join(" · "),
    "",
    ...plan.tasks.map(
      (task) =>
        `- ${task.id} — ${
          state.tasks[task.id].status
        }${attemptOf(state.tasks[task.id]) ? ` (${attemptOf(state.tasks[task.id]).id})` : ""}`,
    ),
    "",
    "## Prerequisites",
    "",
    ...plan.prerequisites.map(
      (item) =>
        `- ${item.id} — ${
          fresh(store, state.prerequisites[item.id]) ? "CURRENT" : "MISSING, FAILED OR EXPIRED"
        }`,
    ),
    "",
    "## Final validation",
    "",
    ...plan.acceptance.map((item) => `- ${item.id} — ${state.final[item.id]?.status ?? "PENDING"}`),
    "",
    `Eligible: ${eligible.join(", ") || "none"}`,
    ...Object.entries(blocked).map(([id, reasons]) => `- ${id} — ${reasons.join(", ")}`),
    ...[...state.blockers, ...changed].map((item) => `- ${item}`),
    "",
    "## Decisions",
    "",
    ...plan.decisions.map((item) => `- ${item}`),
    "",
    `Last checkpoint: ${state.checkpoint.type} · ${state.checkpoint.at}`,
    "",
    "[Plan](execution-plan.md) · [Acceptance](acceptance-criteria.md) · [Audit](execution-log.md)",
  ].join("\n")}\n`;
  const documents = {
    ...releaseProjections,
    "release-analysis.md": `# Release analysis\n\n${plan.analysis}\n\n${plan.requirements
      .map((item) => `- ${item.id} (${item.source}) — ${item.text}`)
      .join("\n")}\n`,
    "execution-plan.md": `# ${plan.title}\n\nPlan ${state.planDigest}${plan.releasePlan ? `\n\n[Release Plan](release-plan.md) ${plan.releasePlan.id} revision ${plan.releasePlan.revision} · ${plan.releasePlan.integrityHash}` : ""}\n\n${plan.tasks
      .map(
        (task) =>
          `- ${task.id} — ${task.title} · ${task.operation.adapter} / ${task.operation.target} · after ${
            task.dependsOn.join(", ") || "none"
          }`,
      )
      .join("\n")}\n\nRollback: ${plan.rollback}\n`,
    "progress.md": progress,
    "acceptance-criteria.md": `# Acceptance criteria\n\n${plan.acceptance
      .map(
        (item) =>
          `- ${item.id} · ${item.method} · expected ${item.expected} · ${item.tasks.join(
            ", ",
          )} · ${item.mandatory ? "mandatory" : `conditional: ${item.applicability}`}${item.releaseCriteria ? ` · release criteria ${item.releaseCriteria.join(", ")}` : ""}`,
      )
      .join("\n")}\n`,
  };
  if (state.request) documents["approval-request.md"] = approvalDocument(store, context);
  if (state.release) {
    documents["release-report.md"] = `# Release report\n\n${state.status}${
      state.simulation ? " (simulation only)" : ""
    }\n\n${plan.title}\n\nPlan ${state.planDigest} · candidate ${
      state.expectedHead
    }${plan.releasePlan ? `\n\n[Release Plan](release-plan.md) revision ${plan.releasePlan.revision} · ${plan.releasePlan.integrityHash}` : ""}\n\n## Release identity\n\n${JSON.stringify(state.release)}\n\n## Acceptance\n\n${plan.acceptance
      .map(
        ({ id }) =>
          `- ${id} — ${JSON.stringify(
            state.final[id] ?? { status: "MISSING" },
          )}${state.exceptions[id] ? ` · authorized exception ${state.exceptions[id].reason}` : ""}`,
      )
      .join("\n")}\n\n## Work and recovery\n\n${plan.tasks
      .map(
        (task) =>
          `- ${task.id} · ${state.tasks[task.id].status} · ${JSON.stringify(
            state.tasks[task.id].attempts.map((attempt) => ({
              attemptId: attempt.id,
              reconciled: attempt.reconciliation,
              report: attempt.result?.summary,
              recovery: attempt.failure,
              artifacts: attempt.result?.artifacts,
              effects: attempt.result?.effects,
              errors: attempt.result?.errors,
              deviations: attempt.result?.deviations,
            })),
          )}`,
      )
      .join(
        "\n",
      )}\n\n## Rollback and follow-up\n\n${plan.rollback}\n\n${[...plan.risks, ...state.blockers].join("\n")}\n`;
  }
  projections(store, context, documents);
}

function approvalDocument(store, { state, plan }) {
  const { request } = state;
  return `# Approval request\n\n${approvalText(request)}\n\n${plan.title} · revision ${
    plan.revision
  }\n\n${plan.analysis}\n\n${plan.tasks.length} tasks; concurrency ${
    plan.concurrency
  }\n\nCritical dependency path: ${validatePlan(plan).criticalPath.join(
    " → ",
  )}\n\n## Operation scope\n\n${scopeFor(plan)
    .map((item) => `- ${item.taskId} · ${JSON.stringify(item.operation)}`)
    .join("\n")}\n\n## Prerequisites and conditions\n\n${plan.prerequisites
    .map(
      (item) =>
        `- ${item.id} · ${
          fresh(store, state.prerequisites[item.id]) ? "CURRENT" : `${item.timing} check pending`
        }`,
    )
    .join(
      "\n",
    )}\n\n${(state.readiness?.conditions ?? []).join("\n")}\n\n## Mandatory acceptance\n\n${plan.acceptance
    .filter((item) => item.mandatory)
    .map((item) => `- ${item.id} · ${item.expected}`)
    .join("\n")}\n\n## Risks, assumptions, decisions and rollback\n\n${[
    ...plan.risks,
    ...plan.assumptions,
    ...plan.decisions,
    plan.rollback,
  ].join(
    "\n",
  )}\n\n${request.releasePlan ? "[Release Plan](release-plan.md) · " : ""}[Execution Plan](execution-plan.json) · [Progress](progress.md) · [Acceptance](acceptance-criteria.md)\n`;
}
