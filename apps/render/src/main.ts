import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createObjectStorage, type ObjectStorage } from "@everlast-lm/cloud";

/**
 * everlast-render (Cloud Run Job; FR-SI-01, NFR-SEC-01/02, D3, specs/009 T013). One execution converts exactly one
 * private object: DOCX/PPTX → PDF with LibreOffice (Office normalization) or audio → mono 16 kHz FLAC with ffmpeg
 * (speech preprocessing). Inputs and outputs are private Cloud Storage objects inside one source namespace; the job
 * receives object references and an operation ID only, never credentials, URLs or shell text. Processes run with
 * execFile (no shell), fixed file names, an isolated LibreOffice profile with macros and linked content disabled,
 * ffmpeg restricted to the local file protocol, and hard timeouts.
 *
 * Security review 2026-10-23: OOXML inputs are sanitized before LibreOffice sees them (external relationships,
 * OLE/ActiveX/DDE/field-include instructions, macro and external-link parts removed), links are never updated,
 * ffmpeg uses a forced demuxer per allowed audio type (no playlist/concat indirection), and the job's egress is an
 * isolated VPC without NAT (Private Google Access only; infra/modules/compute).
 */

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const SOURCE_OBJECT = new RegExp(
  `^notebooks/(${UUID})/(sources|studio)/(${UUID})/[A-Za-z0-9._/-]{1,200}$`,
);
const OFFICE_FORMATS = ["docx", "pptx"] as const;
export type OfficeFormat = (typeof OFFICE_FORMATS)[number];
/** Allowed audio inputs and the ffmpeg demuxer forced for each. */
export const AUDIO_DEMUXERS = { mp3: "mp3", wav: "wav", m4a: "mov" } as const;
export type AudioFormat = keyof typeof AUDIO_DEMUXERS;

export const RENDER_TIMEOUTS_MS = { office: 180_000, audio: 300_000 } as const;
const MAX_OUTPUT_BYTES = 200_000_000;

export interface RenderRequest {
  command: "office-to-pdf" | "audio-to-flac";
  inputObject: string;
  inputGeneration: string;
  outputObject: string;
  inputFormat: OfficeFormat | AudioFormat;
  operationId: string;
}

function sourceNamespace(object: string): string {
  if (object.includes("..") || object.includes("//"))
    throw new Error("Render object reference is not a private source object");
  const m = SOURCE_OBJECT.exec(object);
  if (!m) throw new Error("Render object reference is not a private source object");
  return `${m[1]}/${m[2]}/${m[3]}`;
}

/** Validates the job's environment overrides; anything outside the allowlist aborts the execution. */
export function parseRenderRequest(env: Record<string, string | undefined>): RenderRequest {
  const command = env.RENDER_COMMAND;
  if (command !== "office-to-pdf" && command !== "audio-to-flac")
    throw new Error("Unsupported render command");
  const operationId = env.RENDER_OPERATION_ID ?? "";
  if (!new RegExp(`^${UUID}$`).test(operationId))
    throw new Error("RENDER_OPERATION_ID must be a UUID");
  const inputObject = env.RENDER_INPUT_OBJECT ?? "";
  const outputObject = env.RENDER_OUTPUT_OBJECT ?? "";
  if (sourceNamespace(inputObject) !== sourceNamespace(outputObject))
    throw new Error("Render input and output must belong to the same source");
  const inputGeneration = env.RENDER_INPUT_GENERATION ?? "";
  if (!/^\d{1,30}$/.test(inputGeneration))
    throw new Error("RENDER_INPUT_GENERATION must be numeric");
  const format = env.RENDER_INPUT_FORMAT ?? "";
  const allowed: readonly string[] =
    command === "office-to-pdf" ? OFFICE_FORMATS : Object.keys(AUDIO_DEMUXERS);
  if (!allowed.includes(format)) throw new Error("Unsupported input format");
  const inputFormat = format as OfficeFormat | AudioFormat;
  return { command, inputObject, inputGeneration, outputObject, inputFormat, operationId };
}

export interface ProcessCommand {
  file: string;
  args: string[];
  shell: false;
}

/** LibreOffice headless conversion of the fixed `input.<format>` file in an isolated per-job profile. */
export function buildOfficeCommand(workDir: string, format: OfficeFormat): ProcessCommand {
  if (!(OFFICE_FORMATS as readonly string[]).includes(format))
    throw new Error("Unsupported Office format");
  return {
    file: "soffice",
    args: [
      "--headless",
      "--norestore",
      "--nolockcheck",
      "--nodefault",
      "--nologo",
      `-env:UserInstallation=file://${workDir}/profile`,
      "--convert-to",
      "pdf",
      "--outdir",
      `${workDir}/out`,
      `${workDir}/input.${format}`,
    ],
    shell: false,
  };
}

/** ffmpeg preprocessing: local file protocol only and a forced demuxer, so playlists/concat lists are refused. */
export function buildAudioCommand(workDir: string, format: AudioFormat): ProcessCommand {
  if (!Object.hasOwn(AUDIO_DEMUXERS, format)) throw new Error("Unsupported audio format");
  return {
    file: "ffmpeg",
    args: [
      "-nostdin",
      "-hide_banner",
      "-protocol_whitelist",
      "file",
      "-f",
      AUDIO_DEMUXERS[format],
      "-i",
      `${workDir}/input.bin`,
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-c:a",
      "flac",
      "-y",
      `${workDir}/output.flac`,
    ],
    shell: false,
  };
}

/** Isolated profile: highest macro security, macro execution disabled, untrusted/linked content blocked. */
export function libreOfficeProfileXcu(): string {
  const item = (path: string, prop: string, type: string, value: string) =>
    `<item oor:path="${path}"><prop oor:name="${prop}" oor:op="fuse"><value>${value}</value></prop></item>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema">
${item("/org.openoffice.Office.Common/Security/Scripting", "MacroSecurityLevel", "xs:int", "3")}
${item("/org.openoffice.Office.Common/Security/Scripting", "DisableMacrosExecution", "xs:boolean", "true")}
${item("/org.openoffice.Office.Common/Security/Scripting", "BlockUntrustedRefererLinks", "xs:boolean", "true")}
${item("/org.openoffice.Office.Common/Misc", "UseLocking", "xs:boolean", "false")}
${item("/org.openoffice.Office.Writer/Content/Update", "Link", "xs:int", "2")}
${item("/org.openoffice.Office.Calc/Content/Update", "Link", "xs:int", "2")}
${item("/org.openoffice.Office.Common/Security/Scripting", "DisableActiveContent", "xs:boolean", "true")}
</oor:items>
`;
}

export { sanitizeOoxml } from "./sanitize.ts";
import { sanitizeOoxml } from "./sanitize.ts";
import { logFailure } from "@everlast-lm/cloud/log";
import {
  announceContentMode,
  FULL_TELEMETRY_CONTENT,
  setLogProject,
  setProcessTraceparent,
  writeLogEntry,
} from "@everlast-lm/telemetry";

const run = promisify(execFile);

/** Executes one render request end to end (download → convert → upload); throws on any failure. */
export async function executeRender(
  request: RenderRequest,
  storage: ObjectStorage,
): Promise<{ outputObject: string; generation: string; bytes: number }> {
  const workDir = await mkdtemp(join(tmpdir(), "everlast-render-"));
  try {
    const input = await storage.read(request.inputObject, request.inputGeneration);
    let output: Buffer;
    let contentType: string;
    if (request.command === "office-to-pdf") {
      const format = request.inputFormat as OfficeFormat;
      await mkdir(join(workDir, "profile", "user"), { recursive: true });
      await writeFile(
        join(workDir, "profile", "user", "registrymodifications.xcu"),
        libreOfficeProfileXcu(),
      );
      await writeFile(join(workDir, `input.${format}`), sanitizeOoxml(input));
      const cmd = buildOfficeCommand(workDir, format);
      await run(cmd.file, cmd.args, {
        timeout: RENDER_TIMEOUTS_MS.office,
        maxBuffer: 4 * 1024 * 1024,
        shell: cmd.shell,
        env: { HOME: workDir, PATH: process.env.PATH ?? "" },
      });
      output = await readFile(join(workDir, "out", "input.pdf"));
      contentType = "application/pdf";
    } else {
      await writeFile(join(workDir, "input.bin"), input);
      const cmd = buildAudioCommand(workDir, request.inputFormat as AudioFormat);
      await run(cmd.file, cmd.args, {
        timeout: RENDER_TIMEOUTS_MS.audio,
        maxBuffer: 4 * 1024 * 1024,
        shell: cmd.shell,
        env: { PATH: process.env.PATH ?? "" },
      });
      output = await readFile(join(workDir, "output.flac"));
      contentType = "audio/flac";
    }
    if (output.length === 0 || output.length > MAX_OUTPUT_BYTES)
      throw new Error("Render output is empty or exceeds the source byte limit");
    const written = await storage.write(request.outputObject, output, contentType);
    return {
      outputObject: request.outputObject,
      generation: written.generation,
      bytes: written.size,
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

/**
 * Render jobs export no telemetry; their log lines join the originating trace through the `TRACEPARENT` the worker
 * passes (FR-003, FR-006, research R10; [021-observability-telemetry] T035). An absent or invalid value logs without
 * trace fields.
 */
export function configureRenderLogging(env: Record<string, string | undefined>): void {
  setProcessTraceparent(env.TRACEPARENT);
  setLogProject(env.GCP_PROJECT_ID ?? env.GOOGLE_CLOUD_PROJECT);
  announceContentMode(); // DEV-10 (FR-040): start-up warning in the development content mode only
}

type RenderLogRequest = Pick<RenderRequest, "operationId" | "command"> &
  Partial<Pick<RenderRequest, "inputObject" | "outputObject">>;

/** DEV-10 R15: object names in the development content mode only (D29); remove with the deviation. */
function objectFields(request: RenderLogRequest): Record<string, string> {
  if (!FULL_TELEMETRY_CONTENT) return {};
  return {
    ...(request.inputObject === undefined ? {} : { input_object: request.inputObject }),
    ...(request.outputObject === undefined ? {} : { output_object: request.outputObject }),
  };
}

/** Logs a finished execution: identifiers and sizes only, never document content or names (NFR-SEC-01). */
export function logRenderSuccess(request: RenderLogRequest, result: { bytes: number }): void {
  writeLogEntry("INFO", "render finished", {
    ...objectFields(request), // DEV-10 R15
    operation_id: request.operationId,
    command: request.command,
    bytes: result.bytes,
  });
}

/**
 * Logs a failed execution with IDs, exit code and signal only (grill F5, NFR-SEC-01). An execFile error message
 * embeds the converter's stderr, which can carry document metadata and names, so no message is logged.
 */
export function logRenderFailure(request: RenderLogRequest, err: unknown): void {
  const proc = (typeof err === "object" && err !== null ? err : {}) as {
    code?: unknown;
    signal?: unknown;
    killed?: unknown;
  };
  logFailure(
    "render.execution",
    {
      ...objectFields(request), // DEV-10 R15; logFailure adds the converter's stderr in mode full (R9)
      operation_id: request.operationId,
      command: request.command,
      exit_code: typeof proc.code === "number" ? proc.code : null,
      signal: typeof proc.signal === "string" ? proc.signal : null,
      killed: proc.killed === true,
    },
    err,
    "ERROR",
    { messages: "none" },
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  configureRenderLogging(process.env);
  const request = parseRenderRequest(process.env);
  executeRender(request, createObjectStorage(process.env))
    .then((result) => {
      logRenderSuccess(request, result);
    })
    .catch((err: unknown) => {
      logRenderFailure(request, err);
      process.exit(1);
    });
}
