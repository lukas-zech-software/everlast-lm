import { describe, expectTypeOf, it } from "vitest";
import type { EndpointName, EndpointResponse } from "@everlast-lm/contracts";
import type { ApiClient } from "../src/lib/api/client.ts";

/**
 * specs/016 T073 — the web client's `call(N)` resolves to the manifest's response type for every endpoint (FR-029).
 * The controller half lives in apps/api/test/endpoint-types.test.ts.
 */

declare const _client: ApiClient;
type ClientResponse<N extends EndpointName> = Awaited<ReturnType<typeof _client.call<N>>>;

describe("FR-029: client response types come from ENDPOINTS", () => {
  it("call(N) resolves to EndpointResponse<N>", () => {
    expectTypeOf<{ [N in EndpointName]: ClientResponse<N> }>().toEqualTypeOf<{
      [N in EndpointName]: EndpointResponse<N>;
    }>();
  });
});
