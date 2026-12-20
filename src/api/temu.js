import http from './http';

/* ── 任务引擎 ──────────────────────────────────────────────────────── */

export function fetchTaskStatus() {
  return http.get('/api/tasks/status');
}

export function startTask(taskType, body = {}, options = {}) {
  return http.post(`/api/tasks/${taskType}/start`, body, options);
}

export function stopTask() {
  return http.post('/api/tasks/stop');
}

export function pauseTask() {
  return http.post('/api/tasks/pause');
}

export function continueTask() {
  return http.post('/api/tasks/continue');
}

export function requeueTask(body = {}) {
  return http.post('/api/tasks/requeue', body);
}

/* ── 豆包窗口 ──────────────────────────────────────────────────────── */

export function fetchDoubaoStatus() {
  return http.get('/api/pod-image/doubao/status');
}

export function openDoubaoWindow(body = {}) {
  return http.post('/api/pod-image/doubao/open', body, { timeout: 120000 });
}

export function fetchDoubaoAccounts() {
  return http.get('/api/pod-image/doubao/accounts', { timeout: 30000 });
}

/* ── 自动抠图 ──────────────────────────────────────────────────────── */

export function fetchCutoutState() {
  return http.get('/api/cutout/state');
}

export function fetchCutoutSettings() {
  return http.get('/api/cutout/settings');
}

export function saveCutoutSettings(body) {
  return http.post('/api/cutout/settings', body);
}

export function fetchCutoutAskConfig() {
  return http.get('/api/cutout/ask-config');
}

export function saveCutoutAskConfig(body) {
  return http.post('/api/cutout/ask-config', body);
}

export function testCutoutAskConfig(body = {}) {
  return http.post('/api/cutout/ask-config/test', body, { timeout: 30000 });
}

export function fetchCutoutAskModels(body = {}) {
  return http.post('/api/cutout/ask-config/models', body, { timeout: 20000 });
}

export function fetchRuntimeSettings() {
  return http.get('/api/settings/runtime');
}

export function saveRuntimeSettings(body) {
  return http.post('/api/settings/runtime', body);
}

export function uploadCutoutInput(file) {
  return http.post('/api/cutout/upload', file, {
    params: { name: file.name },
    headers: { 'Content-Type': 'application/octet-stream' },
    timeout: 120000,
  });
}

export function sendCutoutToSwap(name) {
  return http.post('/api/cutout/send-to-swap', { name });
}

export function fetchCutoutThumb(name) {
  return http.get('/api/cutout/state', { params: { thumb: name }, responseType: 'blob' });
}

export function fetchCutoutSource(name) {
  return http.get('/api/cutout/state', { params: { src: name }, responseType: 'blob' });
}

export function saveCutoutBleed(name, on, mode) {
  return http.post('/api/cutout/bleed', mode ? { name, on, mode } : { name, on });
}

export function saveCutoutBleedMode(name, mode) {
  return http.post('/api/cutout/bleed-mode', { name, mode });
}

export function saveCutoutRatio(name, ratio) {
  return http.post('/api/cutout/ratio', { name, ratio });
}

export function saveCutoutCategory(name, category) {
  return http.post('/api/cutout/category', { name, category });
}

export function saveCutoutManualPrompt(name, prompt) {
  return http.post('/api/cutout/manual-prompt', { name, prompt });
}

export function uploadCutoutRef(stem, file) {
  return http.post('/api/cutout/ref', file, {
    params: { stem, name: file.name },
    headers: { 'Content-Type': 'application/octet-stream' },
    timeout: 120000,
  });
}

export function removeCutoutRef(stem, file) {
  return http.post('/api/cutout/ref/remove', { stem, file });
}

export function fetchCutoutRef(stem, file) {
  return http.get('/api/cutout/ref', { params: { stem, file }, responseType: 'blob' });
}

export function auditCutout() {
  return http.post('/api/cutout/audit', {}, { timeout: 180000 });
}

export function fetchCutoutCategories() {
  return http.get('/api/cutout/categories');
}

export function saveCutoutCategories(categories) {
  return http.post('/api/cutout/categories', { categories });
}

export function runCutoutProbe(image) {
  return http.post('/api/cutout/probe', image ? { image } : {}, { timeout: 15 * 60 * 1000 });
}

export function openCutoutFolder(kind) {
  return http.post('/api/cutout/open-folder', { kind });
}

export function removeCutoutItem(names) {
  return http.post('/api/cutout/remove', { names: Array.isArray(names) ? names : [names] });
}

/* ── 淘金出海拉单 / 回填 ───────────────────────────────────────────── */

export function runCutoutPull() {
  return http.post('/api/cutout/pull', {}, { timeout: 15 * 60 * 1000 });
}

export function saveCutoutPullSettings(body) {
  return http.post('/api/cutout/pull/settings', body);
}

export function saveCutoutPushSettings(body) {
  return http.post('/api/cutout/push/settings', body);
}

export function runCutoutPush(body = {}) {
  return http.post('/api/cutout/push/run', body, { timeout: 15 * 60 * 1000 });
}

export function openTaojinLogin() {
  return http.post('/api/cutout/pull/open-login', {}, { timeout: 60000 });
}

export function fetchCutoutPullStatus() {
  return http.get('/api/cutout/pull/status', { timeout: 30000 });
}

/* ── 套图（Pattern Swap）───────────────────────────────────────────── */

export function uploadSwapImage(role, file) {
  return http.post('/api/pattern-swap/upload', file, {
    params: { role, name: file.name },
    headers: { 'Content-Type': 'application/octet-stream' },
    timeout: 120000,
  });
}

export function fetchSwapPresets() {
  return http.get('/api/pattern-swap/presets');
}

export function saveSwapPresetFromBase(baseName, name) {
  return http.post('/api/pattern-swap/presets/from-base', { baseName, name });
}

export function moveSwapPreset(file, dir) {
  return http.post('/api/pattern-swap/presets/move', { file, dir });
}

export function renameSwapPreset(file, name) {
  return http.post('/api/pattern-swap/presets/rename', { file, name });
}

export function updateSwapPresetMeta(file, patch = {}) {
  return http.post('/api/pattern-swap/presets/meta', { file, ...patch });
}

export function deleteSwapPreset(file) {
  return http.post('/api/pattern-swap/presets/delete', { file });
}

export function fetchSwapPresetImage(file) {
  return http.get('/api/pattern-swap/preset-image', { params: { file }, responseType: 'blob' });
}

export function generateSwap(body) {
  return http.post('/api/pattern-swap/generate', body, { timeout: 15 * 60 * 1000 });
}

export function fetchSwapImage(file) {
  return http.get('/api/pattern-swap/image', { params: { file }, responseType: 'blob' });
}

export function fetchSwapInputImage(file) {
  return http.get('/api/pattern-swap/input-image', { params: { file }, responseType: 'blob' });
}

export function exportSwapToDesktop(files) {
  return http.post('/api/pattern-swap/export-desktop', { files }, { timeout: 120000 });
}
