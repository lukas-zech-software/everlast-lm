---
name: google-cloud-workflow
description: Required before any Everlast LM task involving Google Cloud resources or APIs. Finds and loads applicable guidance from the official google/skills repository before design, inspection, or execution.
compatibility: Requires Node.js 26, access to the official Google skill catalog, and ketch.scrape for Markdown retrieval.
---

# Google Cloud workflow

1. Identify the service, operation, and interface from the request and local evidence. Look up
   each distinct service/operation/interface combination before acting, including read-only work.
2. Run `node .agents/skills/google-cloud-workflow/scripts/search.mjs <term> [<term> ...]`
   from the task worktree. Use the actual service and operation as search terms. Retry with
   broader terms, product aliases, or the exact skill name if the first results are incomplete.
   For gcloud commands, also look up `gcloud` for CLI-specific guidance.
3. Select the most specific published matches. Read each selected `SKILL.md` from its official
   entrypoint with `ketch.scrape` using `raw: true` and `max_chars: 0`. Verify the official URL
   and the returned title or source identity, and read any required companion resources from
   the same official repository. Retrieve them with `ketch.scrape` as well.
4. Apply the official guidance along with the constitution, project runbooks, and current
   authorization for the target. Include the selected official URLs in any cloud task handoff
   and require the recipient to load them. Refresh selection when the operation or interface changes.

For Markdown retrieval, use `ketch.scrape` for the official source and its Markdown references.
Catalog search queries only the official machine-readable index. Checked-in specialist copies,
cached summaries, and generic tool knowledge do not satisfy the lookup. If the official catalog
or selected guidance is unavailable or no applicable match can be established, pause the affected
cloud work and report which operation is blocked. Skill guidance grants no resource access or
approval for any operation.
