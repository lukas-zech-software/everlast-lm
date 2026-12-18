import assert from "node:assert/strict";
import { test } from "node:test";
import { searchSkills } from "../../.agents/skills/google-cloud-workflow/scripts/search.mjs";

const official = "https://raw.githubusercontent.com/google/skills/main/skills/cloud";

test("Google skill lookup prefers service-name matches and preserves the official entrypoint", () => {
  const skill = {
    name: "cloud-run-basics",
    description: "Deploy services on Google Cloud.",
    entrypoint: `${official}/cloud-run-basics/SKILL.md`,
  };
  const incidental = {
    name: "other-service",
    description: "Deploy alongside Cloud Run.",
    entrypoint: `${official}/other-service/SKILL.md`,
  };
  assert.deepEqual(searchSkills({ skills: [incidental, skill] }, ["Cloud Run", "deploy"]), [
    skill,
    incidental,
  ]);
  assert.deepEqual(searchSkills({ skills: [incidental, skill] }, ["cloud-run-basics"]), [skill]);
});

test("Google skill lookup rejects untrusted, mismatched and malformed entrypoints", () => {
  const skill = { name: "gcloud", description: "gcloud CLI" };
  const skills = [
    { ...skill, entrypoint: "https://example.com/google/skills/main/skills/cloud/gcloud/SKILL.md" },
    { ...skill, entrypoint: `${official}/another-skill/SKILL.md` },
    { ...skill, entrypoint: `${official}/gcloud/../gcloud/SKILL.md` },
    { ...skill, entrypoint: `${official}/gcloud/SKILL.md?raw=1` },
    { name: "gcloud", entrypoint: `${official}/gcloud/SKILL.md` },
  ];
  assert.deepEqual(searchSkills({ skills }, ["gcloud"]), []);
  assert.throws(() => searchSkills({}, ["gcloud"]), /official skill index/);
});
