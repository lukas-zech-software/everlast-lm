# Independent release acceptance

Before approval, link each final criterion to its requirement, task, method, expected observation, target, responsible validator and applicability. Use the relevant current SRS gate, architecture policy and project sources. Do not invent a release version, product deployment target or passing criteria. Record disabled or unavailable services as blockers when they prevent a mandatory check.

| Evidence area              | Typical verified observation                                                                                                 |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Repository and integration | Approved SHA or authorized successor, expected target branch and complete review/CI checks for that SHA.                     |
| Build and artifacts        | Fixed CI/build gates, immutable digest, expected component/platform coverage and matching deployment identity.               |
| Data safety                | Environment, backup, restore readiness, migration result, queue and rollback conditions from the applicable runbook.         |
| Runtime                    | Deployed service/job revisions, traffic, environment health and intended access boundaries.                                  |
| Release-specific behavior  | Applicable local contract/regression suites, approved live or browser behavior, accepted telemetry and product requirements. |

For a final check, use a reviewer independent of the applicable task workers. Record PASSED, FAILED, BLOCKED or NOT_APPLICABLE using the [criterion evidence schema](../assets/schemas/criterion-evidence.schema.json). Match the exact criterion, target, method and candidate SHA. Save passing evidence under **evidence/** with a SHA-256 digest. Distinguish observed exit status and reviewer judgment. Include immutable remote revision or artifact identity in the evidence where applicable. Independent reviewers verify the actual released revision, not a local report from another candidate. Final validation does not start deployment or paid work. Such mutations need their own approved execution tasks.

A mandatory check that cannot be observed is BLOCKED. A non-applicable optional check requires a rationale tied to its approved applicability. Preserve any unmet criterion when obtaining an allowable owner exception. The approved plan must explicitly set the criterion's **exceptionAllowed** field. An unverifiable mandatory criterion remains blocked. For an exception, present the exact criterion evidence digest and the sentence **Accept exception ID for RUN plan DIGEST with evidence EVIDENCE_DIGEST.** Record the real user response and reason. The outcome is COMPLETED_WITH_AUTHORIZED_EXCEPTIONS. A safety control, policy prohibition, unavailable mandatory dependency or CI environment restriction cannot be waived here. Record an unresolved safety control as a blocker.

The generated report includes release version, targets, candidate and artifact identities, validated work, acceptance evidence, authorized exceptions, recovery, risks and rollback references. For cancellation, failed or incomplete closure, the report preserves the observed status and reason. Never report a simulation as real release evidence.
