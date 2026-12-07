// HTTP plumbing shared by the homelab apps (same shape as homelab-journal): JSON responses and
// bodies, static files with gzip and ETags, cookie sessions with hashed tokens, login rate limit.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";

export const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_ATTEMPT_LIMIT = 8;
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

function readCookies(request) {
  const cookies = new Map();
  for (const pair of (request.headers.cookie ?? "").split(";")) {
    const separator = pair.indexOf("=");
    if (separator > 0) cookies.set(pair.slice(0, separator).trim(), pair.slice(separator + 1).trim());
  }
  return cookies;
}

export function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

// Cookie sessions over the users/sessions tables. `columns`: extra users columns to return.
export function sessions({ database, cookieName, secureCookie, clock, columns = [] }) {
  const extra = columns.map((c) => `, u.${c}`).join("");
  const flags = `HttpOnly; SameSite=Lax; Path=/${secureCookie ? "; Secure" : ""}`;
  const token = (request) => readCookies(request).get(cookieName);
  return {
    current(request) {
      const value = token(request);
      if (!value || !/^[A-Za-z0-9_-]{40,50}$/.test(value)) return null;
      const tokenHash = hashToken(value);
      const row = database.prepare(`
        SELECT u.id, u.username${extra}
        FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ?
      `).get(tokenHash, clock().toISOString());
      if (!row) database.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
      return row ?? null;
    },
    require(request) {
      const user = this.current(request);
      if (!user) throw new HttpError(401, "Please sign in to continue.");
      return user;
    },
    create(userId) {
      const value = randomBytes(32).toString("base64url");
      const now = clock();
      database.prepare(`
        INSERT INTO sessions(token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)
      `).run(hashToken(value), userId, now.toISOString(), new Date(now.getTime() + SESSION_MS).toISOString());
      return `${cookieName}=${value}; ${flags}; Max-Age=${SESSION_MS / 1000}`;
    },
    destroy(request) {
      const value = token(request);
      if (value) database.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(value));
      return `${cookieName}=; ${flags}; Max-Age=0`;
    },
    purge() {
      database.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(clock().toISOString());
    }
  };
}

export function loginLimiter(clock) {
  const attempts = new Map();
  return {
    check(key) {
      const now = clock().getTime();
      const entry = attempts.get(key);
      if (entry && now - entry.startedAt >= LOGIN_WINDOW_MS) attempts.delete(key);
      else if (entry && entry.count >= LOGIN_ATTEMPT_LIMIT) {
        throw new HttpError(429, "Too many sign-in attempts. Try again later.");
      }
    },
    record(key, succeeded) {
      const now = clock().getTime();
      const entry = attempts.get(key);
      if (succeeded) attempts.delete(key);
      else if (!entry || now - entry.startedAt >= LOGIN_WINDOW_MS) attempts.set(key, { startedAt: now, count: 1 });
      else entry.count += 1;
    },
    prune() {
      const now = clock().getTime();
      for (const [key, entry] of attempts) {
        if (now - entry.startedAt >= LOGIN_WINDOW_MS) attempts.delete(key);
      }
    }
  };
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
