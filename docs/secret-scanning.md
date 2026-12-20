# Secret scanning for contributors

NFR-SEC-01 · CC-09 · [Security follow-up #270](https://github.com/lukas-zech-software/everlast-lm/issues/270)

## Before the first push

From a reviewed checkout, run `scripts/secret-scan/install` once per clone and again after any
approved hook, version or exception change. The installer targets macOS or Linux on arm64 or x86-64.
It needs Bash, modern Git (2.31+), curl, tar, shasum and jq available to the process running Git.
It downloads the pinned Gitleaks release and verifies its SHA-256 digest before extraction.
The installer refuses custom hook paths or an unrelated pre-push hook. If you have those,
integrate the reviewed hook with your existing setup before pushing.

Git's shared hooks directory holds a copy of the hook, scanner and approved fingerprints.
All linked worktrees use the same installation. A branch checkout cannot replace it by changing
tracked files. There is no pre-commit scan. The hook scans each outgoing commit range, even if a
later commit removed a matching line. Existing refs use the remote tip. New refs exclude the
remote-tracking main history when available, otherwise all reachable commits are scanned.
Keep the remote-tracking refs current. Fetch the remote if its tip is missing locally.
Use a full clone. Deleting a ref introduces no commits.

Run the regression tests locally without publishing test values.

```sh
guard="$(git rev-parse --git-common-dir)/hooks/everlast-secret-scan"
scripts/test/secret-scan.sh "$guard/gitleaks"
"$guard/scan" origin/main..HEAD
```

## What blocks a merge

The **Gitleaks PR scan** check examines base..head with full Git history, including first-parent
diffs of merges. The workflow loads the scanner and exceptions from the base revision, with
a pinned bootstrap revision for the introducing PR. Detector defaults come from Gitleaks.
The scan runs in an empty working directory so the PR cannot supply extra ignores.
Review changes to the workflow itself as security-sensitive. A required status check must be
configured in GitHub rulesets for each protected target. Keep the check name stable.

A scanner error or finding fails the job. Inspect the rule ID, encoded file path, line and commit
in the check log. Do not copy matching text into an issue. The scanner uses pattern matching
and has both false positives and false negatives. GitHub secret scanning remains independent.
To receive alerts, use **Watch → Custom → Security alerts** and enable email for watched repositories.

## Responding to a finding

1. Stop the push and assess the value privately. If it could be real and has been shared, contact
   the owner privately and revoke or rotate the affected credential immediately. Preserve timestamps,
   alert ID and commit references. Use the [private reporting channel](https://github.com/lukas-zech-software/everlast-lm/security/advisories/new).
2. Remove the literal from every outgoing commit before retrying. Do not rewrite shared history
   without owner approval. For fixtures generate clearly artificial input at test time.
3. For an unavoidable false positive, follow [the approval rules](../AGENTS.md#secret-scanning-and-exceptions-nfr-sec-01).
   Obtain a separate policy review on a clean branch. A historical fingerprint identifies one
   commit, path, rule and line. Rebasing can invalidate it. Rerun the installer after approval.
   Resolve any GitHub alert separately with the correct reason and a sanitized audit comment.

The guard runs only in contributor tooling and CI. It has no application imports, runtime
permissions, public package exports or effect on C-01 through C-03.
