import https from "node:https";
import zlib from "node:zlib";
import { NetworkError } from "../errors.js";

/**
 * The only module that touches the network.
 *
 * Production uses `node:https`, NOT `fetch`: Cloudflare challenges Node's undici
 * `fetch` on every HTML endpoint whatever the User-Agent, while `node:https` with
 * an honest User-Agent gets 200 (docs/research/README.md).
 *
 * The transport does not follow redirects, retry or space requests; a 3xx comes
 * back as-is with its `location` header. Spacing/backoff live in the fetcher.
 */
export interface SiteResponse<B> {
  status: number;
  /** Lower-cased header names; repeated headers joined with ", ". */
  headers: Record<string, string>;
  body: B;
}

export interface RequestOptions {
  headers?: Record<string, string>;
}

export interface SiteTransport {
  getText(url: string, opts?: RequestOptions): Promise<SiteResponse<string>>;
  getBinary(url: string, opts?: RequestOptions): Promise<SiteResponse<Buffer>>;
}

export interface HttpsTransportOptions {
  userAgent: string;
  timeoutMs?: number;
}

export function createHttpsTransport(options: HttpsTransportOptions): SiteTransport {
  const timeoutMs = options.timeoutMs ?? 30_000;

  function request(url: string, opts: RequestOptions | undefined): Promise<SiteResponse<Buffer>> {
    return new Promise((resolve, reject) => {
      const req = https.request(
        url,
        {
          method: "GET",
          headers: {
            "User-Agent": options.userAgent,
            "Accept-Encoding": "gzip, deflate, br",
            Accept: "*/*",
            ...opts?.headers,
          },
          timeout: timeoutMs,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => chunks.push(chunk));
          res.on("error", (err: NodeJS.ErrnoException) => reject(new NetworkError(url, err.code ?? err.message)));
          res.on("end", () => {
            try {
              const headers: Record<string, string> = {};
              for (const [name, value] of Object.entries(res.headers)) {
                if (value === undefined) continue;
                headers[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : value;
              }
              const body = decode(Buffer.concat(chunks), headers["content-encoding"]);
              resolve({ status: res.statusCode ?? 0, headers, body });
            } catch (err) {
              reject(new NetworkError(url, `decode failed: ${(err as Error).message}`));
            }
          });
        },
      );
      req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
      req.on("error", (err: NodeJS.ErrnoException) => reject(new NetworkError(url, err.code ?? err.message)));
      req.end();
    });
  }

  return {
    async getText(url, opts) {
      const res = await request(url, opts);
      return { ...res, body: res.body.toString("utf8") };
    },
    getBinary: request,
  };
}

function decode(body: Buffer, encoding: string | undefined): Buffer {
  switch ((encoding ?? "").trim().toLowerCase()) {
    case "gzip":
    case "x-gzip":
      return zlib.gunzipSync(body);
    case "br":
      return zlib.brotliDecompressSync(body);
    case "deflate":
      return zlib.inflateSync(body);
    default:
      return body;
  }
}
