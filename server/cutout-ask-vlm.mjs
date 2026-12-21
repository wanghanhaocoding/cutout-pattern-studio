/**
 * 批量抠图 · 提示词反推通道（OpenAI 兼容 VLM API）
 *
 * 直接调用可配置（地址 / Key / 模型 / 推理强度）的 OpenAI 兼容视觉模型 API 看图写提示词。
 *
 * 配置存放：沿用 server/pod-image/config.mjs 的 data/ai-config.json（0o600，同一份
 * 「AI 密钥」文件）。字段：
 *   cutoutAskBaseUrl         —— 反推 API 地址（OpenAI 兼容：POST {baseUrl}/chat/completions）
 *   cutoutAskModel           —— 反推用的模型名
 *   cutoutAskReasoningEffort —— 推理强度：'low' | 'medium'（默认）| 'high'
 *   cutoutAskApiKey          —— 反推 API Key（绝不回显明文，只回「配没配」）
 * 优先级：环境变量 > 配置文件 > 默认值
 * （CUTOUT_ASK_BASE_URL / CUTOUT_ASK_MODEL / CUTOUT_ASK_REASONING_EFFORT / CUTOUT_ASK_API_KEY）。
 */

import fs from 'node:fs';
import path from 'node:path';

import { readConfigFile, AI_CONFIG_FILE, ensureAiConfigFile } from './pod-image/config.mjs';
import { isUpstreamTransient, UPSTREAM_TRANSIENT } from './pod-image/prompt.mjs';

/** 反推通道：免配置直出（零 API Key 开箱即用）| 外部 VLM API（高精度可配置） */
export const CUTOUT_ASK_CHANNELS = Object.freeze([
  { value: 'direct', label: '免配置直出（无需 API Key，由豆包直接看图抠图）' },
  { value: 'vlm', label: '外部 VLM API 看图反推（高精度，可配置 OpenAI 兼容模型）' },
]);
export const DEFAULT_CUTOUT_ASK_CHANNEL = 'direct';

function normalizeChannel(raw) {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'direct' || v === 'vlm') return v;
  return null;
}

/** 推理强度档位：覆盖主流 OpenAI 兼容协议取值（空串 = 不传该字段，跟随模型默认） */
export const REASONING_EFFORTS = Object.freeze(['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh']);
export const DEFAULT_REASONING_EFFORT = 'medium';

const MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.bmp': 'image/bmp',
};

function effortOf(raw, fallback = DEFAULT_REASONING_EFFORT) {
  if (raw === undefined || raw === null) return fallback;
  const v = String(raw).trim().toLowerCase();
  if (v === '') return '';
  // 允许白名单及合法的自定义档位名（如未来模型的 max/ultra），避免新档位被硬编码拦掉
  return /^[a-z0-9_-]{1,24}$/.test(v) ? v : fallback;
}

/**
 * 规范化 OpenAI 兼容的 Base URL：
 *   1) 去掉末尾多余斜杠
 *   2) 若用户粘贴了完整接口（.../chat/completions 或 .../models），自动剥掉后缀
 *   3) 若只填了根域名（如 https://api.example.com，无路径），自动补全 /v1
 */
export function normalizeVlmBaseUrl(raw) {
  let u = String(raw ?? '').trim().replace(/\/+$/, '');
  if (!u) return '';
  u = u.replace(/\/(?:chat\/completions|models)$/i, '');
  try {
    const parsed = new URL(u);
    if (!parsed.pathname || parsed.pathname === '/') {
      u = `${u}/v1`;
    }
  } catch { /* 非法 URL 留给后续 fetch 报错 */ }
  return u;
}

/**
 * 解析「反推」整条配置：通道 + 外部 VLM 的地址 / Key / 模型 / 推理强度。
 * 任何异常都不抛——文件缺失/损坏一律回默认值，由 missing 列出还缺什么。
 */
export function resolveCutoutAskConfig() {
  let cfg = {};
  try { cfg = readConfigFile(); } catch { cfg = {}; }
  const envOf = (k) => String(process.env[k] ?? '').trim();
  const fileOf = (k) => String(cfg?.[k] ?? '').trim();
  const pick = (ek, fk) => envOf(ek) || fileOf(fk);

  const baseUrl = normalizeVlmBaseUrl(pick('CUTOUT_ASK_BASE_URL', 'cutoutAskBaseUrl'));
  const model = pick('CUTOUT_ASK_MODEL', 'cutoutAskModel');
  const apiKeyEnv = envOf('CUTOUT_ASK_API_KEY');
  const apiKeyFile = fileOf('cutoutAskApiKey');
  const apiKey = apiKeyEnv || apiKeyFile || null;
  const keySource = apiKeyEnv ? 'env' : (apiKeyFile ? 'file' : null);
  // 通道优先级：显式配置（环境变量 / 文件） > 已有完整 VLM 凭据时自动沿用 vlm > 默认 direct（零配置可用）
  const explicitChannel = normalizeChannel(envOf('CUTOUT_ASK_CHANNEL')) ?? normalizeChannel(fileOf('cutoutAskChannel'));
  const vlmReady = !!(baseUrl && apiKey && model);
  const channel = explicitChannel ?? (vlmReady ? 'vlm' : DEFAULT_CUTOUT_ASK_CHANNEL);
  const effortEnv = process.env.CUTOUT_ASK_REASONING_EFFORT;
  const effortFile = cfg?.cutoutAskReasoningEffort;
  const reasoningEffort = effortEnv !== undefined
    ? effortOf(effortEnv, DEFAULT_REASONING_EFFORT)
    : (effortFile !== undefined ? effortOf(effortFile, DEFAULT_REASONING_EFFORT) : DEFAULT_REASONING_EFFORT);
  const timeoutMs = Number(pick('CUTOUT_ASK_TIMEOUT_MS', 'cutoutAskTimeoutMs')) || 240000;

  const missing = [];
  if (channel === 'vlm') {
    if (!baseUrl) missing.push('反推 API 地址');
    if (!apiKey) missing.push('反推 API Key');
    if (!model) missing.push('反推模型');
  }
  return {
    channel, baseUrl, model, apiKey, keySource, reasoningEffort, timeoutMs, missing, configured: missing.length === 0,
  };
}

/** 给接口用的状态：只说配没配、缺什么、从哪来，绝不回显 key 明文 */
export function cutoutAskConfigStatus() {
  const c = resolveCutoutAskConfig();
  return {
    channel: c.channel,
    baseUrl: c.baseUrl || '',
    model: c.model || '',
    reasoningEffort: c.reasoningEffort,
    keyConfigured: !!c.apiKey,
    keySource: c.keySource,
    missing: c.missing,
    hint: c.missing.length
      ? `VLM 反推未配置完整（缺 ${c.missing.join(' / ')}）：在「设置」页填写，或设环境变量 CUTOUT_ASK_BASE_URL / CUTOUT_ASK_API_KEY / CUTOUT_ASK_MODEL`
      : null,
  };
}

/**
 * 局部更新反推配置（只改传进来的字段）。apiKey 传空字符串 = 清空，不传 = 不动。
 * 与 saveArkKey 同一份文件、同一个 0o600 权限。
 */
export function saveCutoutAskConfig(patch = {}) {
  ensureAiConfigFile();
  let cfg = {};
  try { cfg = readConfigFile(); } catch { cfg = {}; }
  const p = patch && typeof patch === 'object' ? patch : {};

  if (p.channel !== undefined) {
    cfg.cutoutAskChannel = normalizeChannel(p.channel) ?? DEFAULT_CUTOUT_ASK_CHANNEL;
  }
  if (p.baseUrl !== undefined) {
    const v = normalizeVlmBaseUrl(p.baseUrl);
    if (v) cfg.cutoutAskBaseUrl = v; else delete cfg.cutoutAskBaseUrl;
  }
  if (p.model !== undefined) {
    const v = String(p.model ?? '').trim();
    if (v) cfg.cutoutAskModel = v; else delete cfg.cutoutAskModel;
  }
  if (p.reasoningEffort !== undefined) {
    cfg.cutoutAskReasoningEffort = effortOf(p.reasoningEffort, cfg.cutoutAskReasoningEffort ?? DEFAULT_REASONING_EFFORT);
  }
  if (p.apiKey !== undefined) {
    const v = String(p.apiKey ?? '').trim();
    if (v) cfg.cutoutAskApiKey = v; else delete cfg.cutoutAskApiKey;
  }

  const tmp = `${AI_CONFIG_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, AI_CONFIG_FILE);
  return cutoutAskConfigStatus();
}

/** 本地图片 → base64 data URI（格式不认得时按 jpeg 兜底，不因扩展名生僻直接报错） */
function toDataUri(filePath) {
  const abs = path.resolve(filePath);
  const mime = MIME[path.extname(abs).toLowerCase()] || 'image/jpeg';
  return `data:${mime};base64,${fs.readFileSync(abs).toString('base64')}`;
}

/** 可被 shouldAbort 提前打断的等待（停止任务时不必干等下一次重试），同 askCodex 的实现 */
async function waitOrAbort(ms, shouldAbort) {
  let left = Math.max(0, Number(ms) || 0);
  while (left > 0) {
    if (shouldAbort?.()) return false;
    await new Promise((r) => setTimeout(r, Math.min(500, left)));
    left -= 500;
  }
  return !shouldAbort?.();
}

/** 从错误响应体里提炼简短可读原因（Cloudflare/Nginx HTML 错误页直接抽 <title>，避免打印满屏 HTML 注释） */
function summarizeErrorBody(text, maxLen = 300) {
  const raw = String(text ?? '').trim();
  if (/^\s*(?:<!doctype\s+html|<html|<!--)/i.test(raw)) {
    const title = raw.match(/<title[^>]*>([^<]{1,160})<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim();
    if (title) return `网关返回 HTML 错误页：${title}`;
    return '网关返回 HTML 错误页（通常是上游处理超 60s 被 Cloudflare/代理切断）';
  }
  return raw.replace(/\s+/g, ' ').slice(0, maxLen);
}

/** 提取单条 OpenAI message/delta.content 里的纯文本（兼容字符串与多模态数组） */
function extractTextContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((p) => (typeof p === 'string' ? p : (p?.type === 'text' ? String(p?.text ?? '') : '')))
      .join('');
  }
  return '';
}

/** 读取 SSE 流并拼接 choices[0].delta.content；兼容不认 stream:true 直接回 JSON 的网关 */
async function readChatCompletionResponse(res) {
  const ct = String(res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('text/event-stream') || !res.body) {
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`反推 API 返回的不是 JSON：${summarizeErrorBody(text, 200)}`);
    }
    return extractTextContent(json?.choices?.[0]?.message?.content ?? '');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buf = '';
  let out = '';
  let streamErr = null;

  const handleLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line || line.startsWith(':')) return;
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    try {
      const chunk = JSON.parse(payload);
      if (chunk?.error) {
        streamErr = chunk.error?.message || JSON.stringify(chunk.error);
        return;
      }
      const delta = chunk?.choices?.[0]?.delta;
      if (delta?.content !== undefined) {
        out += extractTextContent(delta.content);
      } else if (chunk?.choices?.[0]?.message?.content !== undefined) {
        out += extractTextContent(chunk.choices[0].message.content);
      }
    } catch { /* 忽略非 JSON 心跳行 */ }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      handleLine(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
    }
  }
  buf += decoder.decode();
  if (buf.trim()) handleLine(buf);

  if (streamErr && !out.trim()) {
    const err = new Error(`反推 API 流式返回错误：${String(streamErr).slice(0, 300)}`);
    if (isUpstreamTransient(streamErr)) err.code = UPSTREAM_TRANSIENT;
    throw err;
  }
  return out;
}

/** 单次调用（不含重试）。OpenAI 兼容：POST {baseUrl}/chat/completions（默认 stream:true 防止长推理被 Cloudflare 60s 静默断连） */
async function callOnce({ cfg, imgs, askText, timeoutMs, stream = true }) {
  const endpoint = `${cfg.baseUrl}/chat/completions`;
  const content = [
    { type: 'text', text: askText },
    ...imgs.map((p) => ({ type: 'image_url', image_url: { url: toDataUri(p) } })),
  ];
  const body = { model: cfg.model, temperature: 0.3, stream, messages: [{ role: 'user', content }] };
  // 推理强度：主流 OpenAI 兼容协议认 reasoning_effort；模型不认这个字段的网关通常直接忽略，
  // 不会报错——所以统一带上，不按模型名做白名单（白名单会漏新模型）。
  if (cfg.reasoningEffort) body.reasoning_effort = cfg.reasoningEffort;

  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const err = new Error(`连接反推 API 失败：${e.name === 'TimeoutError' ? `超时（${Math.round(timeoutMs / 1000)}s）` : e.message}`);
    if (isUpstreamTransient(e.message)) err.code = UPSTREAM_TRANSIENT;
    throw err;
  }

  if (!res.ok) {
    const text = await res.text();
    const why = summarizeErrorBody(text, 300);
    // 极少数网关不支持 stream:true 时回 400，自动退回非流式试一次
    if (stream && res.status === 400 && /stream/i.test(text)) {
      return callOnce({ cfg, imgs, askText, timeoutMs, stream: false });
    }
    const err = new Error(`反推 API 返回 HTTP ${res.status}：${why}`);
    if (res.status === 429 || res.status >= 500 || isUpstreamTransient(why)) err.code = UPSTREAM_TRANSIENT;
    throw err;
  }

  const out = await readChatCompletionResponse(res);
  const clean = String(out).replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('反推 API 返回空描述');
  return clean;
}

/**
 * 外部 VLM 反推通道：图 + 指令 → 一段描述文本。
 *
 * 与 askCodex 同形状（imagePath/imagePaths/ask/shouldAbort → Promise<string>），
 * 这样 server/cutout-task.mjs 的 `askers` 注册表可以互换调用，不用分叉上层逻辑。
 * 未配置完整直接报错（不得静默退回 Codex——那会让人以为用的是 VLM，实际在用 Codex 的配额）；
 * 上游瞬时错误（429/5xx/限流）按 UPSTREAM_TRANSIENT 自动重试，退避口径同 askCodex。
 */
export async function askVlm({
  imagePath, imagePaths, ask, timeoutMs, retry = null, shouldAbort = null,
} = {}) {
  const cfg = resolveCutoutAskConfig();
  const missing = [];
  if (!cfg.baseUrl) missing.push('反推 API 地址');
  if (!cfg.apiKey) missing.push('反推 API Key');
  if (!cfg.model) missing.push('反推模型');
  if (missing.length) {
    throw new Error(`VLM 反推未配置完整（缺 ${missing.join(' / ')}）：请先在「设置」页填齐`);
  }
  const rawImgs = Array.isArray(imagePaths) && imagePaths.length ? imagePaths : [imagePath];
  const imgs = rawImgs.filter(Boolean).map((p) => path.resolve(p));
  if (!imgs.length) throw new Error('askVlm：至少需要一张参考图');
  const askText = imgs.length > 1
    ? `${ask}\n\n（本次提供 ${imgs.length} 张参考图，它们是**同一个商品**的不同角度或局部细节：请综合全部图片判断商品的完整形态、结构与被遮挡的部分，不要把它们当作多个商品分别描述。）`
    : ask;

  const { maxRetry = 3, delays = [5000, 15000, 30000] } = retry ?? {};
  const attempts = 1 + Math.max(0, Number(maxRetry) || 0);
  const tmo = Number(timeoutMs) || cfg.timeoutMs;
  let lastErr = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await callOnce({ cfg, imgs, askText, timeoutMs: tmo });
    } catch (e) {
      lastErr = e;
      if (e?.code !== UPSTREAM_TRANSIENT || attempt >= attempts) break;
      const wait = delays[Math.min(attempt - 1, delays.length - 1)];
      console.warn(`[cutout-ask-vlm] 上游瞬时不可用，${Math.round(wait / 1000)}s 后重试（第 ${attempt}/${attempts - 1} 次）：${String(e.message).slice(-140)}`);
      if (!(await waitOrAbort(wait, shouldAbort))) break;
    }
  }
  throw lastErr;
}

/**
 * 轻量测试外部 VLM API 连通性（供「配置」抽屉里的「测试连接」按钮调用）。
 * 支持传当前表单里的未保存字段（baseUrl / model / reasoningEffort / apiKey）；
 * apiKey 未传时自动复用已保存或环境变量里的密钥，绝不回显明文。
 */
export async function testCutoutAskVlm(override = {}) {
  const saved = resolveCutoutAskConfig();
  const o = override && typeof override === 'object' ? override : {};
  const baseUrl = normalizeVlmBaseUrl(o.baseUrl !== undefined ? o.baseUrl : saved.baseUrl ?? '');
  const model = String(o.model !== undefined ? o.model : saved.model ?? '').trim();
  const apiKey = String(o.apiKey ?? '').trim() || saved.apiKey || '';
  const reasoningEffort = o.reasoningEffort !== undefined
    ? effortOf(o.reasoningEffort, saved.reasoningEffort)
    : saved.reasoningEffort;

  const missing = [];
  if (!baseUrl) missing.push('反推 API 地址');
  if (!apiKey) missing.push('反推 API Key');
  if (!model) missing.push('反推模型');
  if (missing.length) {
    throw new Error(`配置未完整（缺 ${missing.join(' / ')}）`);
  }

  const endpoint = `${baseUrl}/chat/completions`;
  const body = {
    model,
    temperature: 0,
    max_tokens: 16,
    messages: [{ role: 'user', content: '请只回复 OK' }],
  };
  if (reasoningEffort) body.reasoning_effort = reasoningEffort;

  const t0 = Date.now();
  let res;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    throw new Error(`连接失败：${e.name === 'TimeoutError' ? '超时（20s）' : e.message}`);
  }
  const text = await res.text();
  const ms = Date.now() - t0;
  if (!res.ok) {
    const why = text.replace(/\s+/g, ' ').slice(0, 260);
    throw new Error(`API 返回 HTTP ${res.status}：${why}`);
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`返回的不是 JSON：${text.replace(/\s+/g, ' ').slice(0, 180)}`);
  }
  const reply = String(json?.choices?.[0]?.message?.content ?? '').replace(/\s+/g, ' ').trim();
  if (!reply) throw new Error('接口已返回 200，但未读取到回复内容（请确认是否为 OpenAI 兼容协议）');
  return { ok: true, model: json?.model || model, ms, reply: reply.slice(0, 80) };
}

/**
 * 从 OpenAI 兼容端点拉取可用模型列表：GET {baseUrl}/models。
 * 支持传入表单里尚未保存的 baseUrl / apiKey；apiKey 留空时自动复用已保存或环境变量密钥。
 */
export async function listCutoutAskModels(override = {}) {
  const saved = resolveCutoutAskConfig();
  const o = override && typeof override === 'object' ? override : {};
  const baseUrl = normalizeVlmBaseUrl(o.baseUrl !== undefined ? o.baseUrl : saved.baseUrl ?? '');
  const apiKey = String(o.apiKey ?? '').trim() || saved.apiKey || '';

  const missing = [];
  if (!baseUrl) missing.push('VLM API 地址');
  if (!apiKey) missing.push('反推 API Key');
  if (missing.length) {
    throw new Error(`无法拉取模型（缺 ${missing.join(' / ')}）`);
  }

  const fetchModelsAt = async (base) => {
    const endpoint = `${base}/models`;
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(15000),
      });
    } catch (e) {
      throw new Error(`连接失败：${e.name === 'TimeoutError' ? '超时（15s）' : e.message}`);
    }
    const text = await res.text();
    if (!res.ok) {
      const why = text.replace(/\s+/g, ' ').slice(0, 220);
      const err = new Error(`拉取模型失败（HTTP ${res.status}）：${why}`);
      err.httpStatus = res.status;
      throw err;
    }
    try {
      return { json: JSON.parse(text), usedBase: base };
    } catch {
      const err = new Error(`返回的不是 JSON（检查地址末尾是否需要 /v1）：${text.replace(/\s+/g, ' ').slice(0, 140)}`);
      err.notJson = true;
      throw err;
    }
  };

  let fetched;
  try {
    fetched = await fetchModelsAt(baseUrl);
  } catch (e) {
    // 若用户填了带自定义前缀但没带 /v1 的地址并命中网页 HTML/404，自动补 /v1 再试一次
    if ((e.notJson || e.httpStatus === 404) && !/\/v1$/i.test(baseUrl)) {
      fetched = await fetchModelsAt(`${baseUrl}/v1`);
    } else {
      throw e;
    }
  }

  const { json, usedBase } = fetched;
  const rawList = Array.isArray(json?.data)
    ? json.data
    : (Array.isArray(json?.models) ? json.models : (Array.isArray(json) ? json : []));
  const modelEfforts = {};
  const modelIds = [];
  for (const item of rawList) {
    const id = (typeof item === 'string' ? item : String(item?.id ?? item?.name ?? '')).trim();
    if (!id) continue;
    modelIds.push(id);
    if (item && typeof item === 'object') {
      const cand = item.reasoning_efforts
        ?? item.supported_reasoning_efforts
        ?? item.reasoning_effort_levels
        ?? item.capabilities?.reasoning_efforts
        ?? item.capabilities?.reasoning_effort
        ?? null;
      if (Array.isArray(cand) && cand.length) {
        const cleaned = [...new Set(cand.map((x) => String(x ?? '').trim().toLowerCase()).filter((x) => /^[a-z0-9_-]{1,24}$/.test(x)))];
        if (cleaned.length) modelEfforts[id] = cleaned;
      }
    }
  }
  const models = [...new Set(modelIds)].sort((a, b) => a.localeCompare(b));
  if (!models.length) {
    throw new Error('接口返回成功但模型列表为空，请手动输入模型名');
  }
  return { ok: true, models, modelEfforts, baseUrl: usedBase };
}
