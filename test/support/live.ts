/**
 * Live smoke-test server: same tool-call seam as createTestServer, but backed by the
 * production node:https transport behind the machine-wide politeness guard
 * (live-guard.ts) and real time. Only for `npm run test:live`; keep calls few.
 */
import { createLiveTransport } from "./live-guard.js";
import { createTestServer, type TestServer } from "./harness.js";

export function createLiveTestServer(): Promise<TestServer> {
  return createTestServer({ transport: createLiveTransport(), realTime: true });
}
