// generated — do not edit. Source: telemetry/registry (Weaver); regenerate with `pnpm telemetry:generate`.
// [021-observability-telemetry] T014, T061 (NFR-OBS-05, FR-027): every attribute, metric and event name the code may
// use.

export const ATTR_CODE_FILE_PATH = "code.file.path";
export const ATTR_CODE_FUNCTION_NAME = "code.function.name";
export const ATTR_CODE_LINE_NUMBER = "code.line.number";
export const ATTR_DB_OPERATION_NAME = "db.operation.name";
export const ATTR_DB_SYSTEM_NAME = "db.system.name";
export const ATTR_DEPLOYMENT_ENVIRONMENT_NAME = "deployment.environment.name";
export const ATTR_ERROR_TYPE = "error.type";
export const ATTR_EVERLAST_ACTION = "everlast.action";
export const ATTR_EVERLAST_FEATURE = "everlast.feature";
export const ATTR_EVERLAST_GCP_OPERATION = "everlast.gcp.operation";
export const ATTR_EVERLAST_JOB_ATTEMPT = "everlast.job.attempt";
export const ATTR_EVERLAST_JOB_KIND = "everlast.job.kind";
export const ATTR_EVERLAST_NOTEBOOK_ID = "everlast.notebook.id";
export const ATTR_EVERLAST_OUTCOME = "everlast.outcome";
export const ATTR_EVERLAST_SOURCE_MEDIA_TYPE = "everlast.source.media_type";
export const ATTR_EVERLAST_STUDIO_ARTIFACT_TYPE = "everlast.studio.artifact_type";
export const ATTR_EVERLAST_TELEMETRY_CONTENT_MODE = "everlast.telemetry.content_mode";
export const ATTR_EVERLAST_TOKEN_KIND = "everlast.token.kind";
export const ATTR_EXCEPTION_STACKTRACE = "exception.stacktrace";
export const ATTR_EXCEPTION_TYPE = "exception.type";
export const ATTR_GCP_CLIENT_SERVICE = "gcp.client.service";
export const ATTR_GEN_AI_AGENT_NAME = "gen_ai.agent.name";
export const ATTR_GEN_AI_CONVERSATION_ID = "gen_ai.conversation.id";
export const ATTR_GEN_AI_INPUT_MESSAGES = "gen_ai.input.messages";
export const ATTR_GEN_AI_OPERATION_NAME = "gen_ai.operation.name";
export const ATTR_GEN_AI_OUTPUT_MESSAGES = "gen_ai.output.messages";
export const ATTR_GEN_AI_PROVIDER_NAME = "gen_ai.provider.name";
export const ATTR_GEN_AI_REQUEST_MODEL = "gen_ai.request.model";
export const ATTR_GEN_AI_RESPONSE_FINISH_REASONS = "gen_ai.response.finish_reasons";
export const ATTR_GEN_AI_RESPONSE_MODEL = "gen_ai.response.model";
export const ATTR_GEN_AI_SYSTEM_INSTRUCTIONS = "gen_ai.system_instructions";
export const ATTR_GEN_AI_TOOL_CALL_ARGUMENTS = "gen_ai.tool.call.arguments";
export const ATTR_GEN_AI_TOOL_CALL_ID = "gen_ai.tool.call.id";
export const ATTR_GEN_AI_TOOL_CALL_RESULT = "gen_ai.tool.call.result";
export const ATTR_GEN_AI_TOOL_DEFINITIONS = "gen_ai.tool.definitions";
export const ATTR_GEN_AI_TOOL_NAME = "gen_ai.tool.name";
export const ATTR_GEN_AI_TOOL_TYPE = "gen_ai.tool.type";
export const ATTR_GEN_AI_USAGE_CACHE_READ_INPUT_TOKENS = "gen_ai.usage.cache_read.input_tokens";
export const ATTR_GEN_AI_USAGE_INPUT_TOKENS = "gen_ai.usage.input_tokens";
export const ATTR_GEN_AI_USAGE_OUTPUT_TOKENS = "gen_ai.usage.output_tokens";
export const ATTR_GEN_AI_USAGE_REASONING_OUTPUT_TOKENS = "gen_ai.usage.reasoning.output_tokens";
export const ATTR_GEN_AI_WORKFLOW_NAME = "gen_ai.workflow.name";
export const ATTR_GEN_AI_WORKFLOW_NESTED = "gen_ai.workflow.nested";
export const ATTR_HTTP_REQUEST_METHOD = "http.request.method";
export const ATTR_HTTP_RESPONSE_STATUS_CODE = "http.response.status_code";
export const ATTR_HTTP_ROUTE = "http.route";
export const ATTR_SERVER_ADDRESS = "server.address";
export const ATTR_SERVER_PORT = "server.port";
export const ATTR_SERVICE_NAME = "service.name";
export const ATTR_SERVICE_VERSION = "service.version";
export const ATTR_TELEMETRY_SDK_LANGUAGE = "telemetry.sdk.language";
export const ATTR_TELEMETRY_SDK_NAME = "telemetry.sdk.name";
export const ATTR_TELEMETRY_SDK_VERSION = "telemetry.sdk.version";
export const ATTR_USER_ID = "user.id";

export const METRIC_EVERLAST_GENAI_TOKEN_USAGE = "everlast.genai.token.usage";
export const METRIC_EVERLAST_NOTEBOOK_ACTIONS = "everlast.notebook.actions";
export const METRIC_GEN_AI_CLIENT_EMBEDDINGS_OPERATION_INPUT_TOKENS =
  "gen_ai.client.embeddings.operation.input_tokens";
export const METRIC_GEN_AI_CLIENT_INFERENCE_OPERATION_INPUT_TOKENS =
  "gen_ai.client.inference.operation.input_tokens";
export const METRIC_GEN_AI_CLIENT_INFERENCE_OPERATION_OUTPUT_TOKENS =
  "gen_ai.client.inference.operation.output_tokens";
export const METRIC_GEN_AI_EXECUTE_TOOL_DURATION = "gen_ai.execute_tool.duration";
export const METRIC_GEN_AI_INVOKE_AGENT_DURATION = "gen_ai.invoke_agent.duration";
export const METRIC_GEN_AI_INVOKE_AGENT_INFERENCE_CALLS = "gen_ai.invoke_agent.inference_calls";
export const METRIC_GEN_AI_INVOKE_AGENT_TOOL_CALLS = "gen_ai.invoke_agent.tool_calls";
export const METRIC_GEN_AI_INVOKE_WORKFLOW_DURATION = "gen_ai.invoke_workflow.duration";
export const METRIC_TRACES_SPAN_METRICS_CALLS = "traces.span.metrics.calls";
export const METRIC_TRACES_SPAN_METRICS_DURATION = "traces.span.metrics.duration";

export const EVENT_EVERLAST_USAGE = "everlast.usage";
export const EVENT_EXCEPTION = "exception";
