export function sitePath(base: string, path: string): string {
  const cleanPath = decodeURIComponent(path.split(/[?#]/, 1)[0] ?? "");
  if (/^(?:[/\\]|\w+:)|\\/.test(cleanPath) || cleanPath.split("/").includes("..")) {
    throw new Error(`Expected a project-relative path: ${path}`);
  }
  return `${base.replace(/\/$/, "")}/${path}`;
}
