/**
 * 本地后端服务（批量抠图 & 场景换图工作台）
 *
 * 启动：node server/api-server.mjs
 * 端口：8787（仅监听 127.0.0.1）
 */

// ⚠ 必须排第一个：接管 console，把业务模块启动期输出一并落盘
import { installLogger, createLogger, logConfig } from './logger.mjs';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';

import {
  listTaskTypes, startTask, resumeTask, getTaskStatus, stopTask, pauseTask, continueTask, requeueTask,
  listTaskJobs, listTaskLog, saveTaskConfig, getTaskConfig, listTaskConfigs,
} from './task-runner.mjs';
import { IMAGE_EXTS as CUTOUT_IMAGE_EXTS } from './cutout-task.mjs'; // 同时完成 cutout 任务注册
import { cutoutDirs, loadCutoutSettings, saveCutoutSettings, SETTINGS_DEFAULTS, ASK_CONCURRENCY_MIN, ASK_CONCURRENCY_MAX } from './cutout-settings.mjs';
import { outputNameIn as cutoutOutputNameIn, outputCandidates as cutoutOutputCandidates, contentTypeOf as cutoutContentTypeOf } from './cutout-output.mjs';
import { runCutoutProbe } from './cutout-probe.mjs';
import { pullState, runPull, savePullConfig, openTaojinOrders } from './cutout-pull.mjs';
import { cutoutAskConfigStatus, saveCutoutAskConfig, testCutoutAskVlm, listCutoutAskModels, CUTOUT_ASK_CHANNELS, REASONING_EFFORTS } from './cutout-ask-vlm.mjs';
import { skcRegistrySummary } from './cutout-skc.mjs';
import { loadRatios, saveRatio, ratioFor } from './cutout-ratio.mjs';
import { loadBleed, setBleedFlag, setBleedMode, BLEED_MODES, DEFAULT_BLEED_MODE, applyBleed, removeBleed, orderDimsMap, nobleedFileFor, nobleedCandidates, BLEED_CM } from './cutout-bleed.mjs';
import { listRefs, saveRef, removeRef, clearRefs, MAX_REF_PER_IMAGE, MAX_REF_BYTES as MAX_CUTOUT_REF_BYTES } from './cutout-refs.mjs';
import { loadTimings as loadCutoutTimings } from './cutout-timing.mjs';
import { loadAudit, auditDir } from './cutout-audit.mjs';
import { loadCategoryOverrides, saveCategory } from './cutout-category-override.mjs';
import { getManualPrompt, saveManualPrompt } from './cutout-manual-prompt.mjs';
import { loadCategories, saveCategories, categoryMapFor } from './cutout-categories.mjs';
import { pushState, savePushConfig, sweepPush, skcFromOutFile } from './cutout-upload-bridge.mjs';
import { taojinStatus, importAuth } from './taojin-web.mjs';
import {
  saveSwapInput, swapInputPath, generateSwap, swapOutputPath, sendOutputsToCutout,
  listBasePresets, saveBasePresetFromInput, deleteBasePreset, presetImagePath, updatePresetMeta,
  renameBasePreset, moveBasePreset, exportToDesktop,
} from './pattern-swap.mjs';
import { arkKeyStatus, saveArkKey, DEFAULT_MODEL, SIZES } from './pod-image/config.mjs';
import { ratioOf, readImageInfo as readCutoutImageInfo } from './pod-image/imageinfo.mjs';
import { DEFAULT_DOUBAO_RATIO as CUTOUT_DEFAULT_RATIO, doubaoStatus, openChat as openDoubaoChat, listDoubaoAccounts, saveDoubaoAccounts } from './doubao-web.mjs';
import { loadRuntimeSettings, saveRuntimeSettings, resolveChromePath, resolveTaojinRuntime } from './runtime-settings.mjs';
import { findChromeExecutable } from './browser-instance.mjs';

const log = installLogger({ name: 'app' });
const httpLog = createLogger('http');
const LOG = logConfig();

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 8787);
const SERVER_STARTED_AT = new Date().toISOString();

const ALLOWED_ORIGINS = new Set([
  'http://localhost:5173', 'http://127.0.0.1:5173',
  'http://localhost:4173', 'http://127.0.0.1:4173',
  `http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`,
]);

/** 生产/绿色便携版静态前端目录（dist/index.html 存在时，同端口直接提供网页，无需再起 Vite） */
const DIST_DIR = path.resolve(process.cwd(), 'dist');
const DIST_INDEX = path.join(DIST_DIR, 'index.html');
const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

/** 托管构建好的前端静态资源（含 SPA 路由回退）；未命中或 dist 不存在返回 false */
function tryServeDist(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (pathname.startsWith('/api/')) return false;
  if (!fs.existsSync(DIST_INDEX)) return false;

  let rel = '/';
  try { rel = decodeURIComponent(pathname || '/'); } catch { return false; }
  const cleanRel = rel.replace(/^\/+/, '');
  const candidate = cleanRel ? path.resolve(DIST_DIR, cleanRel) : DIST_INDEX;
  if (candidate !== DIST_DIR && !candidate.startsWith(DIST_DIR + path.sep)) return false;

  let target = null;
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    target = candidate;
  } else if (!path.extname(cleanRel)) {
    // Vue Router History 模式路由（/pod/cutout、/pod/pattern、/settings 等）回退到 index.html
    target = DIST_INDEX;
  } else {
    return false;
  }

  const ext = path.extname(target).toLowerCase();
  const mime = STATIC_MIME[ext] || 'application/octet-stream';
  const cache = target.startsWith(path.join(DIST_DIR, 'assets') + path.sep)
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';
  const buf = fs.readFileSync(target);
  res.writeHead(200, { 'Content-Type': mime, 'Content-Length': buf.length, 'Cache-Control': cache });
  res.end(req.method === 'HEAD' ? undefined : buf);
  return true;
}

const TOKEN_FILE = path.join(process.cwd(), 'data', 'api-token.txt');
function loadApiToken() {
  try {
    const t = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    if (t.length >= 16) return t;
  } catch { /* 首次运行，下面生成 */ }
  const t = crypto.randomBytes(24).toString('hex');
  try {
    fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
    fs.writeFileSync(TOKEN_FILE, t, { mode: 0o600 });
  } catch (e) {
    console.error('[auth] 令牌写入失败:', e.message);
  }
  return t;
}

const API_TOKEN = loadApiToken();

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function corsHeaders(origin) {
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'Content-Type, X-API-Token',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  };
}

function json(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

const MAX_BODY_BYTES = 1024 * 1024;

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY_BYTES) throw new ApiError(413, `请求体过大（上限 ${MAX_BODY_BYTES} 字节）`);
    chunks.push(c);
  }
  if (!chunks.length) return {};
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new ApiError(400, `请求体不是合法 JSON（${e.message}）；原文前 120 字符：${text.slice(0, 120)}`);
  }
}

async function readRawBody(req, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > maxBytes) throw new ApiError(413, `文件超过 ${Math.round(maxBytes / 1048576)}MB 上限`);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

function stripAbsPaths(msg) {
  return String(msg ?? '')
    .replace(/[A-Za-z]:[\\/][^\s，。；,;"']*/g, (m) => path.basename(m))
    .replace(/(^|[\s（(])\/(?:[^\s，。；,;"'/]+\/)+[^\s，。；,;"')]*/g, (_m, p1) => `${p1}${path.basename(_m)}`);
}

function openFolderInExplorer(relOrAbs) {
  const abs = path.resolve(relOrAbs);
  const root = process.cwd();
  if (!abs.startsWith(root)) throw new ApiError(400, '拒绝打开项目目录之外的路径');
  fs.mkdirSync(abs, { recursive: true });
  const cmd = process.platform === 'win32' ? 'explorer' : (process.platform === 'darwin' ? 'open' : 'xdg-open');
  try {
    const child = spawn(cmd, [abs], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  } catch (e) {
    throw new ApiError(500, `打开目录失败：${stripAbsPaths(e.message ?? '未知错误')}`);
  }
  return { ok: true, dir: path.relative(root, abs).replace(/\\/g, '/') };
}

/* ── 自动抠图状态聚合 ──────────────────────────────────────────────── */

function cutoutOrderMeta(inAbs) {
  const map = new Map();
  try {
    const idx = JSON.parse(fs.readFileSync(path.join(inAbs, 'index.json'), 'utf8'));
    let ordersArr = [];
    try {
      const o = JSON.parse(fs.readFileSync(path.join(inAbs, 'orders.json'), 'utf8'));
      if (Array.isArray(o)) ordersArr = o;
      else if (Array.isArray(o?.orders)) ordersArr = o.orders;
    } catch { /* 没有 orders.json 就只靠 index 里的精简字段 */ }
    const ordersByNo = new Map();
    for (const o of ordersArr) {
      const k = o?.orderNo ?? o?.id;
      if (k != null) ordersByNo.set(k, o);
    }
    for (const im of idx?.images ?? []) {
      if (!im?.file) continue;
      map.set(im.file, {
        kind: im.kind ?? null,
        size: im.width && im.height ? `${im.width}×${im.height}` : null,
        items: (im.orders ?? []).map((o) => {
          const full = ordersByNo.get(o.orderNo) ?? {};
          return {
            orderNo: o.orderNo ?? full.orderNo ?? null,
            shopName: full.shopName ?? null,
            skuId: o.skuId ?? full.skuId ?? null,
            skcId: full.skcId ?? null,
            spec: o.spec ?? null,
            quantity: full.quantity ?? null,
            title: full.title ?? null,
            platformName: full.platformName ?? null,
            imageFiles: Array.isArray(full.imageFiles) ? full.imageFiles : null,
          };
        }),
      });
    }
  } catch { /* 账本缺失或损坏：列表照常展示 */ }
  return map;
}

function cutoutPromptOf(promptAbs, stem) {
  const p = path.join(promptAbs, `${stem}.prompt.txt`);
  try {
    const s = fs.statSync(p);
    const text = fs.readFileSync(p, 'utf8');
    const MAX = 4000;
    return {
      chars: text.length,
      text: text.length > MAX ? `${text.slice(0, MAX)}…` : text,
      truncated: text.length > MAX,
      mtimeMs: s.mtimeMs,
    };
  } catch { return null; }
}

function cutoutState() {
  const { inputDir: inAbs, outDir: outAbs, promptDir: promptAbs } = cutoutDirs();
  const entries = fs.existsSync(inAbs)
    ? fs.readdirSync(inAbs, { withFileTypes: true })
      .filter((e) => e.isFile() && CUTOUT_IMAGE_EXTS.has(path.extname(e.name).toLowerCase()))
    : [];
  const metaOf = cutoutOrderMeta(inAbs);
  const catOf = categoryMapFor(inAbs);
  const overrides = loadCategoryOverrides().categories;
  const outFiles = fs.existsSync(outAbs) ? fs.readdirSync(outAbs) : [];
  const ratioOverrides = loadRatios().ratios;
  const bleedReg = loadBleed();
  const bleedFlags = bleedReg.items;
  const bleedModes = bleedReg.modes;
  const bleedDims = orderDimsMap(inAbs);
  const audits = loadAudit().items;
  const timings = loadCutoutTimings();
  const st = getTaskStatus();
  const isCutout = st.taskType === 'cutout';
  const runningThis = !!st.running && isCutout;
  const currentName = runningThis ? String(st.current ?? '') : '';
  const failures = isCutout ? (st.failures ?? []) : [];
  const failOf = (name, stem) => failures.find((f) => String(f.key) === String(name) || String(f.key) === stem) ?? null;

  const items = entries.map((e) => {
    const stem = path.basename(e.name, path.extname(e.name));
    const meta = metaOf.get(e.name) ?? null;
    const autoCat = catOf.get(e.name) ?? null;
    const dims = /^(\d+)×(\d+)$/.exec(meta?.size ?? '') ?? null;
    let srcRatio = dims ? ratioOf(Number(dims[1]), Number(dims[2])) : null;
    if (!srcRatio && !dims) {
      try {
        const info = readCutoutImageInfo(path.join(inAbs, e.name));
        if (info?.width && info?.height) srcRatio = ratioOf(info.width, info.height);
      } catch { /* 读不出就不给参考值 */ }
    }
    const ratio = ratioFor(e.name, CUTOUT_DEFAULT_RATIO);
    let bytes = null;
    let mtimeMs = null;
    try {
      const s = fs.statSync(path.join(inAbs, e.name));
      bytes = s.size;
      mtimeMs = s.mtimeMs;
    } catch { /* 忽略并发删除 */ }
    const outName = cutoutOutputNameIn(outFiles, stem);
    const done = !!outName;
    let outBytes = null;
    let outMtimeMs = null;
    if (outName) {
      try {
        const s = fs.statSync(path.join(outAbs, outName));
        outBytes = s.size;
        outMtimeMs = s.mtimeMs;
      } catch { /* 忽略并发覆盖 */ }
    }
    const fail = failOf(e.name, stem);
    const processing = runningThis && currentName && (currentName === e.name || currentName === stem);
    return {
      name: e.name,
      stem,
      bytes,
      mtimeMs,
      status: done ? 'done' : (fail ? 'failed' : (processing ? 'processing' : 'pending')),
      result: done
        ? { file: outName, bytes: outBytes, mtimeMs: outMtimeMs, thumbUrl: `/api/cutout/state?thumb=${encodeURIComponent(e.name)}` }
        : null,
      srcUrl: `/api/cutout/state?src=${encodeURIComponent(e.name)}`,
      category: (() => {
        const over = overrides[e.name];
        const hit = over ? loadCategories().find((c) => c.name === over) ?? null : autoCat;
        return hit ? { name: hit.name } : null;
      })(),
      categoryAuto: autoCat ? { name: autoCat.name } : null,
      categoryOverridden: !!overrides[e.name],
      failMessage: fail ? stripAbsPaths(fail.message ?? '失败') : null,
      source: meta,
      prompt: cutoutPromptOf(promptAbs, stem),
      manualPrompt: (() => { const m = getManualPrompt(e.name); return m ? { chars: m.length, text: m.length > 4000 ? `${m.slice(0, 4000)}…` : m } : null; })(),
      srcRatio,
      ratio,
      ratioOverridden: !!ratioOverrides[e.name],
      bleed: {
        on: bleedFlags[e.name] === true,
        mode: bleedModes[e.name] === 'mirror' ? 'mirror' : DEFAULT_BLEED_MODE,
        defaultMode: DEFAULT_BLEED_MODE,
        modes: BLEED_MODES,
        applied: !!nobleedFileFor(cutoutDirs().outDir, stem),
        cm: BLEED_CM,
        dims: (() => { const d = bleedDims.get(e.name); return d ? { long: d.long, short: d.short } : null; })(),
      },
      refs: listRefs(stem).map((r) => ({ file: r.file, url: r.url })),
      maxRefs: MAX_REF_PER_IMAGE,
      audit: audits[stem] ?? null,
      timing: timings[stem] ?? null,
    };
  });

  return {
    items,
    counts: {
      total: items.length,
      pending: items.filter((i) => i.status === 'pending').length,
      processing: items.filter((i) => i.status === 'processing').length,
      done: items.filter((i) => i.status === 'done').length,
      failed: items.filter((i) => i.status === 'failed').length,
    },
    dirs: loadCutoutSettings(),
    pull: pullState(),
    push: pushState(),
    task: st.taskType === 'cutout' ? {
      running: st.running, status: st.status, batchId: st.batchId, dryRun: st.dryRun,
      total: st.total, done: st.done, ok: st.ok, skipped: st.skipped, failed: st.failed,
      startedAt: st.startedAt, finishedAt: st.finishedAt,
      pauseRequested: st.pauseRequested, current: st.current, note: st.note,
    } : null,
    checkedAt: new Date().toISOString(),
  };
}

function prunePullIndex(goneNames) {
  if (!goneNames || !goneNames.size) return 0;
  const idxFile = path.join(cutoutDirs().inputDir, 'index.json');
  try {
    if (!fs.existsSync(idxFile)) return 0;
    const raw = JSON.parse(fs.readFileSync(idxFile, 'utf8'));
    if (!Array.isArray(raw?.images)) return 0;
    const before = raw.images.length;
    raw.images = raw.images.filter((x) => !goneNames.has(String(x?.file ?? '')));
    const dropped = before - raw.images.length;
    if (dropped > 0) {
      raw.imageCount = raw.images.length;
      fs.writeFileSync(idxFile, JSON.stringify(raw, null, 2));
    }
    return dropped;
  } catch { return 0; }
}

function removeCutoutItems(names) {
  const { inputDir: inAbs, outDir: outAbs, promptDir: promptAbs } = cutoutDirs();
  const inList = fs.existsSync(inAbs) ? fs.readdirSync(inAbs) : [];
  const removed = [];
  const skipped = [];
  const goneStems = new Set();

  for (const name of names) {
    if (!inList.includes(name) || !CUTOUT_IMAGE_EXTS.has(path.extname(name).toLowerCase())) {
      skipped.push({ name, reason: '收件目录里没有这张图' });
      continue;
    }
    const stem = path.basename(name, path.extname(name));
    const targets = [
      path.join(inAbs, name),
      ...cutoutOutputCandidates(outAbs, stem),
      ...nobleedCandidates(outAbs, stem),
      path.join(outAbs, `${stem}.prompt.txt`),
      path.join(promptAbs, `${stem}.prompt.txt`),
    ];
    const existed = targets.filter((p) => fs.existsSync(p));
    const deleted = [];
    try {
      for (const p of existed) { fs.unlinkSync(p); deleted.push(path.relative(process.cwd(), p).replace(/\\/g, '/')); }
    } catch (e) {
      skipped.push({ name, reason: `删除失败：${stripAbsPaths(e.message ?? '未知错误')}` });
      continue;
    }
    if (deleted.length) { removed.push({ name, files: deleted }); goneStems.add(name); }
  }

  const droppedFromIndex = prunePullIndex(goneStems);
  return { ok: true, removed, skipped, droppedFromIndex };
}

/* ── 二进制图片响应与上传 ─────────────────────────────────────────── */

function streamCutoutSource(res, url, cors) {
  try {
    const name = path.basename(url.searchParams.get('src') ?? '');
    const inAbs = cutoutDirs().inputDir;
    const whitelist = fs.existsSync(inAbs) ? fs.readdirSync(inAbs) : [];
    if (!whitelist.includes(name)) throw new Error(`原图不存在：${name}`);
    if (!CUTOUT_IMAGE_EXTS.has(path.extname(name).toLowerCase())) throw new Error('不是图片');
    const content = fs.readFileSync(path.join(inAbs, name));
    const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.bmp': 'image/bmp' }[path.extname(name).toLowerCase()] ?? 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, 'Content-Length': content.length, 'Cache-Control': 'no-store', ...cors });
    res.end(content);
  } catch {
    json(res, 404, { ok: false, error: '原图不存在', message: '原图不存在' }, cors);
  }
}

function streamCutoutThumb(res, url, cors) {
  try {
    const name = path.basename(url.searchParams.get('thumb') ?? '');
    const stem = path.basename(name, path.extname(name));
    const outAbs = cutoutDirs().outDir;
    const whitelist = fs.existsSync(outAbs) ? fs.readdirSync(outAbs) : [];
    const file = cutoutOutputNameIn(whitelist, stem);
    if (!file) throw new Error(`产物不存在：${stem}.jpg / ${stem}.png`);
    const content = fs.readFileSync(path.join(outAbs, file));
    res.writeHead(200, { 'Content-Type': cutoutContentTypeOf(file), 'Content-Length': content.length, 'Cache-Control': 'no-store', ...cors });
    res.end(content);
  } catch (e) {
    json(res, 404, { ok: false, error: e.message, message: e.message }, cors);
  }
}

async function uploadCutoutRef(req, res, url, cors) {
  try {
    const stem = url.searchParams.get('stem');
    if (!stem) return json(res, 400, { ok: false, error: '缺少 stem（首图主干名）' }, cors);
    const buf = await readRawBody(req, MAX_CUTOUT_REF_BYTES + 1);
    const saved = saveRef(stem, url.searchParams.get('name'), buf);
    return json(res, 200, saved, cors);
  } catch (e) {
    const msg = e?.message ?? '上传失败';
    return json(res, e instanceof ApiError ? e.status : (/上限/.test(msg) ? 413 : 400), { ok: false, error: msg, message: msg }, cors);
  }
}

function streamCutoutRef(res, url, cors) {
  try {
    const stem = url.searchParams.get('stem');
    const file = url.searchParams.get('file');
    const hit = listRefs(stem).find((r) => r.file === path.basename(String(file ?? '')));
    if (!hit) return json(res, 404, { ok: false, error: '参考图不存在' }, cors);
    const content = fs.readFileSync(hit.path);
    const ext = path.extname(hit.path).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.bmp' ? 'image/bmp' : 'image/jpeg';
    res.writeHead(200, { 'Content-Type': mime, 'Content-Length': content.length, 'Cache-Control': 'no-store', ...cors });
    res.end(content);
  } catch (e) {
    const msg = e?.message ?? '读取参考图失败';
    json(res, 500, { ok: false, error: msg, message: msg }, cors);
  }
}

async function uploadCutoutInput(req, res, url, cors) {
  try {
    const rawName = String(url.searchParams.get('name') ?? '').trim();
    const ext = path.extname(rawName).toLowerCase();
    if (!CUTOUT_IMAGE_EXTS.has(ext)) {
      return json(res, 400, { ok: false, error: `不支持的图片格式：${ext || '(无扩展名)'}（支持 jpg/png/webp/bmp）` }, cors);
    }
    const buf = await readRawBody(req, 30 * 1024 * 1024 + 1);
    if (!buf.length) return json(res, 400, { ok: false, error: '图片内容为空' }, cors);
    const inAbs = cutoutDirs().inputDir;
    fs.mkdirSync(inAbs, { recursive: true });
    const stemRaw = path.basename(rawName, ext).replace(/[^\w.\-\u4e00-\u9fa5]/g, '_').slice(0, 64) || 'img';
    let finalName = `${stemRaw}${ext}`;
    if (fs.existsSync(path.join(inAbs, finalName))) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(11, 23);
      finalName = `${stemRaw}_${stamp}${ext}`;
    }
    fs.writeFileSync(path.join(inAbs, finalName), buf);
    return json(res, 200, { ok: true, name: finalName, bytes: buf.length }, cors);
  } catch (e) {
    const msg = e?.message ?? '上传失败';
    return json(res, e instanceof ApiError ? e.status : (/上限/.test(msg) ? 413 : 400), { ok: false, error: msg, message: msg }, cors);
  }
}

function streamSwapInputImage(res, url, cors) {
  try {
    const abs = swapInputPath(url.searchParams.get('file'));
    const content = fs.readFileSync(abs);
    const ext = String(abs).slice(String(abs).lastIndexOf('.')).toLowerCase();
    const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg'
      : ext === '.webp' ? 'image/webp' : ext === '.bmp' ? 'image/bmp' : 'image/png';
    res.writeHead(200, { 'Content-Type': mime, 'Content-Length': content.length, 'Cache-Control': 'no-store', ...cors });
    res.end(content);
  } catch (e) {
    json(res, 404, { ok: false, error: e?.message ?? '读取失败' }, cors);
  }
}

async function uploadSwapImage(req, res, url, cors) {
  try {
    const buf = await readRawBody(req, 30 * 1024 * 1024 + 1);
    return json(res, 200, saveSwapInput(url.searchParams.get('role'), url.searchParams.get('name'), buf), cors);
  } catch (e) {
    const msg = e?.message ?? '上传失败';
    return json(res, e instanceof ApiError ? e.status : (/上限/.test(msg) ? 413 : 400), { ok: false, error: msg, message: msg }, cors);
  }
}

function streamSwapImage(res, url, cors) {
  try {
    const abs = swapOutputPath(url.searchParams.get('file'));
    const content = fs.readFileSync(abs);
    const ext = String(abs).slice(String(abs).lastIndexOf('.')).toLowerCase();
    const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg'
      : ext === '.webp' ? 'image/webp' : 'image/png';
    res.writeHead(200, { 'Content-Type': mime, 'Content-Length': content.length, 'Cache-Control': 'no-store', ...cors });
    res.end(content);
  } catch (e) {
    json(res, 404, { ok: false, error: e?.message ?? '读取失败' }, cors);
  }
}

/* ── 路由表 ──────────────────────────────────────────────────────── */

const routes = {
  /* ── 任务引擎 ── */
  async 'GET /api/tasks'() {
    return { items: listTaskTypes() };
  },
  async 'GET /api/tasks/status'() {
    return getTaskStatus();
  },
  async 'GET /api/task-config'(url) {
    return { items: listTaskConfigs(url.searchParams.get('mallId') || 'local') };
  },
  async 'GET /api/task-config/:type'(url, params) {
    return getTaskConfig(params.type, url.searchParams.get('mallId') || 'local') ?? {};
  },
  async 'POST /api/task-config/:type'(url, params, body = {}) {
    return saveTaskConfig(params.type, body.mallId || 'local', body);
  },
  async 'POST /api/tasks/stop'() {
    return stopTask();
  },
  async 'POST /api/tasks/pause'() {
    return pauseTask();
  },
  async 'POST /api/tasks/continue'() {
    return continueTask();
  },
  async 'POST /api/tasks/requeue'(url, params, body = {}) {
    const items = Array.isArray(body.items) ? body.items : [];
    return requeueTask({ items, options: body.options ?? null, front: body.front !== false });
  },
  async 'GET /api/tasks/jobs'(url) {
    return {
      items: listTaskJobs({
        limit: url.searchParams.get('limit') ?? 20,
        taskType: url.searchParams.get('taskType') || null,
      }),
    };
  },
  async 'GET /api/tasks/log'(url) {
    const p = url.searchParams;
    return {
      items: listTaskLog({
        limit: p.get('limit') ?? 200,
        onlyFailed: p.get('onlyFailed') === '1',
        batchId: p.get('batchId') || null,
        taskType: p.get('taskType') || null,
      }),
    };
  },
  async 'POST /api/tasks/:type/start'(url, params, body = {}) {
    const items = Array.isArray(body.items) ? body.items : [];
    const r = await startTask({
      taskId: params.type,
      getClient: async () => null,
      items,
      options: body.options ?? {},
      dryRun: body.dryRun !== false,
      confirm: body.confirm,
      batchSize: body.batchSize,
    });
    if (!r.started) throw new ApiError(409, r.reason);
    return r;
  },
  async 'POST /api/tasks/resume'(url, params, body = {}) {
    if (!body.batchId) throw new ApiError(400, 'batchId 必填');
    const r = await resumeTask({
      batchId: body.batchId,
      mode: body.mode === 'remaining' ? 'remaining' : 'failed',
      confirm: body.confirm,
      getClient: async () => null,
    });
    if (!r.started) throw new ApiError(409, r.reason);
    return r;
  },

  /* ── 豆包 & Ark ── */
  async 'GET /api/pod-image/settings'() {
    return { ark: arkKeyStatus(), defaultModel: DEFAULT_MODEL, sizes: SIZES };
  },
  async 'POST /api/pod-image/settings'(url, params, body = {}) {
    if (typeof body?.arkApiKey !== 'string') {
      throw new ApiError(400, 'arkApiKey 必须是字符串（传空字符串可清空）');
    }
    return { ark: saveArkKey(body.arkApiKey) };
  },
  async 'GET /api/pod-image/doubao/status'() {
    return doubaoStatus();
  },
  async 'POST /api/pod-image/doubao/open'(url, params, body = {}) {
    return openDoubaoChat({ account: body?.account });
  },
  async 'GET /api/pod-image/doubao/accounts'() {
    const accounts = listDoubaoAccounts();
    const items = await Promise.all(accounts.map(async (a) => {
      try {
        const st = await doubaoStatus(a.id);
        return { ...a, ...st, id: a.id, label: a.label };
      } catch (e) {
        return { ...a, open: false, loggedIn: false, error: String(e?.message ?? e).slice(0, 200) };
      }
    }));
    return { accounts: items };
  },

  /* ── 自动抠图：淘金拉单 / 回填 ── */
  async 'POST /api/cutout/pull'() {
    return runPull({ reason: 'manual' });
  },
  async 'GET /api/cutout/pull/status'() {
    return { ...pullState(), taojin: await taojinStatus(), skc: skcRegistrySummary(cutoutDirs().outDir) };
  },
  async 'POST /api/cutout/pull/settings'(url, params, body = {}) {
    return { config: savePullConfig({ enabled: body?.enabled, intervalMinutes: body?.intervalMinutes, orderStatus: body?.orderStatus }) };
  },
  async 'POST /api/cutout/pull/import-login'(url, params, body = {}) {
    const auth = body?.auth;
    if (typeof auth !== 'string' || !auth.trim()) {
      throw new ApiError(400, '需要 body.auth（taojin_auth 的 JSON 字符串）');
    }
    return importAuth(auth);
  },
  async 'POST /api/cutout/pull/open-login'() {
    return openTaojinOrders();
  },
  async 'POST /api/cutout/push/settings'(url, params, body = {}) {
    return { config: savePushConfig({ enabled: body?.enabled }), state: pushState() };
  },
  async 'POST /api/cutout/push/run'(url, params, body = {}) {
    const only = Array.isArray(body?.only) ? body.only.slice(0, 500).map(String) : undefined;
    const onlySkcs = Array.isArray(body?.skcs)
      ? [...new Set(body.skcs.slice(0, 500).map((s) => skcFromOutFile(String(s))))].filter(Boolean)
      : undefined;
    if (body?.dryRun !== true && only && !only.length) throw new ApiError(400, '确认清单为空');
    if (body?.dryRun !== true && onlySkcs && !onlySkcs.length) throw new ApiError(400, '勾选的图没有对应产物');
    const r = await sweepPush({ dryRun: body?.dryRun === true, reason: 'manual', only, onlySkcs });
    return { ...r, state: pushState() };
  },

  /* ── 自动抠图：配置 / 状态 / 逐张控制 ── */
  async 'GET /api/cutout/settings'() {
    const s = loadCutoutSettings();
    return {
      settings: s,
      resolved: cutoutDirs(),
      defaults: SETTINGS_DEFAULTS,
      limits: { askConcurrencyMin: ASK_CONCURRENCY_MIN, askConcurrencyMax: ASK_CONCURRENCY_MAX },
    };
  },
  async 'POST /api/cutout/settings'(url, params, body = {}) {
    const before = loadCutoutSettings();
    const after = saveCutoutSettings({
      inputDir: body?.inputDir,
      outDir: body?.outDir,
      promptDir: body?.promptDir,
      askConcurrency: body?.askConcurrency,
    });
    const moved = ['inputDir', 'outDir', 'promptDir'].filter((k) => before[k] !== after[k]);
    return {
      settings: after,
      resolved: cutoutDirs(),
      moved: moved.map((k) => ({ key: k, from: before[k], to: after[k] })),
    };
  },
  async 'GET /api/cutout/ask-config'() {
    return { ...cutoutAskConfigStatus(), channels: CUTOUT_ASK_CHANNELS, reasoningEfforts: REASONING_EFFORTS };
  },
  async 'POST /api/cutout/ask-config'(url, params, body = {}) {
    return saveCutoutAskConfig(body);
  },
  async 'POST /api/cutout/ask-config/test'(url, params, body = {}) {
    try {
      return await testCutoutAskVlm(body);
    } catch (e) {
      throw new ApiError(400, String(e?.message ?? e));
    }
  },
  async 'POST /api/cutout/ask-config/models'(url, params, body = {}) {
    try {
      return await listCutoutAskModels(body);
    } catch (e) {
      throw new ApiError(400, String(e?.message ?? e));
    }
  },
  async 'GET /api/settings/runtime'() {
    const runtime = loadRuntimeSettings();
    const effectiveChrome = resolveChromePath();
    const detectedChrome = findChromeExecutable();
    const taojin = resolveTaojinRuntime();
    return {
      runtime,
      effectiveChrome,
      detectedChrome,
      chromeExists: !!effectiveChrome && fs.existsSync(effectiveChrome),
      taojin: { defaultProfile: taojin.defaultProfile, defaultPort: taojin.defaultPort, profile: taojin.profile, port: taojin.port },
      doubaoAccounts: listDoubaoAccounts(),
    };
  },
  async 'POST /api/settings/runtime'(url, params, body = {}) {
    try {
      const runtime = saveRuntimeSettings({
        chromePath: body?.chromePath,
        taojinEnabled: body?.taojinEnabled,
        taojinProfile: body?.taojinProfile,
        taojinPort: body?.taojinPort,
      });
      const doubaoAccounts = Array.isArray(body?.doubaoAccounts)
        ? saveDoubaoAccounts(body.doubaoAccounts)
        : listDoubaoAccounts();
      const effectiveChrome = resolveChromePath();
      const detectedChrome = findChromeExecutable();
      const taojin = resolveTaojinRuntime();
      return {
        ok: true,
        runtime,
        effectiveChrome,
        detectedChrome,
        chromeExists: !!effectiveChrome && fs.existsSync(effectiveChrome),
        taojin: { defaultProfile: taojin.defaultProfile, defaultPort: taojin.defaultPort, profile: taojin.profile, port: taojin.port },
        doubaoAccounts,
      };
    } catch (e) {
      throw new ApiError(400, String(e?.message ?? e));
    }
  },
  async 'POST /api/cutout/send-to-swap'(url, params, body = {}) {
    const rawName = path.basename(String(body?.name ?? ''));
    if (!rawName) throw new ApiError(400, '缺少图片名');
    const stem = path.basename(rawName, path.extname(rawName));
    const outAbs = cutoutDirs().outDir;
    const whitelist = fs.existsSync(outAbs) ? fs.readdirSync(outAbs) : [];
    const outFile = cutoutOutputNameIn(whitelist, stem);
    if (!outFile) throw new ApiError(404, `还没有对应的抠图产物：${stem}`);
    const buf = fs.readFileSync(path.join(outAbs, outFile));
    const saved = saveSwapInput('pattern', outFile, buf);
    return { ...saved, sourceFile: outFile };
  },
  async 'GET /api/cutout/state'() {
    return cutoutState();
  },
  async 'POST /api/cutout/audit'() {
    const inAbs = cutoutDirs().inputDir;
    const byStem = new Map();
    if (fs.existsSync(inAbs)) {
      for (const f of fs.readdirSync(inAbs)) {
        if (!CUTOUT_IMAGE_EXTS.has(path.extname(f).toLowerCase())) continue;
        byStem.set(path.basename(f, path.extname(f)), f);
      }
    }
    const r = await auditDir(cutoutDirs().outDir, (stem) => {
      const name = byStem.get(stem);
      return name ? ratioFor(name, CUTOUT_DEFAULT_RATIO) : CUTOUT_DEFAULT_RATIO;
    });
    return { ok: true, checked: r.checked, failed: r.failed };
  },
  async 'POST /api/cutout/bleed'(url, params, body = {}) {
    const name = path.basename(String(body?.name ?? ''));
    if (!name) throw new ApiError(400, '图片名不能为空');
    const on = body?.on === true;
    const mode = typeof body?.mode === 'string' ? body.mode : undefined;
    if (mode !== undefined && !BLEED_MODES.includes(mode)) throw new ApiError(400, `补边方式只支持 ${BLEED_MODES.join(' / ')}`);
    setBleedFlag(name, on);
    if (on && mode) setBleedMode(name, mode);
    const r = on
      ? await applyBleed({ outDir: cutoutDirs().outDir, inDir: cutoutDirs().inputDir, name, mode })
      : removeBleed({ outDir: cutoutDirs().outDir, name });
    return { ok: true, name, on, applied: !!r.ok, mode: on ? (r.mode ?? mode ?? DEFAULT_BLEED_MODE) : null, message: r.message };
  },
  async 'POST /api/cutout/bleed-mode'(url, params, body = {}) {
    const name = path.basename(String(body?.name ?? ''));
    if (!name) throw new ApiError(400, '图片名不能为空');
    const mode = String(body?.mode ?? '');
    try {
      setBleedMode(name, mode);
    } catch (e) {
      throw new ApiError(400, String(e?.message ?? e));
    }
    const r = await applyBleed({ outDir: cutoutDirs().outDir, inDir: cutoutDirs().inputDir, name, mode });
    return { ok: true, name, mode, applied: !!r.ok, message: r.message };
  },
  async 'POST /api/cutout/ratio'(url, params, body = {}) {
    try {
      return { ok: true, ...saveRatio(body?.name, body?.ratio ?? null) };
    } catch (e) {
      throw new ApiError(400, String(e?.message ?? e));
    }
  },
  async 'POST /api/cutout/category'(url, params, body = {}) {
    try {
      return { ok: true, ...saveCategory(body?.name, body?.category ?? null) };
    } catch (e) {
      throw new ApiError(400, String(e?.message ?? e));
    }
  },
  async 'POST /api/cutout/manual-prompt'(url, params, body = {}) {
    try {
      return { ok: true, ...saveManualPrompt({ name: body?.name, prompt: body?.prompt }) };
    } catch (e) {
      throw new ApiError(400, String(e?.message ?? e));
    }
  },
  async 'GET /api/cutout/categories'() {
    return { ok: true, categories: loadCategories() };
  },
  async 'POST /api/cutout/categories'(url, params, body = {}) {
    try {
      return { ok: true, categories: saveCategories(body?.categories) };
    } catch (e) {
      throw new ApiError(400, String(e?.message ?? e));
    }
  },
  async 'POST /api/cutout/ref/remove'(url, params, body = {}) {
    const stem = body.stem ?? params.stem;
    const file = body.file ?? params.file;
    if (!stem || !file) throw new ApiError(400, '缺少 stem / file');
    return removeRef(stem, file);
  },
  async 'POST /api/cutout/open-folder'(url, params, body = {}) {
    const kind = String(body?.kind ?? '');
    const target = {
      input: cutoutDirs().inputDir,
      out: cutoutDirs().outDir,
      prompt: cutoutDirs().promptDir,
    }[kind];
    if (!target) throw new ApiError(400, 'kind 只接受 input / out / prompt');
    return openFolderInExplorer(target);
  },
  async 'POST /api/cutout/remove'(url, params, body = {}) {
    const names = Array.isArray(body?.names) ? body.names.map((n) => path.basename(String(n))) : [];
    if (!names.length) throw new ApiError(400, '缺少 names');
    const r = removeCutoutItems(names);
    for (const n of names) clearRefs(path.basename(n, path.extname(n)));
    return r;
  },
  async 'POST /api/cutout/probe'(url, params, body = {}) {
    let imagePath;
    if (body?.image) {
      const name = path.basename(String(body.image));
      const inAbs = cutoutDirs().inputDir;
      const listed = fs.existsSync(inAbs) ? fs.readdirSync(inAbs) : [];
      if (!listed.includes(name) || !CUTOUT_IMAGE_EXTS.has(path.extname(name).toLowerCase())) {
        throw new ApiError(400, `收件目录里没有这张图：${name}`);
      }
      imagePath = path.join(inAbs, name);
    }
    return runCutoutProbe({ imagePath });
  },

  /* ── 套图（Pattern Swap）── */
  async 'POST /api/pattern-swap/generate'(url, params, body = {}) {
    const baseName = body?.baseName;
    const patternName = body?.patternName;
    if (!baseName || !patternName) throw new ApiError(400, '缺少 baseName / patternName');
    const r = await generateSwap({
      baseName,
      patternName,
      prompt: body?.prompt,
      ratio: String(body?.ratio ?? '自动'),
    });
    return { ...r, url: '/api/pattern-swap/image?file=' + encodeURIComponent(r.file) };
  },
  async 'GET /api/pattern-swap/presets'() {
    return { items: listBasePresets() };
  },
  async 'POST /api/pattern-swap/presets/from-base'(_url, _params, body = {}) {
    return saveBasePresetFromInput(body.baseName, body.name);
  },
  async 'POST /api/pattern-swap/presets/move'(_url, _params, body = {}) {
    return moveBasePreset(body.file, Number(body.dir) < 0 ? -1 : 1);
  },
  async 'POST /api/pattern-swap/presets/rename'(_url, _params, body = {}) {
    return renameBasePreset(body.file, body.name);
  },
  async 'POST /api/pattern-swap/presets/meta'(_url, _params, body = {}) {
    return updatePresetMeta(body.file, { tag: body.tag, starred: body.starred, touch: body.touch });
  },
  async 'POST /api/pattern-swap/presets/delete'(_url, _params, body = {}) {
    return deleteBasePreset(body.file);
  },
  async 'POST /api/pattern-swap/export-desktop'(_url, _params, body = {}) {
    const files = Array.isArray(body.files) ? body.files : [];
    const r = exportToDesktop(files);
    return { ok: true, ...r, count: r.saved.length };
  },
  async 'POST /api/pattern-swap/send-to-cutout'(url, params, body = {}) {
    return sendOutputsToCutout(body?.files ?? []);
  },
};

function matchRoute(method, pathname) {
  for (const [key, handler] of Object.entries(routes)) {
    const [m, pattern] = key.split(' ');
    if (m !== method) continue;
    const patParts = pattern.split('/');
    const urlParts = pathname.split('/');
    if (patParts.length !== urlParts.length) continue;

    const params = {};
    let ok = true;
    for (let i = 0; i < patParts.length; i++) {
      const p = patParts[i];
      if (p.startsWith(':')) {
        let decoded;
        try { decoded = decodeURIComponent(urlParts[i]); } catch { ok = false; break; }
        params[p.slice(1)] = decoded;
      } else if (p !== urlParts[i]) { ok = false; break; }
    }
    if (ok) return { handler, params };
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  if (LOG.http) {
    const startedAt = Date.now();
    res.on('finish', () => {
      const line = `${req.method} ${req.url ?? '/'} → ${res.statusCode} ${Date.now() - startedAt}ms`;
      if (res.statusCode >= 500) httpLog.error(line);
      else if (res.statusCode >= 400) httpLog.warn(line);
      else httpLog.debug(line);
    });
  }

  const cors = corsHeaders(req.headers.origin);
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const origin = req.headers.origin;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      return res.end();
    }
    // 绿色免安装版：非 /api/* 的页面与静态资源直接由后端托管（无需启动 Vite）
    if (tryServeDist(req, res, url.pathname)) return;
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return json(res, 403, { ok: false, error: '来源不允许', message: '来源不允许' }, cors);
    }
    if (url.pathname === '/api/handshake') {
      return json(res, 200, { token: API_TOKEN }, cors);
    }
    if (url.pathname === '/api/health') {
      return json(res, 200, { ok: true, startedAt: SERVER_STARTED_AT, pid: process.pid }, cors);
    }
    if (req.headers['x-api-token'] !== API_TOKEN) {
      return json(res, 401, { ok: false, error: '缺少或错误的 X-API-Token', message: '缺少或错误的 X-API-Token' }, cors);
    }

    // 二进制图片通道
    if (url.pathname === '/api/cutout/state' && url.searchParams.get('thumb')) {
      return streamCutoutThumb(res, url, cors);
    }
    if (url.pathname === '/api/cutout/state' && url.searchParams.get('src')) {
      return streamCutoutSource(res, url, cors);
    }
    if (url.pathname === '/api/cutout/upload' && req.method === 'POST') {
      return uploadCutoutInput(req, res, url, cors);
    }
    if (url.pathname === '/api/cutout/ref') {
      return req.method === 'POST' ? uploadCutoutRef(req, res, url, cors) : streamCutoutRef(res, url, cors);
    }
    if (url.pathname === '/api/pattern-swap/upload' && req.method === 'POST') {
      return uploadSwapImage(req, res, url, cors);
    }
    if (url.pathname === '/api/pattern-swap/input-image') {
      return streamSwapInputImage(res, url, cors);
    }
    if (url.pathname === '/api/pattern-swap/image') {
      return streamSwapImage(res, url, cors);
    }
    if (url.pathname === '/api/pattern-swap/preset-image') {
      try {
        const abs = presetImagePath(url.searchParams.get('file'));
        const buf = fs.readFileSync(abs);
        const ext = String(abs).slice(String(abs).lastIndexOf('.')).toLowerCase();
        const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.bmp' ? 'image/bmp' : 'image/jpeg';
        res.writeHead(200, { 'Content-Type': mime, 'Content-Length': buf.length, 'Cache-Control': 'no-store', ...cors });
        return res.end(buf);
      } catch (e) {
        return json(res, 404, { ok: false, error: e?.message ?? '读取失败' }, cors);
      }
    }

    const hit = matchRoute(req.method, url.pathname);
    if (!hit) return json(res, 404, { ok: false, error: 'Not Found', message: 'Not Found' }, cors);

    const body = req.method === 'POST' ? await readBody(req) : {};
    const result = await hit.handler(url, hit.params, body);
    json(res, 200, result, cors);
  } catch (e) {
    const status = e instanceof ApiError ? e.status : 500;
    console.error(`[unhandled ${req.method} ${req.url}]`, e);
    const ACTIONABLE = /登录过期|请重新登录|未登录|未配置|超时|限流|频率|豆包|淘金|API/i;
    const text = e?.message ?? '';
    const msg = status !== 500 ? text : (ACTIONABLE.test(text) ? text.slice(0, 240) : '内部错误');
    try {
      if (!res.headersSent) json(res, status, { ok: false, error: msg, message: msg }, cors);
      else res.end();
    } catch { /* 忽略 */ }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`API server: http://${HOST}:${PORT}（仅本机可访问）`);
  log.info(`启动完成 · node ${process.version} pid=${process.pid}`);
  log.info(`cwd=${process.cwd()}`);
});
