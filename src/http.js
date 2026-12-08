// HTTP plumbing shared by the homelab apps (same shape as homelab-journal): JSON responses and
// bodies, static files with gzip and ETags, metrics. Sign-in is the certificate (identity.js).
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";

const MAX_BODY_BYTES = 64 * 1024;

export const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
  "connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function logError(event, error, request) {
  console.error(JSON.stringify({
    level: "error",
    event,
    method: request.method,
    path: new URL(request.url, "http://localhost").pathname,
    message: error.message
  }));
}

export function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers
  });
  response.end(JSON.stringify(value));
}

// files: Map of URL path -> [absolute file path, content type]. Kept in memory with a gzip copy
// and a content ETag in production; re-read on each request otherwise.
export function staticFiles(files) {
  const cache = new Map();
  const load = (path) => {
    let entry = cache.get(path);
    if (!entry || process.env.NODE_ENV !== "production") {
      const body = readFileSync(path);
      entry = {
        body,
        gzip: gzipSync(body),
        etag: `"${createHash("sha256").update(body).digest("base64url").slice(0, 27)}"`
      };
      cache.set(path, entry);
    }
    return entry;
  };
  return function sendStatic(response, pathname, request) {
    const file = files.get(pathname);
    if (!file) return false;
    const [path, contentType] = file;
    const { body, gzip, etag } = load(path);
    const headers = {
      "Content-Type": contentType,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": CSP,
      "ETag": etag,
      "Vary": "Accept-Encoding"
    };
    if (request.headers["if-none-match"] === etag) {
      response.writeHead(304, headers);
      response.end();
      return true;
    }
    const useGzip = /\bgzip\b/.test(request.headers["accept-encoding"] ?? "");
    if (useGzip) headers["Content-Encoding"] = "gzip";
    headers["Content-Length"] = (useGzip ? gzip : body).length;
    response.writeHead(200, headers);
    response.end(useGzip ? gzip : body);
    return true;
  };
}

export function readJson(request) {
  return new Promise((resolveBody, rejectBody) => {
    const contentType = request.headers["content-type"] ?? "";
    if (!contentType.toLowerCase().startsWith("application/json")) {
      request.resume();
      rejectBody(new HttpError(415, "Content-Type must be application/json."));
      return;
    }
    if (Number(request.headers["content-length"] ?? 0) > MAX_BODY_BYTES) {
      request.resume();
      rejectBody(new HttpError(413, "Request body is too large."));
      return;
    }
    const chunks = [];
    let length = 0;
    let oversized = false;
    request.on("data", (chunk) => {
      length += chunk.length;
      if (length > MAX_BODY_BYTES) {
        if (!oversized) {
          oversized = true;
          request.resume();
          rejectBody(new HttpError(413, "Request body is too large."));
        }
        return;
      }
      if (!oversized) chunks.push(chunk);
    });
    request.on("end", () => {
      if (oversized) return;
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!value || typeof value !== "object" || Array.isArray(value)) {
          throw new Error("not an object");
        }
        resolveBody(value);
      } catch {
        rejectBody(new HttpError(400, "Request body must be a JSON object."));
      }
    });
    request.on("error", rejectBody);
  });
}

export function routeId(pathname, pattern) {
  const match = pathname.match(pattern);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    throw new HttpError(400, "Resource ID is not valid URL encoding.");
  }
}

export function withTransaction(database, callback) {
  database.exec("BEGIN IMMEDIATE");
  try {
    const value = callback();
    database.exec("COMMIT");
    return value;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

function fileSizeOrZero(path) {
  try {
    return statSync(path).size;
  } catch (error) {
    if (error.code === "ENOENT") return 0;
    throw error;
  }
}

// The homelab_<app>_db_* metrics every app exposes (dashboards and the AppSQLiteDown alerts).
export function dbMetrics(app, database, dbPath) {
  const start = performance.now();
  database.prepare("SELECT 1").get();
  const duration = (performance.now() - start) / 1000;
  const memory = dbPath === ":memory:";
  return gauges(app, [
    ["db_up", "Whether the database is responding.", 1],
    ["db_size_bytes", "Size of the SQLite database file.", memory ? 0 : fileSizeOrZero(resolve(dbPath))],
    ["db_wal_size_bytes", "Size of the SQLite write-ahead log.", memory ? 0 : fileSizeOrZero(resolve(`${dbPath}-wal`))],
    ["db_query_duration_seconds", "Duration of a simple SQLite health query.", duration]
  ]);
}

// [name, help, value] or [name, help, [[labels, value], ...]] -> Prometheus text lines.
export function gauges(app, list, type = "gauge") {
  const lines = [];
  for (const [name, help, value] of list) {
    const metric = `homelab_${app}_${name}`;
    lines.push(`# HELP ${metric} ${help}`, `# TYPE ${metric} ${type}`);
    if (Array.isArray(value)) {
      for (const [labels, v] of value) {
        const text = Object.entries(labels).map(([k, l]) => `${k}="${l}"`).join(",");
        lines.push(`${metric}{${text}} ${v}`);
      }
    } else {
      lines.push(`${metric} ${value}`);
    }
  }
  return lines;
}

export function sendMetrics(response, lines) {
  response.writeHead(200, {
    "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(`${lines.join("\n")}\n`);
}
