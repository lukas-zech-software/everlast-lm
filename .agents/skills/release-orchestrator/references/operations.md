# Operating the Everlast LM release orchestrator

Open the dedicated Everlast LM candidate worktree in the active client or start its CLI in the worktree root. Use the same physical checkout on continuation. The Node scripts use the repository's Node 26 and pnpm 12 tooling. Use the pinned frozen install in a trusted worktree when relevant. Inspect runtime paths, permissions and installed dependencies in each client. Check tool and credential availability separately without showing values.

```text
$release-orchestrator prepare the release plan at <explicit repository Markdown path>.
$release-orchestrator status <run-id>.
$release-orchestrator resume <run-id> from the last verified checkpoint.
$release-orchestrator validate <run-id> without further release mutations.
$release-orchestrator dry-run using the skill's isolated fixture.
```

The orchestrator presents the approval sentence from the saved request. The exact sentence identifies the run, plan digest, scope digest and request ID. Review the project targets, risk, conditions and irreversible operations first. Send that sentence as a new user turn. The orchestrator records the typed confirmation received from the user. Native sandbox requests, GitHub environment review and owner approvals remain distinct. A prepared run stays paused when the user declines or leaves the session.

## Deterministic commands

Use the following commands at the worktree root. The examples below show arguments after **node scripts/release-orchestrator.mjs**. Input JSON files should live in the ignored **.local/** directory. Every mutating run command except init, lock recovery and rendering requires **expectedRevision** from the latest status response. Read-only status may show approval state and eligibility without modifying files. Keep command inputs and evidence free of secrets.

| Command and arguments                          | Input and effect                                                                                                                                                                         |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| baseline SOURCE                                | Emit the clean-checkout baseline and explicit source digest. Append **--simulation** for a fixture remote.                                                                               |
| schema NAME                                    | Emit the bundled schema in JSON Schema format.                                                                                                                                           |
| validate-plan PLAN.json                        | Validate graph, phase, resources, coverage, scope and artifact ordering.                                                                                                                 |
| init INPUT.json                                | Read **plan** and **simulation**, allocate a run ID and persist its initial snapshot.                                                                                                    |
| list / status RUN / eligible RUN               | Discover local runs or inspect a specific run, reservations, blockers and next tasks.                                                                                                    |
| check-prerequisites RUN INPUT.json             | Record check for prerequisite **id**; include scoped **evidence** for a manual check, or **simulatedPass** for a simulated result.                                                       |
| record-readiness RUN INPUT.json                | Give **decision**, **reviewer**, **summary**, and **conditions**.                                                                                                                        |
| request-approval RUN INPUT.json                | Persist the request, emit the exact sentence, return exit 3, and stop.                                                                                                                   |
| record-approval RUN INPUT.json                 | Record genuine user **confirmation** for a real run.                                                                                                                                     |
| simulate-approval RUN INPUT.json               | Record synthetic **confirmation** in a simulation run only.                                                                                                                              |
| revoke-approval / decline RUN INPUT.json       | Record **reason**. Decline ends a settled run without authorizing execution.                                                                                                             |
| reserve / start RUN INPUT.json                 | Reserve **taskId**; start with **taskId**, **attemptId** and optional **agent** identifier.                                                                                              |
| run-operation RUN INPUT.json                   | Use **taskId** and **attemptId**. Owner handoffs also require exact task **confirmation**.                                                                                               |
| submit-result RUN INPUT.json                   | Use **taskId**, **attemptId**, and schema-valid **result**.                                                                                                                              |
| validate-result / reject-result RUN INPUT.json | Use **taskId**, **attemptId** and independent **evidence** array to accept, or **reason** to reject.                                                                                     |
| reconcile RUN INPUT.json                       | Audit current identity, stale evidence and uncertain attempts without retrying.                                                                                                          |
| reconcile-attempt RUN INPUT.json               | Use **taskId**, **attemptId**, **verdict**, **workerStopped** and independent **evidence**. **settleWithoutAcceptance** closes the attempt as blocked after confirming a partial effect. |
| retry / skip RUN INPUT.json                    | Retry an eligible **taskId**/**attemptId** with checked reconciliation. Skip an unstarted optional **taskId** with a **reason**.                                                         |
| revise-plan RUN INPUT.json                     | Use the next **plan** revision and impact **reason**. Re-review and obtain renewed approval.                                                                                             |
| render-progress RUN                            | Regenerate human-readable state and audit projections from the journal.                                                                                                                  |
| begin-final-validation RUN INPUT.json          | Advance after all tasks have verified dispositions.                                                                                                                                      |
| record-final-criterion RUN INPUT.json          | Record criterion **id** and scoped **evidence**.                                                                                                                                         |
| record-exception RUN INPUT.json                | Preserve the unmet criterion and record **id**, approved **reason**, and exact **confirmation**.                                                                                         |
| finalize RUN INPUT.json                        | Supply observed **version**, **targets** and **summary** after independent validation.                                                                                                   |
| close-blocked RUN INPUT.json                   | Close a settled run with **reason** and **outcome** of BLOCKED, FAILED, or INCOMPLETE.                                                                                                   |
| release-settled-reservation RUN INPUT.json     | Release a terminal real run’s repository reservation after interruption during closure.                                                                                                  |
| lock-owner / recover-lock RUN                  | Inspect the local writer lock. For recovery pass INPUT.json with observed **pid** and **openedAt**.                                                                                      |

Exit codes are 0 for a recorded command, 2 for invalid input, stale state, unavailable tooling or a guard rejection, 3 for the persisted noninteractive approval gate, and 4 for a recorded adapter or prerequisite failure. JSON goes to stdout and errors go to stderr. Read state again after an error if the process may have recorded intent.

## Local continuation and recovery

Runs live in **.local/release-orchestration/runs/**. They contain the canonical plan, progress, evidence, attempt packets and results. The tracked Git ignore rules already ignore **.local/**. Treat the run folder as private. Preserve the checkout and journal until the release is closed. Store small, sanitized evidence summaries with hashes and references to controlled storage. Keep secret inputs, full logs, credentials and private cloud plans in their approved systems.

For a new session, reopen the same physical worktree, select the run, inspect status, use reconcile and handle each uncertain attempt. Continue from the journal with no original chat required. The checkout needs the same source file and effective Git, Node and pnpm identities. Different shell search paths are allowed when they resolve to the same tools. Review expected tool, candidate and external effects before issuing another command. The real-run reservation lives in the Git common directory and serializes releases across this repository's worktrees. A release candidate stays in place during cross-client handoff.

On a different checkout or machine transfer the complete sanitized run bundle, source digest/reference, Git commits and external artifact identities privately for audit and reconciliation. The original common Git identity and checkout reservation cannot be transferred as approval. Reconcile the original run first and obtain fresh approval for an explicitly rebased continuation. Resolve ambiguous publication, migrations or deployment before including those tasks in a new run.

An active writer lock contains its host, PID and timestamp. Use recovery only after the same host definitively reports that PID is gone. An unowned lock entry, host mismatch, or abandoned repository reservation needs owner-led filesystem inspection with all writers stopped and remote outcomes reconciled. Preserve the journal and lock metadata before recovery. Never remove a lock merely because it looks old.

## Tests and client handoff

The full deterministic fixture run starts from an isolated Git repository and never dispatches remote commands.

```sh
node --test scripts/test/release-orchestrator*.test.mjs
pnpm test:scripts
```

Create a temporary repository with an invalid remote using **node scripts/release-orchestrator/fixture.mjs**. It prints the repository root, prebuilt simulation input and absolute CLI path. For a Codex smoke test, open a fresh Codex Desktop local worktree, invoke **$release-orchestrator dry-run**, give it those three paths, and ask it to use the isolated fixture and stop at the simulated approval checkpoint. Record the run path and revision, reopen the exact checkout via CLI and invoke **$release-orchestrator status RUN**. Resume simulation only and verify the journal advances without using real approval or operation adapters. For a Codex CLI-only probe, use a checkout with the installed skill, isolated fixture and credentials absent from the sandbox.

```sh
codex exec --ephemeral --sandbox workspace-write --json \
  '$release-orchestrator dry-run using the isolated fixture. Stop at simulated approval. Use simulated operations exclusively.'
```

Direct the JSON stream to an ignored location when keeping evidence. Run **node scripts/release-orchestrator/usage.mjs EVENT_FILE** for a compact usage summary. Strip sensitive event payloads before sharing. Capture client version, elapsed time, fixture task count, retries, configured model and reasoning effort when known. Only count observed usage events, and label parent usage separately from aggregate usage. When usage or child events are absent, record UNAVAILABLE. See the [implementation verification record](implementation-verification.md) for what was exercised.

Extend fixed adapters in **scripts/release-orchestrator/project.mjs**. Give each a typed parameter check, known targets, effect, resources, timeout and observed recovery semantics. Add isolated tests that exercise the real argument construction and failure status. Operator-only actions stay manual until a safe and independently verifiable command path exists.
