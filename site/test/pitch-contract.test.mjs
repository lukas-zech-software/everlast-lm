import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { parse } from "yaml";
import { validateContract } from "../scripts/validate-pitch-contract.mjs";

const load = async () =>
  parse(await readFile(new URL("../spec/pitch_contract.yml", import.meta.url), "utf8"));
const firstEvidence = (contract) => contract.claims[0].evidence[0];

test("every pinned link of the pitch contract resolves at the audited commit", async () => {
  assert.deepEqual(validateContract(await load()).errors, []);
});

test("a link to another commit fails", async () => {
  const contract = await load();
  const evidence = firstEvidence(contract);
  evidence.permalink = evidence.permalink.replace(
    contract.audit_metadata.commit_sha,
    "f6bbda21c4e9f96d4eb121c9a907e3bc073abd01",
  );
  assert.match(validateContract(contract).errors.join("\n"), /claims\[0\].*not pinned to/);
});

test("a line range beyond the end of the file fails", async () => {
  const contract = await load();
  const evidence = firstEvidence(contract);
  evidence.permalink = evidence.permalink.replace(`#${evidence.line_range}`, "#L1-L99999");
  evidence.line_range = "L1-L99999";
  assert.match(validateContract(contract).errors.join("\n"), /claims\[0\].*L1-L99999.*outside/);
});

test("a line range that differs from its link fails", async () => {
  const contract = await load();
  firstEvidence(contract).line_range = "L1-L2";
  assert.match(validateContract(contract).errors.join("\n"), /claims\[0\].*does not match/);
});

test("a file that did not exist at the audited commit fails", async () => {
  const contract = await load();
  const evidence = firstEvidence(contract);
  evidence.permalink = evidence.permalink.replace(evidence.repo_path, "docs/missing.md");
  evidence.repo_path = "docs/missing.md";
  assert.match(validateContract(contract).errors.join("\n"), /docs\/missing\.md.*not found at/);
});

test("an audited commit that Git does not know fails", async () => {
  const contract = await load();
  contract.audit_metadata.commit_sha = "0".repeat(40);
  assert.match(validateContract(contract).errors.join("\n"), /commit_sha.*not in this clone/);
});

test("the guest story is checked against its own merged commit", async () => {
  const contract = await load();
  const [step] = contract.guest_story.steps;
  step.permalink = step.permalink.replace(
    contract.guest_story.commit_sha,
    contract.audit_metadata.commit_sha,
  );
  assert.match(
    validateContract(contract).errors.join("\n"),
    /guest_story\.steps\[0\].*not pinned to/,
  );
});

test("a guest story without a known commit fails", async () => {
  const contract = await load();
  contract.guest_story.commit_sha = "0".repeat(40);
  assert.match(
    validateContract(contract).errors.join("\n"),
    /guest_story\.commit_sha.*not in this clone/,
  );
});
