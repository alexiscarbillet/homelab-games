import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createApp, createMetricsServer } from "../../src/app.js";
import { resetAuthzMetrics } from "../../src/identity.js";

// Traefik's passTLSClientCert header (src/identity.js); a device certificate has no OU.
const CERT_HEADER = "X-Forwarded-Tls-Client-Cert-Info";
const personal = (role, name) => encodeURIComponent(`Subject="OU=${role},CN=${name}"`);
const device = (name) => encodeURIComponent(`Subject="CN=${name}"`);

function closeServer(server) {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections();
  });
}

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
}

async function startApp(t, env = { IDENTITY_REQUIRED: "true" }) {
  const directory = await mkdtemp(join(tmpdir(), "homelab-games-identity-"));
  const server = createApp({ dbPath: join(directory, "games.sqlite"), env });
  t.after(async () => {
    await closeServer(server);
    await rm(directory, { recursive: true, force: true });
  });
  return { server, base: await listen(server) };
}

function as(base, header) {
  return async (path, { method = "GET", body } = {}) => {
    const headers = header ? { [CERT_HEADER]: header } : {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`${base}${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
    const type = response.headers.get("content-type") ?? "";
    return { status: response.status, body: type.includes("json") ? await response.json() : await response.text() };
  };
}

test("accounts start on the first visit; admin and member have the same rights", async (t) => {
  const { base } = await startApp(t);
  const admin = as(base, personal("admin", "alice"));
  const member = as(base, personal("member", "bob"));

  const me = await admin("/api/me");
  assert.equal(me.status, 200);
  assert.equal(me.body.user.username, "alice");
  assert.equal(me.body.user.role, "admin");
  // bob has not visited yet, so he is nobody's opponent yet.
  assert.deepEqual((await admin("/chess/api/players")).body.players, []);

  assert.equal((await member("/hangman/api/me")).body.user.role, "member");
  assert.deepEqual((await admin("/chess/api/players")).body.players, ["bob"]);
  assert.deepEqual((await member("/chess/api/players")).body.players, ["alice"]);

  // A second visit finds the same account and its settings.
  for (const call of [admin, member]) {
    const changed = await call("/api/me/settings", { method: "PUT", body: { theme: "mint" } });
    assert.equal(changed.status, 200);
    assert.equal((await call("/api/me")).body.user.theme, "mint");
    assert.equal((await call("/api/overview")).status, 200);
    assert.equal((await call("/tictactoe/api/options")).status, 200);
  }
});

test("no personal certificate: 401 on every API, counted for the alert", async (t) => {
  resetAuthzMetrics();
  const { base } = await startApp(t);
  for (const call of [as(base, null), as(base, device("phone"))]) {
    const refused = await call("/api/me");
    assert.equal(refused.status, 401);
    assert.equal(refused.body.error, "Open this page with your personal lab certificate.");
    assert.equal((await call("/sudoku/api/ranks")).status, 401);
    // The pages themselves still load: they show how to get in.
    assert.equal((await call("/")).status, 200);
  }
  const metrics = (await as(base, null)("/metrics")).body;
  assert.match(metrics, /homelab_authz_denied_total\{reason="unauthenticated",action="me.read",user="",role=""\} 2/);
  assert.match(metrics, /homelab_authz_denied_total\{reason="unauthenticated",action="sudoku.api",user="",role=""\} 2/);
});

test("DEV_IDENTITY stands in for the certificate only outside the cluster", async (t) => {
  const local = await startApp(t, { DEV_IDENTITY: "member:bob" });
  assert.equal((await as(local.base, null)("/api/me")).body.user.username, "bob");
  const cluster = await startApp(t, { IDENTITY_REQUIRED: "true", DEV_IDENTITY: "member:bob" });
  assert.equal((await as(cluster.base, null)("/api/me")).status, 401);
});

test("with METRICS_PORT, /metrics is served only by the metrics server", async (t) => {
  const { server, base } = await startApp(t, { IDENTITY_REQUIRED: "true", METRICS_PORT: "9464" });
  const metricsServer = createMetricsServer(server);
  t.after(() => closeServer(metricsServer));
  const metricsBase = await listen(metricsServer);

  assert.equal((await as(base, personal("admin", "alice"))("/metrics")).status, 404);
  const scraped = await fetch(`${metricsBase}/metrics`);
  assert.equal(scraped.status, 200);
  const text = await scraped.text();
  assert.match(text, /^homelab_games_db_up 1$/m);
  assert.match(text, /^homelab_games_users 0$/m);
  assert.match(text, /# TYPE homelab_authz_denied_total counter/);
  assert.equal((await fetch(`${metricsBase}/api/me`)).status, 404);
});
