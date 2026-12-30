import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { sha256, demand } from "./values.mjs";

const remote = "lukas-zech-software/everlast-lm";
const gitEnvironment = {
  ...Object.fromEntries(
    ["PATH", "SystemRoot", "TMPDIR", "TMP", "TEMP"]
      .filter((key) => process.env[key])
      .map((key) => [key, process.env[key]]),
  ),
  GIT_NO_LAZY_FETCH: "1",
};
export function git(root, ...args) {
  const result = spawnSync(
    "git",
    [
      "--no-optional-locks",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    { cwd: root, env: gitEnvironment, encoding: "utf8", timeout: 15_000 },
  );
  demand(result.status === 0, `Git inspection failed: ${args[0]}`);
  return result.stdout.trim();
}

function executable(name) {
  const found = (process.env.PATH ?? "")
    .split(delimiter)
    .filter(Boolean)
    .map((directory) => resolve(directory, name))
    .find((file) => {
      try {
        accessSync(file, constants.X_OK);
        return statSync(file).isFile();
      } catch {
        return false;
      }
    });
  return found ? realpathSync(found) : null;
}

export function inspectRepository(root, simulation = false) {
  demand(
    realpathSync(root) === realpathSync(git(root, "rev-parse", "--show-toplevel")),
    "Run from the root of the managed Git worktree",
  );
  const commonDirectory = realpathSync(
    git(root, "rev-parse", "--path-format=absolute", "--git-common-dir"),
  );
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const origin = git(root, "config", "--get", "remote.origin.url");
  const originMatches = new RegExp(
    `^(?:https://github\\.com/|git@github\\.com:|ssh://git@github\\.com/)${remote}(?:\\.git)?$`,
  ).test(origin);
  demand(
    simulation || (manifest.name === "everlast-lm" && originMatches),
    "Real runs require the Everlast LM repository and canonical origin",
  );
  const branch = git(root, "rev-parse", "--abbrev-ref", "HEAD");
  const gitDirectory = git(root, "rev-parse", "--absolute-git-dir");
  return {
    branch,
    head: git(root, "rev-parse", "HEAD"),
    identity: sha256(`${commonDirectory}\n${origin}`),
    environment: sha256(
      JSON.stringify({
        execPath: realpathSync(process.execPath),
        node: process.version,
        pnpm: executable("pnpm"),
        git: executable("git"),
        platform: process.platform,
        arch: process.arch,
        pnpmVersion: manifest.packageManager,
      }),
    ),
    commonDirectory,
    linked: realpathSync(gitDirectory) !== commonDirectory,
    clean: git(root, "status", "--porcelain=v1", "--untracked-files=all") === "",
  };
}

function noParameters(parameters) {
  demand(Object.keys(parameters).length === 0, "This adapter takes no parameters");
}

const localStages = ["preparation", "execution", "validation"];
const pnpmEnvironment = {
  COREPACK_ENABLE_NETWORK: "0",
  COREPACK_ENABLE_AUTO_PIN: "0",
  npm_config_offline: "true",
  npm_config_manage_package_manager_versions: "false",
};

function workspaceLockMatches(root) {
  const virtual = join(root, "node_modules/.pnpm/lock.yaml");
  const lock = join(root, "pnpm-lock.yaml");
  if (!existsSync(virtual) || !existsSync(lock)) return false;
  // pnpm 12 writes launcher metadata as a separate document in the root lock.
  const workspace = readFileSync(lock, "utf8").split(/^---$/m).at(-1).trim();
  return workspace === readFileSync(virtual, "utf8").trim();
}

export function createAdapters(command = spawnSync) {
  function local(script, args, timeoutMs = 300_000) {
    return {
      effect: "reversible-local",
      phases: localStages,
      targets: ["local"],
      idempotent: true,
      timeoutMs,
      resources: { read: [], write: ["workspace"] },
      checkParameters: noParameters,
      run({ root }) {
        // Use fixed commands and a small environment. Never persist output that might contain credentials.
        const env = {
          ...gitEnvironment,
          CI: "true",
          NODE_ENV: "test",
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
          ...pnpmEnvironment,
        };
        const result = command(script, args, {
          cwd: root,
          timeout: timeoutMs,
          env,
          stdio: "ignore",
        });
        return {
          passed: result.status === 0,
          exitCode: result.status,
          signal: result.signal ?? null,
        };
      },
    };
  }
  function manual(effect, targets, write, phases = ["execution"]) {
    return {
      effect,
      phases,
      targets,
      manual: true,
      idempotent: false,
      timeoutMs: null,
      resources: { read: [], write },
      checkParameters(parameters) {
        demand(
          Object.keys(parameters).length === 1 &&
            typeof parameters.subject === "string" &&
            /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/.test(parameters.subject),
          "A single exact subject identifier is required",
        );
      },
    };
  }
  const commands = {
    "check-specs": ["node", ["scripts/check-spec-integrity.mjs"]],
    "check-kpi": ["node", ["scripts/check-kpi-sanity.mjs"]],
    lint: ["pnpm", ["lint"]],
    typecheck: ["pnpm", ["typecheck"]],
    "type-proofs": ["pnpm", ["type-proofs"]],
    build: ["pnpm", ["build"]],
    unit: ["pnpm", ["test:unit"]],
    "unit-full": ["pnpm", ["test:unit-full"]],
    web: ["pnpm", ["test:web"]],
    scripts: ["pnpm", ["test:scripts"]],
    contract: ["pnpm", ["test:contract"]],
    "api-build": ["pnpm", ["--filter", "@everlast-lm/api", "build"]],
    "telemetry-registry": ["pnpm", ["telemetry:check"]],
  };
  return {
    ...Object.fromEntries(
      Object.entries(commands).map(([id, [commandName, args]]) => [id, local(commandName, args)]),
    ),
    toolchain: {
      effect: "read-only",
      phases: localStages,
      targets: ["local"],
      idempotent: true,
      timeoutMs: 15_000,
      resources: { read: ["workspace"], write: [] },
      checkParameters: noParameters,
      run({ root }) {
        const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
        const pnpm = executable("pnpm");
        const result =
          pnpm &&
          command(pnpm, ["--version"], {
            cwd: root,
            env: { ...gitEnvironment, ...pnpmEnvironment },
            timeout: 15_000,
            encoding: "utf8",
          });
        const version = result?.status === 0 ? result.stdout.trim() : null;
        const versionMatches = version !== null && manifest.packageManager === `pnpm@${version}`;
        const lockMatches = workspaceLockMatches(root);
        return {
          passed: process.versions.node.startsWith("26.") && versionMatches && lockMatches,
          nodeMajor: Number(process.versions.node.split(".")[0]),
          pnpmAvailable: Boolean(pnpm),
          versionMatches,
          lockMatches,
        };
      },
    },
    "ci-evidence": manual("read-only", ["github"], [], ["preparation", "execution", "validation"]),
    "local-gate": manual("reversible-local", ["local"], ["workspace"], localStages),
    "github-cutover": manual("external-write", ["github"], ["git/refs"]),
    "image-publication": manual("external-write", ["dev"], ["registry"]),
    "cloud-rollout": manual("external-write", ["dev"], ["cloud"]),
    "cloud-verification": manual("read-only", ["dev", "staging", "prod"], [], localStages),
    "live-judged-eval": manual("external-write", ["dev"], ["cloud"]),
    "database-migration": manual("external-write", ["dev"], ["database"]),
    "dev-database-reset": manual("destructive", ["dev"], ["database"]),
    "cloud-rollback": manual("destructive", ["dev"], ["cloud", "database"]),
  };
}

export const requiredProjectChecks = {
  "github-cutover": ["candidate-ci"],
  "image-publication": ["protected-environment"],
  "cloud-rollout": ["protected-environment", "reviewed-infra-plan"],
  "database-migration": ["protected-environment", "backup-restore", "writer-fence"],
  "dev-database-reset": ["protected-environment", "backup-restore", "writer-fence"],
  "live-judged-eval": ["protected-environment", "release-budget"],
  "cloud-rollback": ["protected-environment", "backup-restore"],
};

export const adapters = createAdapters();
