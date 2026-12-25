import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP, type LookupFunction } from "node:net";
import ipaddr from "ipaddr.js";

export interface SafeRequest {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  /** GET only. Requests that carry credentials must not follow redirects. */
  maxRedirects?: number;
}

export interface SafeResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  url: string;
}

/** `sent` is false only when the request certainly never reached the server. */
export class RequestError extends Error {
  constructor(
    message: string,
    readonly sent: boolean,
  ) {
    super(message);
  }
}

export function isPublicAddress(ip: string): boolean {
  try {
    return ipaddr.process(ip.replace(/^\[|\]$/g, "")).range() === "unicast";
  } catch {
    return false;
  }
}

const allowPrivate = (): boolean => process.env.ALLOW_PRIVATE_NETWORK === "true";

/** Checks the address at connect time, so a DNS answer cannot change after the check. */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    const list = addresses as LookupAddress[];
    const blocked = !err && !allowPrivate() && list.some((a) => !isPublicAddress(a.address));
    const failure = err ?? (blocked ? new Error(`${hostname} is not a public address`) : null);
    if (failure || !list[0]) {
      callback(failure ?? new Error(`${hostname} did not resolve`), "", 4);
    } else if (options.all) {
      (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    } else {
      callback(null, list[0].address, list[0].family);
    }
  });
};

/**
 * Outbound HTTP for any URL a user can influence. Refuses private networks,
 * caps time and size, and never forwards credentials through a redirect.
 */
export async function safeFetch(rawUrl: string, req: SafeRequest = {}): Promise<SafeResponse> {
  const url = new URL(rawUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new RequestError("Only http and https addresses are allowed", false);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !allowPrivate() && !isPublicAddress(host)) {
    throw new RequestError(`${host} is not a public address`, false);
  }

  const res = await send(url, req);
  const location = res.headers.location;
  if (res.status >= 300 && res.status < 400 && location && (req.maxRedirects ?? 0) > 0) {
    return safeFetch(new URL(location, url).href, { ...req, maxRedirects: (req.maxRedirects ?? 0) - 1 });
  }
  return res;
}

function send(url: URL, req: SafeRequest): Promise<SafeResponse> {
  const maxBytes = req.maxBytes ?? 2_000_000;
  return new Promise((resolve, reject) => {
    let connected = false;
    const fail = (message: string): void => reject(new RequestError(message, connected));
    const client = url.protocol === "https:" ? https : http;
    const out = client.request(
      url,
      {
        method: req.method ?? "GET",
        lookup: guardedLookup,
        agent: false,
        headers: {
          "user-agent": "PulseOS/1.0",
          "accept-encoding": "identity",
          ...(req.body === undefined ? {} : { "content-length": String(Buffer.byteLength(req.body)) }),
          ...req.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            // Reject first: "end" still fires when the whole body came in one chunk.
            clearTimeout(timer);
            fail("Response is too large");
            out.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.on("error", (e) => fail(e.message));
        res.on("end", () => {
          clearTimeout(timer);
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
            url: url.href,
          });
        });
      },
    );
    const timer = setTimeout(() => out.destroy(new Error("Timed out")), req.timeoutMs ?? 15_000);
    out.on("socket", (socket) => {
      const event = url.protocol === "https:" ? "secureConnect" : "connect";
      socket.once(event, () => (connected = true));
    });
    out.on("error", (e) => {
      clearTimeout(timer);
      fail(e.message);
    });
    out.end(req.body);
  });
}
