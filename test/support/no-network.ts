/**
 * Default-run setup file: any real network access fails loudly, so `npm test`
 * provably makes no calls to gameuidatabase.com (live checks: `npm run test:live`).
 */
import http from "node:http";
import https from "node:https";

function blocked(): never {
  throw new Error("Network access is disabled in `npm test`; inject the FakeSite (test/support/harness.ts).");
}

https.request = blocked as typeof https.request;
https.get = blocked as typeof https.get;
http.request = blocked as typeof http.request;
http.get = blocked as typeof http.get;
globalThis.fetch = blocked as typeof fetch;
