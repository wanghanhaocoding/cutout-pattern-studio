/**
 * 淘金出海 —— 专用浏览器窗口（登录态来源）
 *
 * 为什么要单独开一个窗口：淘金出海的接口鉴权是 `Authorization: Bearer <accessToken>`，
 * 而这个 token 只存在于**已登录浏览器的 localStorage**（键 `taojin_auth`，值是含
 * accessToken/refreshToken/user 的 JSON）。要用它的接口，就得有一个登录态可用的浏览器。
 *
 * 两条路都能走：
 *   · 你手工从 F12 复制 token 给我 —— 快，但 token 会过期，每次失效都要重来
 *     （技能文档里 `401 → 重取裸 token` 就是个反复出现的痛点）
 *   · 你在这个专用窗口里登录一次，之后我自己从它的 localStorage 取 —— 一次性麻烦，永久免重贴
 * 选后者。窗口独立 profile + 独立端口，与 Temu（9224）、豆包（9225）三方隔离，
 * 互不干扰，也不动那两个。
 *
 * 关键设计：**token 不离开浏览器。**
 * 所有业务请求都用 `callApi()` 在**页面里**发（同源 + 页面自己的 localStorage token），
 * Node 侧只拿到响应体。这样 token 永远不进 Node 内存、不进日志、不落盘
 * —— 比「先读出来再传给 Node」强一个量级。
 *
 * ⚠ 能力边界：这是消费级网页的接口，字段/路径一变就会失效；且**接口不是对外公开的**，
 * 是前端里反推出来的。详情与契约见 docs/FEATURES-OUR-TOOL.md。
 */

import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { defaultProfileDir } from './browser-instance.mjs';
import { resolveChromePath, resolveTaojinRuntime } from './runtime-settings.mjs';

/** 独立 profile：不与豆包窗口共用（向后兼容导出） */
export const TAOJIN_PROFILE = process.env.TAOJIN_PROFILE ?? defaultProfileDir('taojin');
/** 9225 = 豆包，这里默认用 9226（向后兼容导出） */
export const TAOJIN_PORT = Number(process.env.TAOJIN_CDP_PORT ?? 9226);

function currentTaojinPort() { return resolveTaojinRuntime().port; }
function currentTaojinProfile() { return resolveTaojinRuntime().profile; }

/** 订单工作台（就是使用者日常用的那一页，登录也在这里做） */
export const TAOJIN_ORDER_URL = process.env.TAOJIN_URL
  ?? 'https://taojinchuhai.cn/merchant/orders';

/** 登录态在 localStorage 里的键 */
export const TAOJIN_AUTH_KEY = 'taojin_auth';
/** 接口前缀（前端 axios 的 baseURL 就是这个） */
export const TAOJIN_API_BASE = '/api';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function cdpAlive() {
  try {
    await fetch(`http://127.0.0.1:${currentTaojinPort()}/json/version`, { signal: AbortSignal.timeout(1500) });
    return true;
  } catch {
    return false;
  }
}

/** 起淘金出海专用 Chromium（已有实例则复用），直接开在订单页 */
export async function ensureTaojinBrowser() {
  if (await cdpAlive()) return 'reused';
  const chromeExe = resolveChromePath();
  if (!fs.existsSync(chromeExe)) throw new Error(`找不到 Chrome/Chromium/Edge：${chromeExe}（可在「设置」页指定浏览器路径）`);
  const profileDir = currentTaojinProfile();
  const port = currentTaojinPort();
  fs.mkdirSync(profileDir, { recursive: true });

  spawn(chromeExe, [
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${port}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1500,1000',
    '--window-position=260,90',
    TAOJIN_ORDER_URL,
  ], { detached: true, stdio: 'ignore' }).unref();

  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    if (await cdpAlive()) return 'started';
  }
  throw new Error('淘金出海浏览器启动失败（40 秒内未就绪）');
}

/**
 * 挑出该操作的页面。
 * 与豆包那边同一个理由：这个 Chromium 会攒出 about:blank 标签，/json/list 的顺序不保证，
 * 取 pages[0] 会连到空白页（实测踩过）。所以优先淘金出海页面。
 */
async function pickTarget() {
  // 刚启动（或刚落地址）时页面会短暂停在 about:blank，直接取它会误报「没登录」。
  // 所以：优先含 taojinchuhai 的页面；只有空白页时先等一会儿再退回空白页。
  let blank = null;
  for (let i = 0; i < 8; i++) {
    const list = await (await fetch(`http://127.0.0.1:${currentTaojinPort()}/json/list`)).json();
    const pages = list.filter((t) => t.type === 'page');
    const hit = pages.find((t) => String(t.url).includes('taojinchuhai'));
    if (hit) return hit;
    blank = pages.find((t) => t.url === 'about:blank') ?? pages[0] ?? null;
    if (i < 7) await sleep(400);
  }
  if (!blank) throw new Error('淘金出海窗口里没有可用页面');
  return blank;
}

/** 连到淘金出海页面，返回最小 CDP 句柄 */
export async function connect() {
  const target = await pickTarget();

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let msgId = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };

  const send = (method, params = {}) => new Promise((res) => {
    const id = ++msgId;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });

  const evaluate = async (expression, { awaitPromise = false } = {}) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (r.result?.exceptionDetails) {
      throw new Error(`页面脚本报错：${r.result.exceptionDetails.exception?.description ?? JSON.stringify(r.result.exceptionDetails).slice(0, 200)}`);
    }
    return r.result?.result?.value;
  };

  return { send, evaluate, close: () => { try { ws.close(); } catch { /* 已关闭 */ } } };
}

/** 关掉攒下来的空白标签（只关 about:blank） */
export async function closeBlankTabs() {
  if (!(await cdpAlive())) return { closed: 0 };
  const list = await (await fetch(`http://127.0.0.1:${currentTaojinPort()}/json/list`)).json();
  const blanks = list.filter((t) => t.type === 'page' && t.url === 'about:blank');
  for (const t of blanks) await fetch(`http://127.0.0.1:${currentTaojinPort()}/json/close/${t.id}`);
  return { closed: blanks.length };
}

/**
 * 导入登录态：把外部拿到的 taojin_auth JSON 原样写进专用窗口的 localStorage。
 *
 * 为什么需要这条：登录态本该只留在浏览器里，但用户可能已经在**日常浏览器**登录了淘金出海，
 * 而我们拿不到它（Chrome 的 LocalStorage 是 LevelDB + Snappy 块压缩；Cookies 库被浏览器独占）。
 * 于是提供一条显式导入：写完之后一切照旧（token 留在这个窗口里，请求仍在页面里发）。
 *
 * 约束：只接受合法 JSON 且必须带 accessToken；不落盘、不回显 token。
 */
export async function importAuth(authJson) {
  const raw = String(authJson ?? '').trim();
  let parsed;
  try { parsed = JSON.parse(raw); } catch { throw new Error('登录态不是合法 JSON'); }
  if (!parsed || typeof parsed.accessToken !== 'string' || !parsed.accessToken) {
    throw new Error('登录态里没有 accessToken');
  }
  await ensureTaojinBrowser();
  const { send, evaluate, close } = await connect();
  try {
    await send('Page.enable');
    const href = await evaluate('location.href');
    if (!String(href).includes('taojinchuhai')) {
      await send('Page.navigate', { url: TAOJIN_ORDER_URL });
      await sleep(4000);
    }
    await evaluate(`localStorage.setItem(${JSON.stringify(TAOJIN_AUTH_KEY)}, ${JSON.stringify(raw)})`);
    // 写完刷一下：让 SPA 读到新登录态（顺带让它自己去做续期）
    await send('Page.navigate', { url: TAOJIN_ORDER_URL });
    await sleep(4000);
  } finally {
    close();
  }
  const st = await taojinStatus();
  if (!st?.loggedIn) throw new Error('导入后仍未识别为已登录（登录态可能已过期，请重新登录一次）');
  return st;
}

/**
 * 窗口状态（**只读**，不开窗口、不导航）。
 *
 * 刻意**不返回 token**，连片段都不返回 —— 只回「登没登、什么时候过期、还剩多久」。
 * 与 Ark 密钥那条口径一致：只进不出。
 */
export async function taojinStatus() {
  if (!(await cdpAlive())) {
    return { open: false, loggedIn: false, hint: '窗口没开。点「打开淘金出海窗口」，在里面登录一次。' };
  }
  const c = await connect();
  try {
    const raw = await c.evaluate(`(() => {
      let auth = null;
      try { auth = JSON.parse(localStorage.getItem(${JSON.stringify(TAOJIN_AUTH_KEY)}) || 'null'); } catch {}
      return JSON.stringify({
        url: location.href,
        title: document.title,
        hasToken: !!(auth && auth.accessToken),
        userName: (auth && auth.user && (auth.user.nickname || auth.user.username || auth.user.name)) || null,
        expiresAt: (auth && auth.accessTokenExpiresAt) || null,
      });
    })()`);
    const s = JSON.parse(raw ?? '{}');
    const remainMin = s.expiresAt ? Math.round((new Date(s.expiresAt).getTime() - Date.now()) / 60000) : null;
    return {
      open: true,
      url: s.url,
      title: s.title,
      loggedIn: !!s.hasToken,
      userName: s.userName,
      tokenExpiresAt: s.expiresAt,
      tokenRemainMin: remainMin,
      hint: s.hasToken
        ? (remainMin !== null && remainMin <= 0 ? '登录态看起来已过期，重新登录一次（或刷新页面）' : null)
        : '还没登录：在这个窗口里扫码/账号登录一次，之后我就能自己取登录态了',
    };
  } finally {
    c.close();
  }
}

/**
 * 自动刷新淘金出海页面以触发前端 SPA 用 refreshToken 静默续期 accessToken。
 *
 * 为什么需要它：淘金出海的 accessToken 有效期较短（约 15~30 分钟），页面长时间闲置在后台时
 * SPA 不会主动续期，导致直接拿 localStorage 里的旧 accessToken 调接口会吃 HTTP 401；
 * 但只要刷新一下页面，SPA 就会自动用 refreshToken 换出新 token。
 *
 * 约束不变：**token 绝不离开浏览器** —— Node 侧只拿到不可逆的 32 位哈希与过期时间戳，
 * 用于判断页面是否已经换出新 token。
 */
let _refreshInFlight = null;

const TOKEN_SNAPSHOT_EXPR = `(() => {
  let auth = null;
  try { auth = JSON.parse(localStorage.getItem(${JSON.stringify(TAOJIN_AUTH_KEY)}) || 'null'); } catch {}
  const tok = (auth && typeof auth.accessToken === 'string') ? auth.accessToken : '';
  let h = 2166136261;
  for (let i = 0; i < tok.length; i++) {
    h ^= tok.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return JSON.stringify({
    url: location.href,
    ready: document.readyState,
    hasToken: !!tok,
    hasRefresh: !!(auth && auth.refreshToken),
    exp: (auth && auth.accessTokenExpiresAt) || null,
    hash: tok ? (h >>> 0) : 0,
  });
})()`;

export async function refreshTaojinSession({ timeoutMs = 12000 } = {}) {
  if (_refreshInFlight) return _refreshInFlight;
  _refreshInFlight = (async () => {
    if (!(await cdpAlive())) return { refreshed: false, reason: '窗口未打开' };
    let before = { exp: null, hash: 0, url: '' };
    let c = await connect();
    try {
      try {
        before = JSON.parse((await c.evaluate(TOKEN_SNAPSHOT_EXPR)) ?? '{}');
      } catch { /* 页面可能正处于空白态 */ }
      await c.send('Page.enable');
      if (!String(before.url ?? '').includes('taojinchuhai')) {
        await c.send('Page.navigate', { url: TAOJIN_ORDER_URL });
      } else {
        await c.send('Page.reload', { ignoreCache: false });
      }
    } finally {
      c.close();
    }

    // 等页面重载并让 SPA 启动期的 refreshToken 请求完成（最多 timeoutMs）
    await sleep(1200);
    const deadline = Date.now() + Math.max(2000, timeoutMs - 1200);
    let last = before;
    while (Date.now() < deadline) {
      let cur = null;
      try {
        const probe = await connect();
        try {
          cur = JSON.parse((await probe.evaluate(TOKEN_SNAPSHOT_EXPR)) ?? '{}');
        } finally {
          probe.close();
        }
      } catch {
        // 导航切换瞬间执行上下文会被销毁，属正常现象，稍等重连即可
        await sleep(500);
        continue;
      }
      last = cur;
      if (/\/login\b/i.test(String(cur.url ?? ''))) {
        return { refreshed: false, reason: '页面已跳转登录页，需重新登录' };
      }
      const expMs = cur.exp ? new Date(cur.exp).getTime() : NaN;
      const expFresh = Number.isFinite(expMs) && expMs > Date.now() + 15000;
      const tokenChanged = cur.hasToken && cur.hash !== before.hash;
      const expChanged = cur.hasToken && cur.exp && cur.exp !== before.exp && expFresh;
      if (tokenChanged || expChanged) {
        await sleep(300);
        return { refreshed: true, tokenChanged, exp: cur.exp ?? null };
      }
      await sleep(500);
    }
    // 页面加载完且仍在业务页（未跳登录），允许调用方再试一次接口确认
    const stayedLoggedIn = !!last?.hasToken && !/\/login\b/i.test(String(last?.url ?? ''));
    return { refreshed: stayedLoggedIn, tokenChanged: false, exp: last?.exp ?? null };
  })().finally(() => {
    _refreshInFlight = null;
  });
  return _refreshInFlight;
}

/**
 * 在**页面里**调淘金出海接口。token 由页面自己从 localStorage 取，
 * 同源请求、不带 CORS，Node 侧只拿到响应文本 —— **token 不进 Node**。
 *
 * 自动续期机制：
 *   1) 请求前若检测到 accessToken 已过期（或 30 秒内即将过期），先自动刷新一次淘金页面让 SPA 续期；
 *   2) 若请求仍返回 HTTP 401，自动刷新一次淘金页面并重发该请求；
 *   3) 刷新后依旧 401（说明 refreshToken 也过期了），才报错提示重新登录。
 *
 * @param {'GET'|'POST'} [opts.method] GET 时 body 当 query 参数用（值为 undefined 的会丢掉）
 * @returns {Promise<any>} 解出来的 `data` 字段（信封 {code,msg,data} 的 data）
 */
export async function callApi(path, body, { timeoutMs = 60000, method = 'POST' } = {}) {
  if (!(await cdpAlive())) throw new Error('淘金出海窗口没开，先点「登录窗口」并登录淘金出海');

  const isGet = String(method).toUpperCase() === 'GET';
  const qs = isGet
    ? Object.entries(body ?? {})
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&')
    : '';
  const url = TAOJIN_API_BASE + path + (qs ? `?${qs}` : '');

  const runOnce = async () => {
    const c = await connect();
    try {
      const expr = `(async () => {
        let auth = null;
        try { auth = JSON.parse(localStorage.getItem(${JSON.stringify(TAOJIN_AUTH_KEY)}) || 'null'); } catch {}
        const token = auth && auth.accessToken;
        if (!token) return JSON.stringify({ error: '没有登录态：请在窗口里先登录淘金出海', noToken: true });
        const expMs = auth && auth.accessTokenExpiresAt ? new Date(auth.accessTokenExpiresAt).getTime() : NaN;
        const stale = Number.isFinite(expMs) && expMs <= Date.now() + 30000;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), ${timeoutMs});
        try {
          const res = await fetch(${JSON.stringify(url)}, {
            method: ${JSON.stringify(isGet ? 'GET' : 'POST')},
            headers: { ${isGet ? '' : "'Content-Type': 'application/json', "}Authorization: 'Bearer ' + token },
            ${isGet ? '' : `body: ${JSON.stringify(JSON.stringify(body ?? {}))},`}
            signal: ctrl.signal,
          });
          const text = await res.text();
          return JSON.stringify({ httpStatus: res.status, text, stale });
        } catch (e) {
          return JSON.stringify({ error: '请求失败：' + (e && e.message ? e.message : String(e)) });
        } finally {
          clearTimeout(timer);
        }
      })()`;
      const raw = await c.evaluate(expr, { awaitPromise: true });
      return JSON.parse(raw ?? '{}');
    } finally {
      c.close();
    }
  };

  // 先查一次 token 是否明显已过期：已过期就直接刷新页面续期，省掉一次必败的 401
  let refreshedOnce = false;
  try {
    const c = await connect();
    let snap = null;
    try { snap = JSON.parse((await c.evaluate(TOKEN_SNAPSHOT_EXPR)) ?? '{}'); } finally { c.close(); }
    const expMs = snap?.exp ? new Date(snap.exp).getTime() : NaN;
    if (snap?.hasToken && Number.isFinite(expMs) && expMs <= Date.now() + 30000) {
      console.log('[taojin] accessToken 已过期或临期，自动刷新淘金页面续期…');
      await refreshTaojinSession();
      refreshedOnce = true;
    }
  } catch { /* 探测失败不阻断，走下方正常请求与 401 兜底 */ }

  let r = await runOnce();
  if (r.httpStatus === 401 && !refreshedOnce) {
    console.log('[taojin] 收到 HTTP 401，自动刷新淘金页面续期后重试一次…');
    const rf = await refreshTaojinSession();
    refreshedOnce = true;
    if (rf.refreshed) {
      r = await runOnce();
    }
  }

  if (r.error) throw new Error(r.error);
  if (r.httpStatus === 401) {
    throw new Error('登录态已失效（自动刷新页面后仍 HTTP 401）：请在淘金出海窗口重新登录');
  }
  if (r.httpStatus === 403) {
    throw new Error(`无权限访问（HTTP 403）：登录态有效但接口被拒，通常是接口路径已变（看到的是 ${path}）`);
  }
  let env = null;
  try {
    env = JSON.parse(r.text);
  } catch {
    throw new Error(`接口返回的不是 JSON（HTTP ${r.httpStatus}）：${String(r.text).slice(0, 180)}`);
  }
  if (env?.code !== 0 && env?.code !== 200) {
    throw new Error(`接口业务失败：code=${env?.code} ${env?.msg ?? ''}`.trim());
  }
  return env?.data ?? env;
}

/** 关掉窗口（浏览器级 Browser.close，不是杀进程） */
export async function closeTaojinBrowser() {
  if (!(await cdpAlive())) return { closed: false, reason: '窗口本来就没开' };
  const v = await (await fetch(`http://127.0.0.1:${currentTaojinPort()}/json/version`)).json();
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  await new Promise((res) => {
    ws.onmessage = res;
    ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    setTimeout(res, 3000);
  });
  try { ws.close(); } catch { /* 忽略 */ }
  for (let i = 0; i < 15; i++) {
    await sleep(500);
    if (!(await cdpAlive())) return { closed: true };
  }
  return { closed: false, reason: '发了关闭指令但端口还在（可能有别的进程占了）' };
}
