import { git, inspectRepository } from "./project.mjs";
import { canonical, demand, safeText, sha256 } from "./values.mjs";

const workspaceManifest = /^(?:package\.json|(?:apps|packages)\/[^/]+\/package\.json)$/;
const semanticTag =
  /^v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))(-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export function resolveRevision(root, ref) {
  demand(
    typeof ref === "string" &&
      /^[A-Za-z0-9][A-Za-z0-9._/+-]{0,255}$/.test(ref) &&
      !ref.includes(".."),
    "Expected an exact Git revision or reference name",
  );
  try {
    return { ref, sha: git(root, "rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`) };
  } catch (error) {
    throw new Error("Cannot resolve the requested release revision in local Git", { cause: error });
  }
}

function lines(value) {
  return value ? value.split("\n") : [];
}

function nulRecords(value) {
  return value ? value.slice(0, -1).split("\0") : [];
}

function semanticVersion(label) {
  const match = semanticTag.exec(label);
  const prerelease = match?.[2]?.slice(1).split(".") ?? [];
  if (prerelease.some((field) => /^0\d+$/.test(field))) return null;
  return match;
}

function releaseTags(root, source) {
  const ancestry = git(
    root,
    "for-each-ref",
    `--merged=${source}`,
    "--format=%(refname)",
    "refs/tags",
  );
  return lines(ancestry).flatMap((ref) => {
    const label = ref.slice("refs/tags/".length);
    const match = semanticVersion(label);
    if (!match && !/^v\d+\.\d+-legacy$/.test(label)) return [];
    let channel = "legacy";
    if (match) channel = match[2] ? "prerelease" : "stable";
    return [
      {
        ...resolveRevision(root, ref),
        version: match ? match[0].replace(/^v/, "") : label,
        channel,
        provenance: "local-git",
      },
    ];
  });
}

function candidateFrontier(root, source, channel, tags) {
  const relevant = tags.filter((tag) => tag.channel === channel && tag.sha !== source);
  const commits = [...new Set(relevant.map(({ sha }) => sha))];
  if (!commits.length) return [];
  const frontier = new Set(lines(git(root, "merge-base", "--independent", ...commits)));
  const unique = new Map();
  for (const tag of relevant.filter(({ sha }) => frontier.has(sha))) {
    // v-prefixed and unprefixed spellings can refer to the same exact release identity.
    const key = `${tag.sha} ${tag.version}`;
    if (!unique.has(key) || tag.ref.startsWith("refs/tags/v")) unique.set(key, tag);
  }
  return [...unique.values()];
}

function comparisonBase(root, request, source, target) {
  const candidates = releaseTags(root, source.sha);
  const resolved = (baseline, reason) => ({
    baseline,
    baselineResolution: { state: "resolved", reason, candidates },
  });
  if (request.baselineRef !== undefined) {
    const baseline = resolveRevision(root, request.baselineRef);
    demand(
      git(root, "merge-base", baseline.sha, source.sha) === baseline.sha,
      "The selected release baseline must be an ancestor of the candidate revision",
    );
    return resolved({ ...baseline, basis: "explicit" }, "explicit");
  }
  if (request.baselineMode === "initial") {
    return resolved({ sha: null, basis: "initial" }, "explicit-initial-release");
  }
  const eligible = candidateFrontier(
    root,
    source.sha,
    request.releaseChannel ?? "stable",
    candidates,
  );
  if (eligible.length === 1) {
    const [{ ref, sha }] = eligible;
    return resolved({ ref, sha, basis: "local-tag" }, "unique-ancestral-local-tag");
  }

  let bases = [];
  try {
    bases = lines(git(root, "merge-base", "--all", source.sha, target.sha));
  } catch (error) {
    // Git reports unrelated histories with no merge base. With no trustworthy comparison
    // leave the provisional inventory empty until the caller selects a baseline.
    if (!error.message.startsWith("Git inspection failed: merge-base")) throw error;
  }
  return {
    baseline:
      bases.length === 1
        ? { sha: bases[0], basis: "merge-base" }
        : { sha: null, basis: "unresolved" },
    baselineResolution: {
      state: "needs-input",
      reason: eligible.length > 1 ? "ambiguous-local-tags" : "missing-local-tag",
      candidates,
    },
  };
}

function changedFiles(root, baseline, candidate) {
  if (baseline.basis === "unresolved") return [];
  if (baseline.basis === "initial") {
    return nulRecords(git(root, "ls-tree", "-r", "--name-only", "-z", candidate)).map((path) => ({
      status: "A",
      path,
    }));
  }
  const result = git(
    root,
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
    "--name-status",
    "-z",
    baseline.sha,
    candidate,
    "--",
  );
  const tokens = nulRecords(result);
  const files = [];
  for (let index = 0; index < tokens.length; index += 2) {
    files.push({ status: tokens[index], path: tokens[index + 1] });
  }
  return files;
}

function workingTreeChanges(root) {
  const output = git(
    root,
    "status",
    "--porcelain=v2",
    "-z",
    "--untracked-files=all",
    "--no-renames",
  );
  const staged = [];
  const unstaged = [];
  const untracked = [];
  for (const record of nulRecords(output)) {
    const [kind, status] = record.split(" ");
    if (kind === "?") {
      untracked.push(record.slice(2));
      continue;
    }
    demand(kind === "1" || kind === "u", "Unexpected Git working tree status record");
    const path = record
      .split(" ")
      .slice(kind === "u" ? 10 : 8)
      .join(" ");
    if (status[0] !== ".") staged.push(path);
    if (status[1] !== ".") unstaged.push(path);
  }
  return { staged, unstaged, untracked };
}

export function componentForPath(path) {
  const [area, packageName] = path.split("/");
  if ((area === "apps" || area === "packages") && packageName) return `${area}/${packageName}`;
  return packageName ? area : "repository";
}

function manifests(root, revision) {
  if (!revision) return [];
  const paths = nulRecords(
    git(
      root,
      "ls-tree",
      "-r",
      "--name-only",
      "-z",
      revision,
      "--",
      "package.json",
      "apps",
      "packages",
    ),
  ).filter((path) => workspaceManifest.test(path));
  return paths.map((path) => {
    const manifest = JSON.parse(git(root, "show", `${revision}:${path}`));
    demand(typeof manifest.name === "string", "A workspace manifest is missing its package name");
    return { path, component: componentForPath(path), manifest };
  });
}

function declaredDependencies(manifest) {
  return Object.assign(
    {},
    manifest.dependencies,
    manifest.optionalDependencies,
    manifest.peerDependencies,
    manifest.devDependencies,
  );
}

function changedDependencies(previous, current) {
  const changes = [];
  for (const name of new Set([...Object.keys(previous), ...Object.keys(current)])) {
    if (previous[name] === current[name]) continue;
    let change = "changed";
    if (!Object.hasOwn(previous, name)) change = "added";
    else if (!Object.hasOwn(current, name)) change = "removed";
    changes.push({ name, change });
  }
  return changes;
}

export function expandImpactedComponents(components, packages) {
  const impacted = new Set(
    components.filter((area) => area.startsWith("apps/") || area.startsWith("packages/")),
  );
  // Set iteration includes newly discovered dependents and therefore follows transitive edges.
  for (const changed of impacted) {
    const providers = packages
      .filter(({ component: area }) => area === changed)
      .map(({ name }) => name);
    for (const entry of packages) {
      if (
        providers.some((name) => (entry.affectedDependencies ?? entry.dependencies).includes(name))
      )
        impacted.add(entry.component);
    }
  }
  return [...impacted].sort();
}

function workspaceFacts(root, baseline, candidate, components) {
  const before = manifests(root, baseline);
  const after = manifests(root, candidate);
  const names = new Set([...before, ...after].map(({ manifest }) => manifest.name));
  const workspace = [...names].map((name) => {
    const earlier = before.find((item) => item.manifest.name === name);
    const current = after.find((item) => item.manifest.name === name);
    const { component: area, path, manifest } = current ?? earlier;
    const previousDeclarations = declaredDependencies(earlier?.manifest ?? {});
    const currentDeclarations = declaredDependencies(current?.manifest ?? {});
    const previousDependencies = Object.keys(previousDeclarations);
    const currentDependencies = Object.keys(currentDeclarations);
    return {
      name,
      path,
      component: area,
      private: manifest.private === true,
      baseline: earlier?.manifest.version ?? null,
      current: current?.manifest.version ?? null,
      dependencies: currentDependencies.filter((dependency) => names.has(dependency)).sort(),
      affectedDependencies: [...new Set([...previousDependencies, ...currentDependencies])].filter(
        (dependency) => names.has(dependency),
      ),
      dependencyChanges: changedDependencies(previousDeclarations, currentDeclarations),
    };
  });

  return {
    versions: {
      policy:
        after.length && after.every(({ manifest }) => manifest.private === true)
          ? "private-coordinated"
          : "review-required",
      packageManager:
        after.find(({ path }) => path === "package.json")?.manifest.packageManager ?? null,
      packages: workspace.map(
        ({ name, path, private: isPrivate, baseline: oldVersion, current }) => ({
          name,
          path,
          private: isPrivate,
          baseline: oldVersion,
          current,
        }),
      ),
    },
    workspace: {
      packages: workspace.map(
        ({ name, path, component: area, dependencies, affectedDependencies }) => ({
          name,
          path,
          component: area,
          dependencies,
          affectedDependencies,
        }),
      ),
      impactedComponents: expandImpactedComponents(components, workspace),
      dependencyChanges: workspace
        .filter(({ dependencyChanges }) => dependencyChanges.length)
        .map(({ component: area, dependencyChanges }) => ({
          component: area,
          changes: dependencyChanges,
        })),
    },
  };
}

const classification = {
  source: /^(?:apps|packages)\//,
  "public-contract":
    /^(?:packages\/contracts\/|apps\/api\/.*(?:controller|routes?)\.[cm]?[jt]sx?$)/,
  database: /^(?:packages\/db\/|infra\/sql\/)/,
  dependency: /(?:^|\/)(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/,
  configuration: /(?:^|\/)(?:[^/]*\.config\.[cm]?[jt]s|[^/]*config\.json|\.env[^/]*)$/,
  infrastructure: /^infra\/|(?:^|\/)Dockerfile(?:\..*)?$/,
  documentation: /^(?:docs|spec|specs)\/|\.md$/,
  ci: /^\.github\/(?:workflows|actions)\//,
};

const discoveryFields = new Set([
  "sourceRef",
  "targetRef",
  "baselineRef",
  "baselineMode",
  "releaseChannel",
  "simulation",
]);

function validateRequest(request) {
  demand(
    request &&
      typeof request === "object" &&
      !Array.isArray(request) &&
      Object.keys(request).every((key) => discoveryFields.has(key)),
    "Unknown scope discovery input field",
  );
  demand(
    request.simulation === undefined || typeof request.simulation === "boolean",
    "The scope simulation flag must be a boolean",
  );
  demand(
    request.releaseChannel === undefined ||
      ["stable", "prerelease"].includes(request.releaseChannel),
    "Release channel must be stable or prerelease",
  );
  demand(
    request.baselineMode === undefined || ["auto", "initial"].includes(request.baselineMode),
    "Baseline mode must be auto or initial",
  );
  demand(
    !(request.baselineRef !== undefined && request.baselineMode === "initial"),
    "Select either an explicit baseline revision or an initial release",
  );
}

export function discoverReleasePins(root, request) {
  validateRequest(request);
  const source = resolveRevision(
    root,
    request.sourceRef === undefined ? "HEAD" : request.sourceRef,
  );
  const target = resolveRevision(root, request.targetRef);
  const { baseline, baselineResolution } = comparisonBase(root, request, source, target);
  const scopeFingerprint = sha256(
    canonical({
      source,
      target,
      baseline,
      releaseBaselineState: baselineResolution.state,
    }),
  );
  return { source, target, baseline, baselineResolution, scopeFingerprint };
}

export function discoverReleaseScope(root, request) {
  const repository = inspectRepository(root, request?.simulation === true);
  const pins = discoverReleasePins(root, request);
  const { source, target, baseline } = pins;
  const [behind, ahead] = git(
    root,
    "rev-list",
    "--left-right",
    "--count",
    `${target.sha}...${source.sha}`,
  )
    .split(/\s+/)
    .map(Number);
  const historyRange = baseline.sha ? `${baseline.sha}..${source.sha}` : source.sha;
  const commits =
    baseline.basis === "unresolved"
      ? []
      : lines(git(root, "rev-list", "--topo-order", historyRange));
  const files = changedFiles(root, baseline, source.sha);
  const components = [...new Set(files.map(({ path }) => componentForPath(path)))].sort();
  const facts = {
    ...pins,
    repositoryIdentity: repository.identity,
    refProvenance: {
      mode: "local-git",
      verifiedRemote: false,
      publishedVersion: "unverified",
      deployedVersion: "unverified",
    },
    checkout: {
      head: repository.head,
      branch: repository.branch,
      clean: repository.clean,
      linked: repository.linked,
    },
    workingTree: workingTreeChanges(root),
    divergence: { ahead, behind },
    commits,
    files,
    components,
    changeKinds: Object.fromEntries(
      Object.entries(classification).map(([kind, pattern]) => [
        kind,
        files.map(({ path }) => path).filter((path) => pattern.test(path)),
      ]),
    ),
    ...workspaceFacts(root, baseline.sha, source.sha, components),
  };
  safeText(facts);
  return facts;
}
