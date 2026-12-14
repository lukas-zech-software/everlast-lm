// [021-observability-telemetry] T011 fixture: compiled to ../js/caller.js with a source map (FR-005, R11).
import { getTelemetryContext, runWithTelemetryContext } from "@everlast-lm/telemetry";
// The test expects the call on line 7. Recompile with the command in context.test.ts after any edit.
export function compiledCaller() {
    runWithTelemetryContext({ feature: "chat" }, () => {
        process.stdout.write(`${JSON.stringify(getTelemetryContext()?.codeLocation)}\n`);
    });
}
compiledCaller();
//# sourceMappingURL=caller.js.map