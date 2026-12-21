/**
 * 浏览器与平台集成运行配置（data/cutout/runtime.json）
 *
 * 供「设置」页可视化配置，无需改代码或手配环境变量：
 *   · chromePath    —— 自定义 Chrome/Chromium/Edge 路径（留空 = 自动探测）
 *   · taojinEnabled —— 是否启用「淘金出海」订单拉取功能（纯本地抠图用户可关闭，界面更清爽）
 *   · taojinProfile —— 淘金出海专用浏览器 profile 目录（留空 = 默认 ~/.temu-manager/userData/taojin）
 *   · taojinPort    —— 淘金出海 CDP 端口（默认 9226）
 */

import fs from 'node:fs';
import path from 'node:path';
import { findChromeExecutable, defaultProfileDir } from './browser-instance.mjs';

export const RUNTIME_SETTINGS_FILE = process.env.CUTOUT_RUNTIME_FILE
  ? path.resolve(process.env.CUTOUT_RUNTIME_FILE)
  : path.join(process.cwd(), 'data', 'cutout', 'runtime.json');

export const RUNTIME_DEFAULTS = Object.freeze({
  chromePath: '',
  // 开源开箱默认关闭淘金出海拉取（纯本地抠图/换图零干扰）；需要淘金的用户在设置页一键开启
  taojinEnabled: false,
  taojinProfile: '',
  taojinPort: 9226,
});

function validPort(v, fallback) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : fallback;
}

export function loadRuntimeSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(RUNTIME_SETTINGS_FILE, 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...RUNTIME_DEFAULTS };
    return {
      chromePath: typeof raw.chromePath === 'string' ? raw.chromePath.trim() : '',
      taojinEnabled: raw.taojinEnabled === undefined ? RUNTIME_DEFAULTS.taojinEnabled : Boolean(raw.taojinEnabled),
      taojinProfile: typeof raw.taojinProfile === 'string' ? raw.taojinProfile.trim() : '',
      taojinPort: validPort(raw.taojinPort, RUNTIME_DEFAULTS.taojinPort),
    };
  } catch {
    return { ...RUNTIME_DEFAULTS };
  }
}

export function saveRuntimeSettings(patch = {}) {
  const cur = loadRuntimeSettings();
  const p = patch && typeof patch === 'object' ? patch : {};
  const next = {
    chromePath: p.chromePath !== undefined ? String(p.chromePath ?? '').trim() : cur.chromePath,
    taojinEnabled: p.taojinEnabled !== undefined ? Boolean(p.taojinEnabled) : cur.taojinEnabled,
    taojinProfile: p.taojinProfile !== undefined ? String(p.taojinProfile ?? '').trim() : cur.taojinProfile,
    taojinPort: p.taojinPort !== undefined ? validPort(p.taojinPort, cur.taojinPort) : cur.taojinPort,
  };
  fs.mkdirSync(path.dirname(RUNTIME_SETTINGS_FILE), { recursive: true });
  const tmp = `${RUNTIME_SETTINGS_FILE}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
  fs.renameSync(tmp, RUNTIME_SETTINGS_FILE);
  return next;
}

/** 生效中的浏览器可执行文件路径：环境变量 CHROME_PATH > 界面配置 > 自动探测 */
export function resolveChromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cfg = loadRuntimeSettings();
  if (cfg.chromePath) return cfg.chromePath;
  return findChromeExecutable();
}

/** 生效中的淘金出海配置：环境变量优先，其次界面配置，最后默认值 */
export function resolveTaojinRuntime() {
  const cfg = loadRuntimeSettings();
  return {
    enabled: cfg.taojinEnabled,
    profile: process.env.TAOJIN_PROFILE || cfg.taojinProfile || defaultProfileDir('taojin'),
    port: Number(process.env.TAOJIN_CDP_PORT) || cfg.taojinPort || RUNTIME_DEFAULTS.taojinPort,
    defaultProfile: defaultProfileDir('taojin'),
    defaultPort: RUNTIME_DEFAULTS.taojinPort,
  };
}
