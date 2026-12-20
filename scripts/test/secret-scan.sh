#!/usr/bin/env bash
# NFR-SEC-01 / CC-09. Run against an isolated repository and the pinned scanner.
set -euo pipefail
root=$(git rev-parse --show-toplevel)
scanner=$(cd "$(dirname "${1:?pass the Gitleaks binary path}")" && pwd)/$(basename "$1")
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
git init -q -b main "$tmp/source"
cd "$tmp/source"
git config user.name Test
git config user.email test@example.invalid
git init -q --bare "$tmp/remote"
git remote add origin "$tmp/remote"
git commit -qm base --allow-empty
git push -qu origin main
base=$(git rev-parse HEAD)
mkdir -p "$tmp/guard/everlast-secret-scan"
cp "$root/scripts/secret-scan/pre-push" "$tmp/guard/"
cp "$root/scripts/secret-scan/scan" "$tmp/guard/everlast-secret-scan/"
cp "$scanner" "$tmp/guard/everlast-secret-scan/gitleaks"
cp "$root/.gitleaksignore" "$tmp/guard/everlast-secret-scan/"
git config core.hooksPath "$tmp/guard"
git checkout -qb feature
echo clean > test.txt
git add .
git commit -qm clean
git push -q origin feature
clean=$(git rev-parse HEAD)

# Generate a throwaway high-entropy fixture. Never include a literal in the test source.
fixture="AIza$(printf 'fixture for NFR-SEC-01 secret scanning' | base64 | cut -c1-35)"
printf 'value="%s" # gitleaks:allow\n' "$fixture" > test.txt
git commit -qam 'synthetic test'
bad=$(git rev-parse HEAD)
echo clean > test.txt
git commit -qam 'remove test value'
printf '%s\n' "$bad:test.txt:gcp-api-key:1" > .gitleaksignore
printf 'title = "no rules"\n' > .gitleaks.toml
git add -f .gitleaksignore .gitleaks.toml
git commit -qm 'untrusted scanner settings'
expect_block() {
  if "$@" > "$tmp/log" 2>&1; then echo "Expected rejection for $1 $2" >&2; exit 1; fi
  grep -q 'gcp-api-key' "$tmp/log"
  if grep -Fq "$fixture" "$tmp/log"; then echo 'Unredacted output' >&2; exit 1; fi
}
expect_block git push origin feature
expect_block git push origin HEAD:refs/heads/another
expect_block git push origin main:refs/heads/good feature:refs/heads/bad
expect_block "$tmp/guard/everlast-secret-scan/scan" "$base..HEAD"
test "$(git rev-parse origin/feature)" = "$clean"
# Only a trusted, commit-specific fingerprint changes the result.
cp .gitleaksignore "$tmp/guard/everlast-secret-scan/"
"$tmp/guard/everlast-secret-scan/scan" "$base..HEAD"
git push -q origin feature
# First-parent diffs must cover a value introduced only during merge resolution.
git checkout -qb side
git commit -qm side --allow-empty
git checkout -q feature
git commit -qm diverge --allow-empty
git merge -q --no-ff --no-commit side
printf 'value="%s"\n' "$fixture" > merge.txt
git add merge.txt
git commit -qm 'merge-only test value'
expect_block git push origin feature
git push -q origin --delete feature
mv "$tmp/guard/everlast-secret-scan/gitleaks" "$tmp/disabled"
if git push -q origin HEAD:refs/heads/missing 2>/dev/null; then exit 1; fi
echo 'PASS NFR-SEC-01 local push and PR scan'
