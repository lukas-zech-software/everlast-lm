/**
 * Exhaustiveness guard for switches over contract unions (FR-PL-03): adding a union variant fails type-checking
 * at every switch that does not handle it, and throws if an unhandled value still arrives at runtime.
 */
export function assertNever(value: never, message = "Unexpected value"): never {
  throw new Error(`${message}: ${JSON.stringify(value)}`);
}
