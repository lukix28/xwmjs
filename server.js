#!/usr/bin/env node
/**
 * server.js - Zero-Dependency Node.js Dev/Test Server + Wildcard CORS & Frame Proxy
 *
 * WARNING: Intended strictly for local development and testing.
 * Do NOT expose this wildcard proxy to the public internet without authentication
 * and an explicit upstream allowlist.
 */

import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import v8 from 'node:v8';
import path from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PROXY_PREFIX = '/__xwm_proxy';

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.ts': 'text/plain; charset=utf-8',
});

const STRIPPED_RESPONSE_HEADERS = new Set([
  'x-frame-options',
  'content-security-policy',
  'content-security-policy-report-only',
  'cross-origin-embedder-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
  'clear-site-data',
  'strict-transport-security',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'access-control-allow-origin',
  'access-control-allow-methods',
  'access-control-allow-headers',
  'access-control-expose-headers',
  'access-control-allow-credentials',
]);

const STRIPPED_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'proxy-connection',
  'origin',
  'referer',
  'cookie',
]);

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader(
    'Access-Control-Allow-Methods',
    'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS'
  );
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Expose-Headers', '*');
}

function sendJson(res, status, data, withCors = true) {
  if (withCors) setCorsHeaders(res);
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/**
 * Validate and parse an upstream http/https URL.
 * @param {string | null} raw
 * @returns {URL | null}
 */
export function parseHttpUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function decodeHtmlEntities(str) {
  return String(str)
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number.parseInt(n, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

function escapeHtmlAttr(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeJsonForScript(val) {
  return JSON.stringify(val).replace(/</g, '\\u003c');
}

/**
 * Extract page title and best favicon URL from an HTML document.
 * @param {string} html
 * @param {string} finalUrl
 * @param {string} [proxyPrefix]
 */
export function extractMetadataFromHtml(
  html,
  finalUrl,
  proxyPrefix = DEFAULT_PROXY_PREFIX
) {
  const base = new URL(finalUrl);
  let title = '';
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch) {
    title = decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim();
  }
  if (!title) {
    title = base.hostname;
  }

  let bestIcon = null;
  let bestScore = -1;
  const linkRe = /<link\b[^>]*>/gi;
  let match;
  while ((match = linkRe.exec(html)) !== null) {
    const tag = match[0];
    const relMatch = tag.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (!relMatch) continue;
    const rel = (relMatch[1] || relMatch[2] || relMatch[3] || '').toLowerCase();
    if (!/\bicon\b/.test(rel) && !rel.includes('apple-touch-icon')) continue;

    const hrefMatch = tag.match(
      /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i
    );
    if (!hrefMatch) continue;
    const rawHref = decodeHtmlEntities(
      (hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || '').trim()
    );
    if (!rawHref) continue;

    let score = 1;
    if (rel === 'icon') score = 4;
    else if (rel.includes('shortcut')) score = 3;
    else if (rel.includes('apple-touch-icon')) score = 2;
    if (rawHref.endsWith('.svg') || rawHref.startsWith('data:image/svg')) {
      score += 1;
    }

    if (score > bestScore) {
      try {
        bestIcon = rawHref.startsWith('data:image/')
          ? rawHref
          : new URL(rawHref, base).href;
        bestScore = score;
      } catch {
        // Ignore malformed icon URL
      }
    }
  }

  const faviconUrl = bestIcon || new URL('/favicon.ico', base).href;
  const proxiedFaviconUrl = faviconUrl.startsWith('data:image/')
    ? faviconUrl
    : `${proxyPrefix}/raw?url=${encodeURIComponent(faviconUrl)}`;

  return { title, faviconUrl, proxiedFaviconUrl };
}

/**
 * Rewrite an HTML page so links, forms, fetch, and XHR stay inside the proxied iframe.
 * @param {string} html
 * @param {string} finalUrl
 * @param {string} [proxyPrefix]
 * @returns {string}
 */
export function rewriteHtmlForFrame(
  html,
  finalUrl,
  proxyPrefix = DEFAULT_PROXY_PREFIX
) {
  const cleaned = html
    .replace(/<base\b[^>]*>/gi, '')
    .replace(
      /<meta\b[^>]*http-equiv\s*=\s*(?:"[^"]*content-security-policy[^"]*"|'[^']*content-security-policy[^']*'|content-security-policy)[^>]*>/gi,
      ''
    )
    .replace(
      /\btarget\s*=\s*(?:"_(?:top|parent)"|'_(?:top|parent)'|_(?:top|parent))/gi,
      'target="_self"'
    );

  const baseTag = `<base href="${escapeHtmlAttr(finalUrl)}">`;
  const shimScript = `<script data-xwm-proxy-shim>(function(){
    var PROXY=${safeJsonForScript(proxyPrefix)};
    var BASE=${safeJsonForScript(finalUrl)};
    var ipcPort=null;
    var forwardedCombos={'Alt+Tab':true,'Alt+Shift+Tab':true};
    var shortcutPolicies={};
    var errTimestamps=[];
    function postIpc(msg){
      try{
        if(ipcPort){ipcPort.postMessage(msg);}
        else if(window.parent&&window.parent!==window){window.parent.postMessage(msg,'*');}
      }catch(_){}
    }
    function syncShortcuts(list,policies){
      if(Array.isArray(list)){
        forwardedCombos={};
        for(var i=0;i<list.length;i++){
          if(typeof list[i]==='string'&&list[i]){forwardedCombos[list[i]]=true;}
        }
      }
      if(policies&&typeof policies==='object'){shortcutPolicies=policies;}
    }
    window.addEventListener('message',function(e){
      var d=e&&e.data;
      if(!d||typeof d!=='object')return;
      if(d.type==='xwm:ipc-init'){
        syncShortcuts(d.shortcuts,d.shortcutPolicies);
        if(e.ports&&e.ports[0]){
          ipcPort=e.ports[0];
          ipcPort.onmessage=function(ev){
            var msg=ev&&ev.data;
            if(!msg||typeof msg!=='object')return;
            if(msg.type==='xwm:shortcuts-sync'&&msg.payload){
              syncShortcuts(msg.payload.shortcuts,msg.payload.shortcutPolicies);
            }
          };
          if(typeof ipcPort.start==='function'){ipcPort.start();}
        }
      }else if(d.type==='xwm:shortcuts-sync'&&d.payload){
        syncShortcuts(d.payload.shortcuts,d.payload.shortcutPolicies);
      }
    });
    function normalizeKey(e){
      var k=e.key;
      if(!k||k==='Control'||k==='Alt'||k==='Shift'||k==='Meta'||k==='AltGraph')return '';
      if(e.code&&/^Digit[0-9]$/.test(e.code)){k=e.code.slice(5);}
      else if(k===' '){k='Space';}
      else if(k.length===1&&k>='a'&&k<='z'){k=k.toUpperCase();}
      else if(k.toLowerCase()==='tab'){k='Tab';}
      else if(k.toLowerCase()==='escape'||k.toLowerCase()==='esc'){k='Escape';}
      var mods=[];
      if(e.ctrlKey)mods.push('Ctrl');
      if(e.altKey)mods.push('Alt');
      if(e.shiftKey)mods.push('Shift');
      if(e.metaKey)mods.push('Meta');
      mods.push(k);
      return mods.join('+');
    }
    document.addEventListener('pointerdown',function(){
      postIpc({type:'xwm:focus'});
    },true);
    document.addEventListener('keydown',function(e){
      var combo=normalizeKey(e);
      if(!combo||!forwardedCombos[combo])return;
      var t=e.target;
      var tag=t&&t.tagName;
      var inInput=Boolean(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'||(t&&t.isContentEditable));
      var pol=shortcutPolicies[combo];
      var allow=Boolean((pol&&pol.allowInInputs)||combo==='Escape');
      if(!inInput||allow){e.preventDefault();}
      postIpc({type:'xwm:key',combo:combo,key:e.key,code:e.code||'',ctrlKey:!!e.ctrlKey,altKey:!!e.altKey,shiftKey:!!e.shiftKey,metaKey:!!e.metaKey,inInput:inInput});
    },true);
    function canEmitErr(){
      var now=Date.now();
      while(errTimestamps.length&&now-errTimestamps[0]>=1000){errTimestamps.shift();}
      if(errTimestamps.length>=10)return false;
      errTimestamps.push(now);
      return true;
    }
    window.addEventListener('error',function(e){
      if(!canEmitErr())return;
      postIpc({type:'xwm:frame-error',message:String(e&&e.message||'Error'),filename:String(e&&e.filename||''),lineno:Number(e&&e.lineno||0)});
    });
    window.addEventListener('unhandledrejection',function(e){
      if(!canEmitErr())return;
      var r=e&&e.reason;
      postIpc({type:'xwm:frame-error',message:String(r&&r.message?r.message:r||'Unhandled rejection'),filename:'',lineno:0});
    });
    function resolveHttp(raw){
      if(!raw||typeof raw!=='string')return null;
      var t=raw.trim();
      if(!t||t[0]==='#'||/^(?:javascript|mailto|tel|data|blob|about):/i.test(t))return null;
      try{
        var u=new URL(t,BASE);
        if(u.protocol!=='http:'&&u.protocol!=='https:')return null;
        return u.href;
      }catch(_){return null;}
    }
    function toRaw(u){return PROXY+'/raw?url='+encodeURIComponent(u);}
    function toFrame(u){return PROXY+'/frame?url='+encodeURIComponent(u);}
    function isAlreadyProxied(raw){
      return typeof raw==='string'&&(raw.indexOf(PROXY+'/')===0||raw.indexOf(location.origin+PROXY+'/')===0);
    }
    if(typeof window.fetch==='function'){
      var origFetch=window.fetch.bind(window);
      window.fetch=function(input,init){
        try{
          if(typeof input==='string'&&!isAlreadyProxied(input)){
            var u=resolveHttp(input);
            if(u)return origFetch(toRaw(u),init);
          }else if(input&&typeof input.url==='string'&&!isAlreadyProxied(input.url)){
            var u2=resolveHttp(input.url);
            if(u2)return origFetch(new Request(toRaw(u2),input),init);
          }
        }catch(_){}
        return origFetch(input,init);
      };
    }
    if(window.XMLHttpRequest&&window.XMLHttpRequest.prototype){
      var origOpen=window.XMLHttpRequest.prototype.open;
      window.XMLHttpRequest.prototype.open=function(method,url){
        try{
          if(typeof url==='string'&&!isAlreadyProxied(url)){
            var u=resolveHttp(url);
            if(u){
              var args=Array.prototype.slice.call(arguments);
              args[1]=toRaw(u);
              return origOpen.apply(this,args);
            }
          }
        }catch(_){}
        return origOpen.apply(this,arguments);
      };
    }
    document.addEventListener('click',function(e){
      if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
      var a=e.target&&e.target.closest?e.target.closest('a[href]'):null;
      if(!a||a.hasAttribute('download'))return;
      var raw=a.getAttribute('href');
      var u=resolveHttp(raw);
      if(!u)return;
      e.preventDefault();
      location.href=toFrame(u);
    },true);
    document.addEventListener('submit',function(e){
      var f=e.target;
      if(!f||f.tagName!=='FORM')return;
      var method=(f.getAttribute('method')||'GET').toUpperCase();
      var action=f.getAttribute('action')||BASE;
      var u=resolveHttp(action);
      if(!u)return;
      if(method==='GET'){
        e.preventDefault();
        var fd=new FormData(f);
        var target=new URL(u);
        fd.forEach(function(v,k){if(typeof v==='string')target.searchParams.append(k,v);});
        location.href=toFrame(target.href);
      }else{
        f.setAttribute('action',toFrame(u));
      }
    },true);
    function notify(){
      postIpc({type:'xwm:frame-nav',url:BASE,title:document.title||''});
    }
    if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',notify);}else{notify();}
  })();</script>`;

  const injection = `${baseTag}${shimScript}`;
  if (/<head\b[^>]*>/i.test(cleaned)) {
    return cleaned.replace(/<head\b[^>]*>/i, (m) => `${m}${injection}`);
  }
  if (/<html\b[^>]*>/i.test(cleaned)) {
    return cleaned.replace(/<html\b[^>]*>/i, (m) => `${m}<head>${injection}</head>`);
  }
  return `${injection}${cleaned}`;
}

function decompressBuffer(buffer, encoding) {
  const enc = String(encoding || '')
    .toLowerCase()
    .trim();
  try {
    if (enc === 'gzip' || enc === 'x-gzip') return zlib.gunzipSync(buffer);
    if (enc === 'deflate') return zlib.inflateSync(buffer);
    if (enc === 'br') return zlib.brotliDecompressSync(buffer);
  } catch {
    return buffer;
  }
  return buffer;
}

function readStreamLimited(stream, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let done = false;

    const finish = () => {
      if (done) return;
      done = true;
      resolve(Buffer.concat(chunks));
    };

    stream.on('data', (chunk) => {
      if (done) return;
      const remaining = maxBytes - total;
      if (remaining <= 0) {
        stream.destroy();
        finish();
        return;
      }
      if (chunk.length > remaining) {
        chunks.push(chunk.subarray(0, remaining));
        total += remaining;
        stream.destroy();
        finish();
      } else {
        chunks.push(chunk);
        total += chunk.length;
      }
    });
    stream.on('end', finish);
    stream.on('close', finish);
    stream.on('error', (err) => {
      if (!done) {
        done = true;
        reject(err);
      }
    });
  });
}

function fetchUpstream(targetUrl, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body = null,
    maxRedirects = 5,
    timeoutMs = 10000,
  } = options;

  return new Promise((resolve, reject) => {
    const attempt = (currentUrl, redirectsLeft, currentMethod, currentBody) => {
      const parsed = parseHttpUrl(currentUrl);
      if (!parsed) {
        reject(new Error(`Invalid upstream URL: ${currentUrl}`));
        return;
      }

      const transport = parsed.protocol === 'https:' ? https : http;
      const reqHeaders = {
        'user-agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) xwmjs-proxy/1.0',
        'accept-encoding': 'gzip, deflate, br',
      };

      for (const [k, v] of Object.entries(headers)) {
        const lower = k.toLowerCase();
        if (STRIPPED_REQUEST_HEADERS.has(lower) || v === undefined) continue;
        reqHeaders[lower] = v;
      }
      reqHeaders.host = parsed.host;

      const req = transport.request(
        {
          protocol: parsed.protocol,
          hostname: parsed.hostname,
          port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
          path: `${parsed.pathname}${parsed.search}`,
          method: currentMethod,
          headers: reqHeaders,
        },
        (upstreamRes) => {
          const status = upstreamRes.statusCode || 200;
          const loc = upstreamRes.headers.location;
          if (
            loc &&
            redirectsLeft > 0 &&
            (status === 301 ||
              status === 302 ||
              status === 303 ||
              status === 307 ||
              status === 308)
          ) {
            upstreamRes.resume();
            let nextUrl;
            try {
              nextUrl = new URL(loc, parsed).href;
            } catch {
              resolve({ res: upstreamRes, finalUrl: parsed.href });
              return;
            }
            const nextMethod =
              status === 303 ||
              ((status === 301 || status === 302) && currentMethod === 'POST')
                ? 'GET'
                : currentMethod;
            const nextBody = nextMethod === 'GET' ? null : currentBody;
            attempt(nextUrl, redirectsLeft - 1, nextMethod, nextBody);
            return;
          }

          resolve({ res: upstreamRes, finalUrl: parsed.href });
        }
      );

      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`Upstream request timed out after ${timeoutMs}ms`));
      });
      req.on('error', reject);

      if (currentBody && currentBody.length > 0) {
        req.write(currentBody);
      }
      req.end();
    };

    attempt(targetUrl, maxRedirects, method, body);
  });
}

function copyFilteredHeaders(upstreamHeaders, res, { stripLength = false } = {}) {
  for (const [k, v] of Object.entries(upstreamHeaders)) {
    const lower = k.toLowerCase();
    if (STRIPPED_RESPONSE_HEADERS.has(lower)) continue;
    if (stripLength && (lower === 'content-length' || lower === 'content-encoding')) {
      continue;
    }
    if (v !== undefined) {
      try {
        res.setHeader(k, v);
      } catch {
        // Skip invalid upstream header
      }
    }
  }
}

function toMb(bytes) {
  return Number((bytes / (1024 * 1024)).toFixed(1));
}

function toGb(bytes) {
  return Number((bytes / (1024 * 1024 * 1024)).toFixed(1));
}

/**
 * Create an HTTP server serving static workspace files and wildcard CORS/frame proxy routes.
 * @param {{ rootDir?: string, proxyPrefix?: string, fetchTimeoutMs?: number }} [options]
 * @returns {http.Server}
 */
export function createServer(options = {}) {
  const rootDir = path.resolve(options.rootDir || DEFAULT_ROOT);
  const proxyPrefix = (options.proxyPrefix || DEFAULT_PROXY_PREFIX).replace(
    /\/+$/,
    ''
  );
  const fetchTimeoutMs = options.fetchTimeoutMs ?? 10000;

  const EVENT_LOOP_RESOLUTION_MS = 10;
  const eld = monitorEventLoopDelay({ resolution: EVENT_LOOP_RESOLUTION_MS });
  eld.enable();

  let prevCpu = process.cpuUsage();
  let prevElu = performance.eventLoopUtilization();
  let prevHr = process.hrtime.bigint();
  let lastRateSampleAt = Date.now();
  let cachedRates = {
    delayMeanMs: 0,
    delayP95Ms: 0,
    utilizationPct: 0,
    processCpuPct: 0,
  };
  let requestsTotal = 0;
  let proxyRequestsTotal = 0;
  let inFlight = 0;

  function sampleRates(nowMs) {
    if (nowMs - lastRateSampleAt < 500) return;

    const currentHr = process.hrtime.bigint();
    const elapsedUs = Math.max(1, Number(currentHr - prevHr) / 1000);
    const cpuDelta = process.cpuUsage(prevCpu);
    const processCpuPct = Number(
      (((cpuDelta.user + cpuDelta.system) / elapsedUs) * 100).toFixed(1)
    );

    const eluDelta = performance.eventLoopUtilization(prevElu);
    const utilizationPct = Number((eluDelta.utilization * 100).toFixed(1));

    const hasSamples = eld.count > 0;
    const rawMean =
      hasSamples && Number.isFinite(eld.mean)
        ? eld.mean / 1e6 - EVENT_LOOP_RESOLUTION_MS
        : 0;
    const rawP95 = hasSamples
      ? eld.percentile(95) / 1e6 - EVENT_LOOP_RESOLUTION_MS
      : 0;
    const delayMeanMs = Number(Math.max(0, rawMean).toFixed(2));
    const delayP95Ms = Number(Math.max(0, rawP95).toFixed(2));
    if (hasSamples) eld.reset();

    prevCpu = process.cpuUsage();
    prevElu = performance.eventLoopUtilization();
    prevHr = currentHr;
    lastRateSampleAt = nowMs;
    cachedRates = {
      delayMeanMs,
      delayP95Ms,
      utilizationPct,
      processCpuPct,
    };
  }

  function collectMetrics() {
    const nowMs = Date.now();
    sampleRates(nowMs);

    const mem = process.memoryUsage();
    const heapStats = v8.getHeapStatistics();
    const sysTotalBytes = os.totalmem();
    const sysFreeBytes = os.freemem();
    const sysUsedPct =
      sysTotalBytes > 0
        ? Number(
            (((sysTotalBytes - sysFreeBytes) / sysTotalBytes) * 100).toFixed(1)
          )
        : 0;

    return {
      ok: true,
      timestamp: nowMs,
      runtime: {
        node: process.version,
        pid: process.pid,
        platform: os.platform(),
        arch: os.arch(),
        hostname: os.hostname(),
        uptimeSec: Math.floor(process.uptime()),
        cpuCount: os.cpus().length,
      },
      eventLoop: {
        delayMeanMs: cachedRates.delayMeanMs,
        delayP95Ms: cachedRates.delayP95Ms,
        utilizationPct: cachedRates.utilizationPct,
      },
      cpu: {
        processPct: cachedRates.processCpuPct,
        loadAvg: os.loadavg().map((n) => Number(n.toFixed(2))),
      },
      memory: {
        rssMb: toMb(mem.rss),
        heapUsedMb: toMb(mem.heapUsed),
        heapTotalMb: toMb(mem.heapTotal),
        externalMb: toMb(mem.external),
        heapLimitMb: toMb(heapStats.heap_size_limit),
        sysTotalGb: toGb(sysTotalBytes),
        sysFreeGb: toGb(sysFreeBytes),
        sysUsedPct,
      },
      server: {
        requestsTotal,
        proxyRequestsTotal,
        inFlight,
      },
    };
  }

  const server = http.createServer(async (req, res) => {
    let reqDone = false;
    const onReqDone = () => {
      if (reqDone) return;
      reqDone = true;
      inFlight = Math.max(0, inFlight - 1);
    };
    inFlight += 1;
    res.once('finish', onReqDone);
    res.once('close', onReqDone);

    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    // Wildcard CORS, Server Metrics & Frame Proxy Routes
    if (pathname === proxyPrefix || pathname.startsWith(`${proxyPrefix}/`)) {
      setCorsHeaders(res);

      if (req.method === 'OPTIONS') {
        requestsTotal += 1;
        res.writeHead(204);
        res.end();
        return;
      }

      const subPath = pathname.slice(proxyPrefix.length);

      if (subPath === '/metrics') {
        sendJson(res, 200, collectMetrics());
        return;
      }

      requestsTotal += 1;

      if (subPath === '/health' || subPath === '' || subPath === '/') {
        sendJson(res, 200, {
          ok: true,
          proxy: proxyPrefix,
          version: '1.0.0',
        });
        return;
      }

      let mode = 'raw';
      let rawTarget = reqUrl.searchParams.get('url');

      if (subPath === '/meta') {
        mode = 'meta';
      } else if (subPath === '/frame') {
        mode = 'frame';
      } else if (subPath === '/raw') {
        mode = 'raw';
      } else if (
        subPath.startsWith('/http://') ||
        subPath.startsWith('/https://')
      ) {
        mode = 'raw';
        rawTarget = `${subPath.slice(1)}${reqUrl.search}`;
      } else {
        sendJson(res, 404, { error: `Unknown proxy route: ${subPath}` });
        return;
      }

      const parsedTarget = parseHttpUrl(rawTarget);
      if (!parsedTarget) {
        sendJson(res, 400, {
          error:
            'Missing or invalid "url" query parameter. Only http:// and https:// URLs are allowed.',
        });
        return;
      }

      proxyRequestsTotal += 1;

      try {
        const reqBody =
          req.method === 'GET' || req.method === 'HEAD'
            ? null
            : await readStreamLimited(req, 5 * 1024 * 1024);

        const { res: upstreamRes, finalUrl } = await fetchUpstream(
          parsedTarget.href,
          {
            method: mode === 'meta' ? 'GET' : req.method || 'GET',
            headers: req.headers,
            body: mode === 'meta' ? null : reqBody,
            timeoutMs: mode === 'meta' ? Math.min(8000, fetchTimeoutMs) : fetchTimeoutMs,
          }
        );

        const contentType = String(upstreamRes.headers['content-type'] || '');

        if (mode === 'meta') {
          const rawBuf = await readStreamLimited(upstreamRes, 512 * 1024);
          const decodedBuf = decompressBuffer(
            rawBuf,
            upstreamRes.headers['content-encoding']
          );
          const html = decodedBuf.toString('utf8');
          const meta = extractMetadataFromHtml(html, finalUrl, proxyPrefix);
          sendJson(res, 200, {
            url: parsedTarget.href,
            finalUrl,
            title: meta.title,
            faviconUrl: meta.faviconUrl,
            proxiedFaviconUrl: meta.proxiedFaviconUrl,
            contentType,
          });
          return;
        }

        if (
          mode === 'frame' &&
          (/text\/html/i.test(contentType) ||
            /application\/xhtml\+xml/i.test(contentType))
        ) {
          const rawBuf = await readStreamLimited(
            upstreamRes,
            10 * 1024 * 1024
          );
          const decodedBuf = decompressBuffer(
            rawBuf,
            upstreamRes.headers['content-encoding']
          );
          const rewritten = rewriteHtmlForFrame(
            decodedBuf.toString('utf8'),
            finalUrl,
            proxyPrefix
          );
          const outBuf = Buffer.from(rewritten, 'utf8');
          copyFilteredHeaders(upstreamRes.headers, res, { stripLength: true });
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Content-Length', outBuf.length);
          res.writeHead(upstreamRes.statusCode || 200);
          res.end(outBuf);
          return;
        }

        // Raw stream passthrough (favicons, assets, APIs, non-HTML frame responses)
        copyFilteredHeaders(upstreamRes.headers, res);
        res.writeHead(upstreamRes.statusCode || 200);
        upstreamRes.pipe(res);
      } catch (err) {
        sendJson(res, 502, {
          error: `Upstream fetch failed: ${err.message}`,
          url: parsedTarget.href,
        });
      }
      return;
    }

    requestsTotal += 1;

    // Static File Serving
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    if (pathname === '/') {
      res.writeHead(302, { Location: '/examples/full-desktop.html' });
      res.end();
      return;
    }

    const rawPathPart = (req.url || '/').split('?')[0];
    let decodedRawPath;
    try {
      decodedRawPath = decodeURIComponent(rawPathPart);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(decodedRawPath)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    const fullPath = path.resolve(rootDir, `.${decodedRawPath}`);
    if (fullPath !== rootDir && !fullPath.startsWith(`${rootDir}${path.sep}`)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    fs.stat(fullPath, (statErr, stats) => {
      if (statErr) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const targetFile = stats.isDirectory()
        ? path.join(fullPath, 'index.html')
        : fullPath;

      fs.readFile(targetFile, (readErr, data) => {
        if (readErr) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
          return;
        }

        const ext = path.extname(targetFile).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'Content-Length': data.length,
        });
        if (req.method === 'HEAD') {
          res.end();
        } else {
          res.end(data);
        }
      });
    });
  });

  server.on('close', () => {
    eld.disable();
  });

  return server;
}

// CLI Entrypoint
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  let port = Number.parseInt(process.env.PORT || '8080', 10);
  let host = process.env.HOST || '127.0.0.1';

  for (let i = 2; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if ((arg === '--port' || arg === '-p') && process.argv[i + 1]) {
      port = Number.parseInt(process.argv[++i], 10);
    } else if ((arg === '--host' || arg === '-h') && process.argv[i + 1]) {
      host = process.argv[++i];
    }
  }

  const server = createServer({ rootDir: DEFAULT_ROOT });
  server.listen(port, host, () => {
    const addr = server.address();
    const boundPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log(
      `xwmjs dev server listening at http://${host}:${boundPort}/ (proxy: ${DEFAULT_PROXY_PREFIX}/*, metrics: ${DEFAULT_PROXY_PREFIX}/metrics)`
    );
  });
}
