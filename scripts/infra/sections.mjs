/**
 * The sections of `infra:status`. Each one reads the state and the KPIs of one kind of resource and returns
 * `{ title, columns, rows, notes }`. A cell is a text or `{ text, level }` with the level good, warn or bad.
 */
import { listAll, REGION } from "./gcp.mjs";

const TASKS_REGION = "europe-west1";
const DAY_MS = 86_400_000;
const NONE = "–";

const shortName = (name) => name.split("/").at(-1);
const appName = (name, env) => shortName(name).replace(`everlast-${env}-`, "");
const count = (value) => Math.round(value).toLocaleString("en-US");
const good = (text) => ({ text, level: "good" });
const warn = (text) => ({ text, level: "warn" });
const bad = (text) => ({ text, level: "bad" });

function graded(value, text, warnAt, badAt) {
  if (value >= badAt) {
    return bad(text);
  }
  return value >= warnAt ? warn(text) : text;
}

/** A share between 0 and 1, yellow from 70 % and red from 90 %. */
const load = (share) =>
  share === undefined || share === null
    ? NONE
    : graded(share, `${(share * 100).toFixed(0)}%`, 0.7, 0.9);

/** Failed requests, yellow from 1 % and red from 5 %. */
export function errorRate(errors, total) {
  if (!total) {
    return NONE;
  }
  return graded(errors / total, `${((errors / total) * 100).toFixed(1)}%`, 0.01, 0.05);
}

export function duration(ms) {
  if (ms === undefined) {
    return NONE;
  }
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export function bytes(value) {
  if (value === undefined) {
    return NONE;
  }
  const units = ["B", "KB", "MB", "GB", "TB"];
  const unit = Math.min(Math.floor(Math.log10(Math.max(value, 1)) / 3), units.length - 1);
  return `${(value / 1000 ** unit).toFixed(unit ? 1 : 0)} ${units[unit]}`;
}

const byName = (rows) => new Map(rows.map((row) => [row.labels[0], row]));
const sum = (rows, name, matches = () => true) =>
  rows
    .filter(({ labels }) => labels[0] === name && matches(labels[1]))
    .reduce((total, { value }) => total + value, 0);

function readiness(condition) {
  if (condition?.state === "CONDITION_SUCCEEDED") {
    return good("READY");
  }
  return bad(condition?.state?.replace("CONDITION_", "") ?? "UNKNOWN");
}

export async function cloudRunServices({ request, metrics, projectId, env }) {
  const metric = (type) =>
    `metric.type="run.googleapis.com/${type}" AND resource.type="cloud_run_revision" ` +
    `AND resource.labels.service_name=starts_with("everlast-${env}-")`;
  const service = "resource.label.service_name";
  const [services, requests, latency, instances, cpu, memory] = await Promise.all([
    listAll(
      request,
      `https://run.googleapis.com/v2/projects/${projectId}/locations/${REGION}/services`,
      "services",
    ),
    metrics.total(metric("request_count"), [service, "metric.label.response_code_class"]),
    metrics.p95(metric("request_latencies"), [service]),
    metrics.gauge(metric("container/instance_count"), [service]),
    metrics.p95(metric("container/cpu/utilizations"), [service]),
    metrics.p95(metric("container/memory/utilizations"), [service]),
  ]);
  const [latencies, running, cpus, memories] = [latency, instances, cpu, memory].map(byName);
  const rows = services
    .filter(({ name }) => shortName(name).startsWith(`everlast-${env}-`))
    .map((item) => {
      const name = shortName(item.name);
      const total = sum(requests, name);
      const min = Math.max(
        item.scaling?.minInstanceCount ?? 0,
        item.template?.scaling?.minInstanceCount ?? 0,
      );
      const max = Math.min(
        item.scaling?.maxInstanceCount || Infinity,
        item.template?.scaling?.maxInstanceCount || Infinity,
      );
      return [
        appName(name, env),
        readiness(item.terminalCondition),
        count(running.get(name)?.now ?? 0),
        `${min}–${Number.isFinite(max) ? max : "?"}`,
        count(total),
        errorRate(
          sum(requests, name, (code) => code === "5xx"),
          total,
        ),
        count(sum(requests, name, (code) => code === "4xx")),
        duration(latencies.get(name)?.value),
        load(cpus.get(name)?.value),
        load(memories.get(name)?.value),
      ];
    })
    .toSorted(([a], [b]) => a.localeCompare(b));
  return {
    title: "Cloud Run services",
    columns: [
      "Service",
      "State",
      "Instances",
      "Min–max",
      "Requests",
      "5xx rate",
      "4xx",
      "Latency P95",
      "CPU P95",
      "Memory P95",
    ],
    rows,
  };
}

export async function cloudRunJobs({ request, metrics, projectId, env }) {
  const metric = (type) =>
    `metric.type="run.googleapis.com/job/${type}" AND resource.type="cloud_run_job" ` +
    `AND resource.labels.job_name=starts_with("everlast-${env}-")`;
  const job = "resource.label.job_name";
  const [jobs, completed, running] = await Promise.all([
    listAll(
      request,
      `https://run.googleapis.com/v2/projects/${projectId}/locations/${REGION}/jobs`,
      "jobs",
    ),
    metrics.total(metric("completed_execution_count"), [job, "metric.label.result"]),
    metrics.gauge(metric("running_executions"), [job]),
  ]);
  const active = byName(running);
  const rows = jobs
    .filter(({ name }) => shortName(name).startsWith(`everlast-${env}-`))
    .map((item) => {
      const name = shortName(item.name);
      const failed = sum(completed, name, (result) => result !== "succeeded");
      return [
        appName(name, env),
        readiness(item.terminalCondition),
        count(active.get(name)?.now ?? 0),
        count(sum(completed, name, (result) => result === "succeeded")),
        failed ? bad(count(failed)) : "0",
        item.latestCreatedExecution?.createTime ?? "never",
      ];
    });
  return {
    title: "Cloud Run jobs",
    columns: ["Job", "State", "Running", "Succeeded", "Failed", "Last execution"],
    rows,
  };
}

function databaseState({ state, settings }) {
  if (settings?.activationPolicy === "NEVER") {
    return warn("PAUSED");
  }
  return state === "RUNNABLE" ? good("RUNNING") : bad(state ?? "UNKNOWN");
}

const nowAndPeak = (row, format) => [
  row && row.now !== null ? format(row.now) : NONE,
  row ? format(row.peak) : NONE,
];

export async function cloudSql({ request, metrics, projectId, env }) {
  const metric = (type) =>
    `metric.type="cloudsql.googleapis.com/database/${type}" AND resource.type="cloudsql_database" ` +
    `AND resource.labels.database_id=starts_with("${projectId}:everlast-${env}-")`;
  const database = ["resource.label.database_id"];
  const [instances, cpu, memory, disk, connections, transactions, deadlocks] = await Promise.all([
    listAll(request, `https://sqladmin.googleapis.com/v1/projects/${projectId}/instances`, "items"),
    metrics.gauge(metric("cpu/utilization"), database),
    metrics.gauge(metric("memory/utilization"), database),
    metrics.gauge(metric("disk/utilization"), database),
    metrics.gauge(metric("postgresql/num_backends"), database),
    metrics.total(metric("postgresql/transaction_count"), database),
    metrics.total(metric("postgresql/deadlock_count"), database),
  ]);
  const [cpus, memories, disks, backends] = [cpu, memory, disk, connections].map(byName);
  const found = instances.filter(({ name }) => name.startsWith(`everlast-${env}-`));
  const rows = found.flatMap((item) => {
    const id = `${projectId}:${item.name}`;
    const limit = Number(
      item.settings?.databaseFlags?.find(({ name }) => name === "max_connections")?.value,
    );
    const connectionLoad = (value) =>
      limit ? graded(value / limit, `${count(value)}/${limit}`, 0.7, 0.9) : count(value);
    const deadlockCount = sum(deadlocks, id);
    const metricRows = [
      ["CPU", ...nowAndPeak(cpus.get(id), load)],
      ["Memory", ...nowAndPeak(memories.get(id), load)],
      [`Disk (${item.settings?.dataDiskSizeGb} GB)`, ...nowAndPeak(disks.get(id), load)],
      ["Connections", ...nowAndPeak(backends.get(id), connectionLoad)],
      ["Transactions", count(sum(transactions, id)), ""],
      ["Deadlocks", deadlockCount ? bad(count(deadlockCount)) : "0", ""],
    ];
    return metricRows.map((row, index) =>
      index
        ? ["", "", "", ...row]
        : [item.name, databaseState(item), item.settings?.tier ?? "", ...row],
    );
  });
  return {
    title: "Cloud SQL",
    columns: ["Instance", "State", "Tier", "KPI", "Now / total", "Peak"],
    rows,
  };
}

export async function cloudTasks({ request, metrics, projectId, env }) {
  const metric = (type) =>
    `metric.type="cloudtasks.googleapis.com/queue/${type}" AND resource.type="cloud_tasks_queue" ` +
    `AND resource.labels.queue_id=starts_with("everlast-${env}-")`;
  const queue = "resource.label.queue_id";
  const [queues, depth, attempts] = await Promise.all([
    listAll(
      request,
      `https://cloudtasks.googleapis.com/v2/projects/${projectId}/locations/${TASKS_REGION}/queues`,
      "queues",
    ),
    metrics.gauge(metric("depth"), [queue]),
    metrics.total(metric("task_attempt_count"), [queue, "metric.label.response_code"]),
  ]);
  const depths = byName(depth);
  const rows = queues
    .filter(({ name }) => shortName(name).startsWith(`everlast-${env}-`))
    .map((item) => {
      const name = shortName(item.name);
      const total = sum(attempts, name);
      const failed = sum(attempts, name, (code) => !/^(ok|2\d\d)$/i.test(code));
      return [
        appName(name, env),
        item.state === "RUNNING" ? good(item.state) : warn(item.state),
        ...nowAndPeak(depths.get(name), count),
        count(total),
        errorRate(failed, total),
      ];
    });
  return {
    title: "Cloud Tasks queues",
    columns: ["Queue", "State", "Waiting", "Peak", "Attempts", "Failure rate"],
    rows,
  };
}

export async function vertexAi({ metrics }) {
  const metric = (type) =>
    `metric.type="aiplatform.googleapis.com/publisher/online_serving/${type}" ` +
    `AND resource.type="aiplatform.googleapis.com/PublisherModel"`;
  const model = "resource.label.model_user_id";
  const [calls, latency, tokens] = await Promise.all([
    metrics.total(metric("model_invocation_count"), [model, "metric.label.response_code"]),
    metrics.p95(`${metric("model_invocation_latencies")} AND metric.labels.latency_type="total"`, [
      model,
    ]),
    metrics.total(metric("token_count"), [model, "metric.label.type"]),
  ]);
  const latencies = byName(latency);
  const names = [...new Set(calls.map(({ labels }) => labels[0]))].toSorted();
  const rows = names
    .filter((name) => sum(calls, name) > 0)
    .map((name) => {
      const total = sum(calls, name);
      return [
        name,
        count(total),
        errorRate(
          sum(calls, name, (code) => !code.startsWith("2")),
          total,
        ),
        count(sum(calls, name, (code) => code === "429")),
        duration(latencies.get(name)?.value),
        count(sum(tokens, name, (type) => type === "input")),
        count(sum(tokens, name, (type) => type === "output")),
      ];
    });
  return {
    title: "Vertex AI models (whole project, all environments)",
    columns: [
      "Model",
      "Calls",
      "Error rate",
      "429",
      "Latency P95",
      "Input tokens",
      "Output tokens",
    ],
    rows,
    empty: "No model calls in this period.",
  };
}

export async function cloudStorage({ request, metrics, projectId, env }) {
  const [buckets, sizes] = await Promise.all([
    listAll(request, "https://storage.googleapis.com/storage/v1/b", "items", {
      project: projectId,
    }),
    // Measured about once a day.
    metrics.gauge(
      'metric.type="storage.googleapis.com/storage/v2/total_bytes" AND resource.type="gcs_bucket"',
      ["resource.label.bucket_name"],
      { windowMs: 2 * DAY_MS, currentMs: 2 * DAY_MS },
    ),
  ]);
  const size = byName(sizes);
  const rows = buckets
    .filter(
      ({ name }) => name.includes(`everlast-${env}-`) || name === `everlast-lm-${env}-tfstate`,
    )
    .map((item) => [
      item.name,
      item.location.toLowerCase(),
      bytes(size.get(item.name)?.now ?? undefined),
      item.versioning?.enabled ? "on" : "off",
      item.iamConfiguration?.publicAccessPrevention === "enforced"
        ? good("blocked")
        : warn("not enforced"),
    ]);
  return {
    title: "Cloud Storage",
    columns: ["Bucket", "Location", "Size (daily)", "Versioning", "Public access"],
    rows,
  };
}

export async function otherResources({ request, projectId, env }) {
  const [secrets, repositories, processors] = await Promise.all([
    listAll(
      request,
      `https://secretmanager.googleapis.com/v1/projects/${projectId}/secrets`,
      "secrets",
    ),
    listAll(
      request,
      `https://artifactregistry.googleapis.com/v1/projects/${projectId}/locations/${REGION}/repositories`,
      "repositories",
    ),
    listAll(
      request,
      `https://eu-documentai.googleapis.com/v1/projects/${projectId}/locations/eu/processors`,
      "processors",
    ),
  ]);
  const ours = (name) => name.startsWith(`everlast-${env}-`);
  const rows = [
    ...secrets
      .filter(({ name }) => ours(shortName(name)))
      .map(({ name, replication }) => [
        "Secret",
        shortName(name),
        replication?.userManaged?.replicas?.map(({ location }) => location).join(", ") ??
          "automatic",
      ]),
    ...repositories
      .filter(({ name }) => ours(shortName(name)))
      .map(({ name, sizeBytes = 0 }) => [
        "Artifact Registry",
        shortName(name),
        bytes(Number(sizeBytes)),
      ]),
    ...processors
      .filter(({ displayName }) => ours(displayName))
      .map(({ displayName, state }) => [
        "Document AI",
        displayName,
        state === "ENABLED" ? good(state) : warn(state),
      ]),
  ];
  return { title: "Other resources", columns: ["Kind", "Name", "Details"], rows };
}

export const SECTIONS = [
  ["Cloud Run services", cloudRunServices],
  ["Cloud Run jobs", cloudRunJobs],
  ["Cloud SQL", cloudSql],
  ["Cloud Tasks queues", cloudTasks],
  ["Vertex AI models", vertexAi],
  ["Cloud Storage", cloudStorage],
  ["Other resources", otherResources],
];
