import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';

import { createServer } from '../server.js';

function listenEphemeral(server) {
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

function httpRequest(target, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req =
      typeof target === 'string'
        ? http.request(target, { method, headers }, handle)
        : http.request({ ...target, method, headers }, handle);
    function handle(res) {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    }
    req.on('error', reject);
    req.end();
  });
}

test('server.js serves static files, wildcard CORS preflight, metadata, frame proxy, and raw proxy', async () => {
  const svgIcon =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#4f7cff"/></svg>';

  const upstream = http.createServer((req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { Location: '/page' });
      res.end();
      return;
    }

    if (req.url === '/page') {
      const html = `<!doctype html><html><head>
        <title>Mock &amp; Blocked Site</title>
        <link rel="icon" href="/assets/custom.svg" type="image/svg+xml">
        <meta http-equiv="Content-Security-Policy" content="frame-ancestors 'none'">
      </head><body>
        <a href="/sub" target="_top">Go Sub</a>
      </body></html>`;
      const gz = zlib.gzipSync(Buffer.from(html, 'utf8'));
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Encoding': 'gzip',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': "frame-ancestors 'none'",
        'Cross-Origin-Resource-Policy': 'same-origin',
      });
      res.end(gz);
      return;
    }

    if (req.url === '/assets/custom.svg') {
      res.writeHead(200, {
        'Content-Type': 'image/svg+xml',
        'Cross-Origin-Resource-Policy': 'same-origin',
      });
      res.end(svgIcon);
      return;
    }

    res.writeHead(404).end('not found');
  });

  const proxyServer = createServer();
  const upstreamBase = await listenEphemeral(upstream);
  const proxyBase = await listenEphemeral(proxyServer);

  try {
    // 1. Static serving + traversal defense
    const staticRes = await httpRequest(`${proxyBase}/xwm.js`);
    assert.equal(staticRes.status, 200);
    assert.match(staticRes.headers['content-type'], /javascript/);

    const proxyUrlObj = new URL(proxyBase);
    const travRes = await httpRequest({
      hostname: proxyUrlObj.hostname,
      port: proxyUrlObj.port,
      path: '/%2e%2e/%2e%2e/etc/passwd',
    });
    assert.equal(travRes.status, 403);

    // 2. Proxy health & OPTIONS preflight wildcard CORS
    const optRes = await httpRequest(`${proxyBase}/__xwm_proxy/frame`, {
      method: 'OPTIONS',
    });
    assert.equal(optRes.status, 204);
    assert.equal(optRes.headers['access-control-allow-origin'], '*');

    const healthRes = await httpRequest(`${proxyBase}/__xwm_proxy/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(JSON.parse(healthRes.body).ok, true);

    // 3. Protocol safety check (rejects non-http/https)
    const badProto = await httpRequest(
      `${proxyBase}/__xwm_proxy/meta?url=${encodeURIComponent('file:///etc/passwd')}`
    );
    assert.equal(badProto.status, 400);

    // 4. Metadata extraction through redirect + gzip decompression
    const metaRes = await httpRequest(
      `${proxyBase}/__xwm_proxy/meta?url=${encodeURIComponent(`${upstreamBase}/redirect`)}`
    );
    assert.equal(metaRes.status, 200);
    assert.equal(metaRes.headers['access-control-allow-origin'], '*');
    const meta = JSON.parse(metaRes.body);
    assert.equal(meta.finalUrl, `${upstreamBase}/page`);
    assert.equal(meta.title, 'Mock & Blocked Site');
    assert.equal(meta.faviconUrl, `${upstreamBase}/assets/custom.svg`);
    assert.equal(
      meta.proxiedFaviconUrl,
      `/__xwm_proxy/raw?url=${encodeURIComponent(`${upstreamBase}/assets/custom.svg`)}`
    );

    // 5. Frame proxy strips X-Frame-Options/CSP/CORP, injects <base> & shim, neutralizes target="_top"
    const frameRes = await httpRequest(
      `${proxyBase}/__xwm_proxy/frame?url=${encodeURIComponent(`${upstreamBase}/page`)}`
    );
    assert.equal(frameRes.status, 200);
    assert.equal(frameRes.headers['access-control-allow-origin'], '*');
    assert.equal(frameRes.headers['x-frame-options'], undefined);
    assert.equal(frameRes.headers['content-security-policy'], undefined);
    assert.equal(frameRes.headers['cross-origin-resource-policy'], undefined);
    assert.match(frameRes.body, new RegExp(`<base href="${upstreamBase}/page">`));
    assert.match(frameRes.body, /data-xwm-proxy-shim/);
    assert.match(frameRes.body, /xwm:ipc-init/);
    assert.match(frameRes.body, /xwm:shortcuts-sync/);
    assert.match(frameRes.body, /xwm:focus/);
    assert.match(frameRes.body, /xwm:key/);
    assert.match(frameRes.body, /xwm:frame-error/);
    assert.match(frameRes.body, /target="_self"/);
    assert.equal(frameRes.body.includes('target="_top"'), false);

    // 6. Raw proxy & wildcard shorthand route
    const rawRes = await httpRequest(`${proxyBase}${meta.proxiedFaviconUrl}`);
    assert.equal(rawRes.status, 200);
    assert.equal(rawRes.headers['access-control-allow-origin'], '*');
    assert.equal(rawRes.headers['cross-origin-resource-policy'], undefined);
    assert.equal(rawRes.body, svgIcon);

    const shortRes = await httpRequest(
      `${proxyBase}/__xwm_proxy/${upstreamBase}/assets/custom.svg`
    );
    assert.equal(shortRes.status, 200);
    assert.equal(shortRes.body, svgIcon);

    // 7. Live Node.js & HTTP server metrics endpoint
    const metricsRes = await httpRequest(`${proxyBase}/__xwm_proxy/metrics`);
    assert.equal(metricsRes.status, 200);
    assert.equal(metricsRes.headers['access-control-allow-origin'], '*');
    assert.equal(metricsRes.headers['cache-control'], 'no-store');
    const metrics = JSON.parse(metricsRes.body);
    assert.equal(metrics.ok, true);
    assert.equal(metrics.runtime.node, process.version);
    assert.equal(metrics.runtime.pid, process.pid);
    assert.ok(metrics.runtime.cpuCount >= 1);
    assert.equal(Number.isFinite(metrics.eventLoop.delayMeanMs), true);
    assert.ok(metrics.eventLoop.delayMeanMs >= 0);
    assert.equal(Number.isFinite(metrics.eventLoop.delayP95Ms), true);
    assert.ok(metrics.eventLoop.delayP95Ms >= 0);
    assert.equal(Number.isFinite(metrics.eventLoop.utilizationPct), true);
    assert.ok(metrics.eventLoop.utilizationPct >= 0);
    assert.ok(metrics.memory.rssMb > 0);
    assert.ok(metrics.memory.heapUsedMb > 0);
    assert.ok(metrics.memory.heapLimitMb >= metrics.memory.heapTotalMb);
    assert.equal(Array.isArray(metrics.cpu.loadAvg), true);
    assert.equal(metrics.cpu.loadAvg.length, 3);
    assert.ok(metrics.server.requestsTotal >= 1);
    assert.ok(metrics.server.proxyRequestsTotal >= 1);

    // Polling /metrics should not inflate requestsTotal
    const metricsRes2 = await httpRequest(`${proxyBase}/__xwm_proxy/metrics`);
    const metrics2 = JSON.parse(metricsRes2.body);
    assert.equal(metrics2.server.requestsTotal, metrics.server.requestsTotal);
    assert.equal(
      metrics2.server.proxyRequestsTotal,
      metrics.server.proxyRequestsTotal
    );
  } finally {
    await closeServer(proxyServer);
    await closeServer(upstream);
  }
});
