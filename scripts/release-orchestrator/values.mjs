import { createHash } from "node:crypto";
import { readFileSync, lstatSync, realpathSync } from "node:fs";
import { isAbsolute, resolve, sep } from "node:path";

export function demand(condition, message) {
  if (!condition) throw new Error(message);
}

export const sha256 = (value) => createHash("sha256").update(value).digest("hex");
export const timestamp = () => new Date().toISOString();
export const idPattern =
  /^(?!(?:constructor|prototype|toString|toLocaleString|valueOf|hasOwnProperty|isPrototypeOf|propertyIsEnumerable)$)[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/;
export const hashPattern = /^[0-9a-f]{64}$/;
export const pathPattern = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function safeText(value) {
  const valuePattern =
    /(?:-----BEGIN [A-Z ]*PRIVATE KEY|Bearer\s+[A-Za-z0-9._-]{8,}|(?:gh[pousr]_|github_pat_|AIza|sk-(?:proj-)?)[A-Za-z0-9_-]{12,}|(?:password|api[_ -]?key|token|secret)["']?\s*[:=]\s*["']?[A-Za-z0-9+/_.-]{8,})/i;
  const keyPattern =
    /^(?:password|passphrase|api[_-]?key|access[_-]?token|refresh[_-]?token|private[_-]?key|client[_-]?secret)$/i;
  const pending = [value];
  while (pending.length) {
    const current = pending.pop();
    if (typeof current === "string") {
      demand(!valuePattern.test(current), "Input contains a possible credential");
    } else if (current && typeof current === "object") {
      for (const [key, nested] of Object.entries(current)) {
        demand(!keyPattern.test(key), "Input contains a credential field");
        pending.push(nested);
      }
    }
  }
}

export function relativePath(value) {
  return (
    typeof value === "string" &&
    pathPattern.test(value) &&
    !value.split("/").some((part) => part === "." || part === "..") &&
    !/(?:^|\/)(?:\.git|\.env[^/]*|.*credentials.*|.*\.(?:pem|p12|pfx|key))(?:\/|$)/i.test(value)
  );
}

export function fileWithin(root, path) {
  demand(relativePath(path), "Unsafe relative file path");
  const file = resolve(root, path);
  demand(
    realpathSync(file) === file && file.startsWith(realpathSync(root) + sep),
    "Symlink or out-of-scope file rejected",
  );
  const stat = lstatSync(file);
  demand(stat.isFile() && stat.size <= 2_000_000, "Expected a regular file of at most 2 MB");
  return file;
}

export function readJson(path) {
  const stat = lstatSync(path);
  demand(
    stat.isFile() && stat.size <= 2_000_000,
    "Expected a regular JSON input file of at most 2 MB",
  );
  const data = JSON.parse(readFileSync(path, "utf8"));
  safeText(data);
  return data;
}

export function cleanAbsolute(path) {
  return typeof path === "string" && isAbsolute(path) && resolve(path) === path;
}
