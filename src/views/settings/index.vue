<template>
  <div class="settings-page">
    <div class="page-head">
      <div>
        <h2 class="page-title">系统设置</h2>
        <div class="hint">所有配置与登录态仅保存在你本机（data/ 与独立浏览器目录），不会上传或提交到仓库</div>
      </div>
      <a-space size="small">
        <a-button size="small" :loading="refreshing" @click="loadAll">
          <template #icon><ReloadOutlined /></template>
          刷新状态
        </a-button>
        <a-button size="small" type="primary" :loading="savingAll" @click="onSaveAll">
          保存全部设置
        </a-button>
      </a-space>
    </div>

    <!-- 卡片 1：浏览器与账号登录 -->
    <a-card size="small" class="section-card">
      <template #title>
        <span>浏览器与登录账号</span>
      </template>

      <a-form layout="vertical" size="small">
        <a-form-item label="浏览器可执行路径（Chrome / Chromium / Edge）">
          <a-input
            v-model:value="runtimeForm.chromePath"
            allow-clear
            :placeholder="`留空自动探测（当前默认：${detectedChrome || '未检测到'}）`"
          />
          <div class="field-status">
            <a-tag :color="chromeExists ? 'green' : 'orange'">
              {{ chromeExists ? '浏览器可用' : '未找到浏览器' }}
            </a-tag>
            <span class="hint mono">{{ effectiveChrome || '请安装 Chrome / Edge 或手动填写可执行文件路径' }}</span>
          </div>
        </a-form-item>

        <a-divider style="margin: 12px 0">豆包账号（出图窗口）</a-divider>
        <div class="hint" style="margin-bottom: 10px">
          每个账号对应一个独立浏览器窗口与登录目录，登录一次后自动记住状态。至少保留 1 个账号；双账号可加速批量抠图。
        </div>

        <div v-for="(acc, idx) in doubaoDraft" :key="acc._uid" class="account-row">
          <div class="account-head">
            <a-space size="small">
              <span class="account-idx">#{{ idx + 1 }}</span>
              <a-tag :color="accountStatusColor(acc.id)">{{ accountStatusText(acc.id) }}</a-tag>
            </a-space>
            <a-space size="small">
              <a-button
                size="small"
                :loading="openingId === acc.id"
                @click="openOneDoubao(acc)"
              >打开登录</a-button>
              <a-button
                v-if="doubaoDraft.length > 1"
                size="small"
                danger
                type="text"
                @click="removeDoubaoRow(idx)"
              >删除</a-button>
            </a-space>
          </div>
          <a-row :gutter="10" style="margin-top: 8px">
            <a-col :xs="24" :sm="7">
              <a-input v-model:value="acc.label" size="small" placeholder="备注名，如 豆包账号 1" addon-before="名称" />
            </a-col>
            <a-col :xs="24" :sm="12">
              <a-input v-model:value="acc.profile" size="small" placeholder="留空使用默认独立目录" addon-before="目录" />
            </a-col>
            <a-col :xs="24" :sm="5">
              <a-input-number v-model:value="acc.port" size="small" :min="1024" :max="65535" style="width: 100%" addon-before="端口" />
            </a-col>
          </a-row>
        </div>

        <a-button size="small" type="dashed" style="margin-top: 4px" :disabled="doubaoDraft.length >= 8" @click="addDoubaoRow">
          <template #icon><PlusOutlined /></template>
          添加豆包账号
        </a-button>

        <a-divider style="margin: 16px 0 12px">淘金出海集成（可选）</a-divider>
        <div class="taojin-toggle-row">
          <a-space align="center">
            <a-switch v-model:checked="runtimeForm.taojinEnabled" />
            <span class="toggle-title">启用淘金出海订单拉取</span>
            <span class="hint">仅用本地图片批量抠图 / 场景换图时可关闭，顶部界面更简洁</span>
          </a-space>
          <a-space v-if="runtimeForm.taojinEnabled" size="small">
            <a-tag :color="taojinStatus.loggedIn ? 'green' : (taojinStatus.open ? 'orange' : 'default')">
              {{ taojinStatus.loggedIn ? `已登录${taojinStatus.userName ? `（${taojinStatus.userName}）` : ''}` : (taojinStatus.open ? '已打开、未登录' : '未打开') }}
            </a-tag>
            <a-button size="small" :loading="openingTaojin" @click="openTaojinWindow">打开淘金登录</a-button>
          </a-space>
        </div>

        <a-row v-if="runtimeForm.taojinEnabled" :gutter="10" style="margin-top: 10px">
          <a-col :xs="24" :sm="18">
            <a-input
              v-model:value="runtimeForm.taojinProfile"
              size="small"
              allow-clear
              :placeholder="`留空使用默认：${taojinDefaults.defaultProfile}`"
              addon-before="目录"
            />
          </a-col>
          <a-col :xs="24" :sm="6">
            <a-input-number
              v-model:value="runtimeForm.taojinPort"
              size="small"
              :min="1024"
              :max="65535"
              style="width: 100%"
              addon-before="端口"
            />
          </a-col>
        </a-row>
      </a-form>
    </a-card>

    <!-- 卡片 2：提示词反推模式（免配置直出 / 外部 VLM API） -->
    <a-card size="small" class="section-card">
      <template #title>
        <span>提示词反推模式</span>
      </template>
      <template #extra>
        <a-button v-if="askForm.channel === 'vlm'" size="small" :loading="askTesting" @click="onTestAskVlm">测试连接</a-button>
      </template>

      <a-form layout="vertical" size="small">
        <a-form-item label="抠图提示词来源">
          <a-radio-group v-model:value="askForm.channel" button-style="solid" size="small">
            <a-radio-button value="direct">免配置直出（无需 API Key）</a-radio-button>
            <a-radio-button value="vlm">外部 VLM API 反推（高精度，可配置）</a-radio-button>
          </a-radio-group>
        </a-form-item>

        <a-alert
          v-if="askForm.channel === 'direct'"
          type="success"
          show-icon
          message="已启用免配置直出：无需填写任何 API Key，登录豆包即可直接拖图抠图"
          description="系统会自动使用内置通用抠图提示词搭配你的参考图交给豆包出图；如需按品类精细反推提示词，可随时切换到「外部 VLM API 反推」并填写视觉模型配置。"
          style="margin-bottom: 4px"
        />

        <template v-else>
          <a-row :gutter="12">
            <a-col :xs="24" :sm="14">
              <a-form-item label="VLM API 地址" help="OpenAI 兼容协议：POST {地址}/chat/completions">
                <a-input v-model:value="askForm.baseUrl" placeholder="例如 https://api.example.com/v1" />
              </a-form-item>
            </a-col>
            <a-col :xs="24" :sm="10">
              <a-form-item label="反推模型" help="点「获取模型」按地址和 Key 拉取列表，也可直接手输">
                <div class="model-picker">
                  <a-auto-complete
                    v-model:value="askForm.model"
                    :options="filteredModelOptions"
                    placeholder="例如 gpt-4o / qwen-vl-max"
                    allow-clear
                    style="flex: 1; min-width: 0"
                  />
                  <a-button size="small" :loading="askModelsLoading" @click="onFetchAskModels">获取模型</a-button>
                </div>
              </a-form-item>
            </a-col>
          </a-row>

          <a-row :gutter="12">
            <a-col :xs="24" :sm="16">
              <a-form-item label="反推 API Key">
                <a-input-password
                  v-model:value="askApiKeyInput"
                  :placeholder="askForm.keyConfigured
                    ? `已配置（${askForm.keySource === 'env' ? '环境变量 CUTOUT_ASK_API_KEY' : 'data/ai-config.json'}），留空即不改动`
                    : '未配置：粘贴后点「保存全部设置」'"
                />
                <div class="field-status">
                  <a-tag :color="askForm.keyConfigured ? 'green' : 'default'">
                    {{ askForm.keyConfigured ? '已配置' : '未配置' }}
                  </a-tag>
                  <span class="hint">密钥仅存本地 0600 文件，界面绝不回显明文</span>
                </div>
              </a-form-item>
            </a-col>
            <a-col :xs="24" :sm="8">
              <a-form-item label="推理强度" help="OpenAI 标准 /models 不返回档位列表；已内置全档位，若中转站返回了该模型档位会自动同步">
                <a-select
                  v-model:value="askForm.reasoningEffort"
                  :options="reasoningEffortOptions"
                />
              </a-form-item>
            </a-col>
          </a-row>

          <a-alert
            v-if="askTestResult"
            :type="askTestResult.ok ? 'success' : 'error'"
            show-icon
            :message="askTestResult.message"
            style="margin-bottom: 8px"
          />
          <a-alert
            v-if="askForm.missing?.length"
            type="warning"
            show-icon
            :message="`VLM 反推配置未完整，当前缺：${askForm.missing.join(' / ')}`"
          />
        </template>
      </a-form>
    </a-card>

    <!-- 卡片 3：工作目录与并发 -->
    <a-card size="small" class="section-card">
      <template #title>
        <span>工作目录与反推并发</span>
      </template>
      <template #extra>
        <a-button size="small" @click="resetDirs">恢复默认目录</a-button>
      </template>

      <a-form layout="vertical" size="small">
        <a-row :gutter="12">
          <a-col :xs="24" :sm="12">
            <a-form-item label="收件目录（待抠原图）">
              <a-input-group compact style="display: flex">
                <a-input v-model:value="dirsForm.inputDir" placeholder="data/cutout/in" />
                <a-button @click="openDir('input')">打开</a-button>
              </a-input-group>
            </a-form-item>
          </a-col>
          <a-col :xs="24" :sm="12">
            <a-form-item label="产物目录（抠好成品）">
              <a-input-group compact style="display: flex">
                <a-input v-model:value="dirsForm.outDir" placeholder="data/cutout/out" />
                <a-button @click="openDir('out')">打开</a-button>
              </a-input-group>
            </a-form-item>
          </a-col>
        </a-row>

        <a-row :gutter="12">
          <a-col :xs="24" :sm="12">
            <a-form-item label="提示词留档目录">
              <a-input-group compact style="display: flex">
                <a-input v-model:value="dirsForm.promptDir" placeholder="data/cutout/prompts" />
                <a-button @click="openDir('prompt')">打开</a-button>
              </a-input-group>
            </a-form-item>
          </a-col>
          <a-col :xs="24" :sm="12">
            <a-form-item :label="`反推并发数（${dirLimits.askConcurrencyMin}~${dirLimits.askConcurrencyMax}）`" help="批量反推并行张数，开太大可能触发上游限流">
              <a-input-number
                v-model:value="dirsForm.askConcurrency"
                :min="dirLimits.askConcurrencyMin"
                :max="dirLimits.askConcurrencyMax"
                style="width: 140px"
              />
            </a-form-item>
          </a-col>
        </a-row>

        <a-alert
          v-if="dirsMoved.length"
          type="warning"
          show-icon
          :message="`已更改 ${dirsMoved.length} 个目录（旧目录文件不会自动搬移）`"
          :description="dirsMoved.map((m) => `${m.key}: ${m.from} → ${m.to}`).join('；')"
        />
      </a-form>
    </a-card>

    <!-- 底部统一保存栏 -->
    <div class="save-footer">
      <span class="hint">修改任意配置后点击右侧按钮统一保存</span>
      <a-button type="primary" :loading="savingAll" @click="onSaveAll">保存全部设置</a-button>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { message } from 'ant-design-vue';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons-vue';
import {
  fetchRuntimeSettings, saveRuntimeSettings,
  fetchDoubaoAccounts, openDoubaoWindow,
  fetchCutoutPullStatus, openTaojinLogin,
  fetchCutoutAskConfig, saveCutoutAskConfig, testCutoutAskConfig, fetchCutoutAskModels,
  fetchCutoutSettings, saveCutoutSettings, openCutoutFolder,
} from '@/api/temu';

let uidSeq = 1;
const refreshing = ref(false);
const savingAll = ref(false);

/* ── 1. 浏览器与账号 ── */
const savingRuntime = ref(false);
const openingId = ref('');
const openingTaojin = ref(false);
const detectedChrome = ref('');
const effectiveChrome = ref('');
const chromeExists = ref(false);
const runtimeForm = reactive({
  chromePath: '',
  taojinEnabled: true,
  taojinProfile: '',
  taojinPort: 9226,
});
const taojinDefaults = reactive({ defaultProfile: '', defaultPort: 9226 });
const doubaoDraft = ref([]);
const doubaoStatusMap = reactive({});
const taojinStatus = reactive({ open: false, loggedIn: false, userName: null });

function accountStatusText(id) {
  const s = doubaoStatusMap[id];
  if (!s) return '未探测';
  if (s.loggedIn) return '已登录';
  if (s.open) return '已打开、未登录';
  return '未打开';
}

function accountStatusColor(id) {
  const s = doubaoStatusMap[id];
  if (!s) return 'default';
  if (s.loggedIn) return 'green';
  if (s.open) return 'orange';
  return 'default';
}

function addDoubaoRow() {
  const usedPorts = new Set([9226, ...doubaoDraft.value.map((a) => Number(a.port))]);
  let port = 9225;
  while (usedPorts.has(port)) port += 1;
  const idx = doubaoDraft.value.length + 1;
  doubaoDraft.value.push({
    _uid: uidSeq++,
    id: `acc${idx}`,
    label: `豆包账号 ${idx}`,
    profile: '',
    port,
  });
}

function removeDoubaoRow(idx) {
  if (doubaoDraft.value.length <= 1) return;
  doubaoDraft.value.splice(idx, 1);
}

async function loadRuntime() {
  const r = await fetchRuntimeSettings();
  Object.assign(runtimeForm, {
    chromePath: r?.runtime?.chromePath ?? '',
    taojinEnabled: r?.runtime?.taojinEnabled !== false,
    taojinProfile: r?.runtime?.taojinProfile ?? '',
    taojinPort: r?.runtime?.taojinPort ?? 9226,
  });
  detectedChrome.value = r?.detectedChrome ?? '';
  effectiveChrome.value = r?.effectiveChrome ?? '';
  chromeExists.value = !!r?.chromeExists;
  Object.assign(taojinDefaults, r?.taojin ?? {});
  doubaoDraft.value = (r?.doubaoAccounts ?? []).map((a) => ({
    _uid: uidSeq++,
    id: a.id,
    label: a.label,
    profile: a.profile,
    port: a.port,
  }));
}

async function loadLiveStatuses() {
  try {
    const r = await fetchDoubaoAccounts();
    for (const k of Object.keys(doubaoStatusMap)) delete doubaoStatusMap[k];
    for (const a of (r?.accounts ?? [])) {
      doubaoStatusMap[a.id] = { open: !!a.open, loggedIn: !!a.loggedIn };
    }
  } catch { /* 忽略探测失败 */ }
  try {
    const r = await fetchCutoutPullStatus();
    Object.assign(taojinStatus, {
      open: !!r?.taojin?.open,
      loggedIn: !!r?.taojin?.loggedIn,
      userName: r?.taojin?.userName ?? null,
    });
  } catch { /* 忽略 */ }
}

async function onSaveRuntime() {
  savingRuntime.value = true;
  try {
    const r = await saveRuntimeSettings({
      chromePath: runtimeForm.chromePath,
      taojinEnabled: runtimeForm.taojinEnabled,
      taojinProfile: runtimeForm.taojinProfile,
      taojinPort: runtimeForm.taojinPort,
      doubaoAccounts: doubaoDraft.value.map(({ id, label, profile, port }) => ({ id, label, profile, port })),
    });
    Object.assign(runtimeForm, r.runtime ?? {});
    detectedChrome.value = r?.detectedChrome ?? '';
    effectiveChrome.value = r?.effectiveChrome ?? '';
    chromeExists.value = !!r?.chromeExists;
    doubaoDraft.value = (r?.doubaoAccounts ?? []).map((a) => ({
      _uid: uidSeq++,
      id: a.id,
      label: a.label,
      profile: a.profile,
      port: a.port,
    }));
    message.success('浏览器与账号配置已保存');
    await loadLiveStatuses();
  } catch (e) {
    message.error('保存失败：' + (e?.message ?? e));
  } finally {
    savingRuntime.value = false;
  }
}

async function openOneDoubao(acc) {
  openingId.value = acc.id;
  try {
    // 若用户刚改过表单，先自动保存确保后端读到最新账号
    await saveRuntimeSettings({
      chromePath: runtimeForm.chromePath,
      taojinEnabled: runtimeForm.taojinEnabled,
      taojinProfile: runtimeForm.taojinProfile,
      taojinPort: runtimeForm.taojinPort,
      doubaoAccounts: doubaoDraft.value.map(({ id, label, profile, port }) => ({ id, label, profile, port })),
    });
    const r = await openDoubaoWindow({ account: acc.id });
    doubaoStatusMap[acc.id] = { open: true, loggedIn: !!r?.loggedIn };
    message.info(r?.loggedIn ? `${acc.label} 已登录` : `已打开 ${acc.label}，请在弹出的窗口中完成登录`);
  } catch (e) {
    message.error(`打开 ${acc.label} 失败：` + (e?.message ?? e));
  } finally {
    openingId.value = '';
  }
}

async function openTaojinWindow() {
  openingTaojin.value = true;
  try {
    await saveRuntimeSettings({
      chromePath: runtimeForm.chromePath,
      taojinEnabled: runtimeForm.taojinEnabled,
      taojinProfile: runtimeForm.taojinProfile,
      taojinPort: runtimeForm.taojinPort,
    });
    const r = await openTaojinLogin();
    Object.assign(taojinStatus, {
      open: true,
      loggedIn: !!r?.loggedIn,
      userName: r?.userName ?? null,
    });
    message.info(r?.loggedIn ? '淘金出海已登录' : '已打开淘金出海窗口，请在窗口内登录');
  } catch (e) {
    message.error('打开淘金出海失败：' + (e?.message ?? e));
  } finally {
    openingTaojin.value = false;
  }
}

/* ── 2. 提示词反推（VLM API） ── */
const savingAsk = ref(false);
const askTesting = ref(false);
const askModelsLoading = ref(false);
const askModels = ref([]);
const askModelEfforts = reactive({});
const askTestResult = ref(null);
const askApiKeyInput = ref('');
const askReasoningEfforts = ref(['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh']);
const askForm = reactive({
  channel: 'direct',
  baseUrl: '',
  model: '',
  reasoningEffort: 'medium',
  keyConfigured: false,
  keySource: null,
  missing: [],
});
const EFFORT_LABELS = {
  '': '不传（跟随模型默认）',
  none: 'none（关闭推理）',
  minimal: 'minimal（极低）',
  low: 'low（低）',
  medium: 'medium（中）',
  high: 'high（高）',
  xhigh: 'xhigh（超高）',
};
const reasoningEffortOptions = computed(() => {
  const modelKey = String(askForm.model ?? '').trim();
  const specific = modelKey && Array.isArray(askModelEfforts[modelKey]) && askModelEfforts[modelKey].length
    ? ['', ...askModelEfforts[modelKey]]
    : (askReasoningEfforts.value.length ? askReasoningEfforts.value : ['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh']);
  const merged = [...new Set(specific)];
  if (askForm.reasoningEffort !== undefined && !merged.includes(askForm.reasoningEffort)) {
    merged.push(askForm.reasoningEffort);
  }
  return merged.map((v) => ({ value: v, label: EFFORT_LABELS[v] ?? v }));
});
const filteredModelOptions = computed(() => {
  const q = String(askForm.model ?? '').trim().toLowerCase();
  const list = q ? askModels.value.filter((m) => m.toLowerCase().includes(q)) : askModels.value;
  return list.slice(0, 100).map((m) => ({ value: m }));
});

async function onFetchAskModels() {
  askModelsLoading.value = true;
  try {
    const r = await fetchCutoutAskModels({
      baseUrl: askForm.baseUrl,
      ...(askApiKeyInput.value.trim() ? { apiKey: askApiKeyInput.value.trim() } : {}),
    });
    askModels.value = Array.isArray(r?.models) ? r.models : [];
    for (const k of Object.keys(askModelEfforts)) delete askModelEfforts[k];
    Object.assign(askModelEfforts, r?.modelEfforts ?? {});
    if (r?.baseUrl && r.baseUrl !== askForm.baseUrl) {
      askForm.baseUrl = r.baseUrl;
    }
    const hasMeta = Object.keys(askModelEfforts).length > 0;
    message.success(`已获取 ${askModels.value.length} 个模型${hasMeta ? '（含推理强度档位）' : ''}，点击输入框即可搜索选择`);
  } catch (e) {
    message.error(String(e?.message ?? e));
  } finally {
    askModelsLoading.value = false;
  }
}

async function loadAsk() {
  const r = await fetchCutoutAskConfig();
  Object.assign(askForm, {
    channel: r?.channel === 'vlm' ? 'vlm' : 'direct',
    baseUrl: r?.baseUrl ?? '',
    model: r?.model ?? '',
    reasoningEffort: r?.reasoningEffort ?? 'medium',
    keyConfigured: !!r?.keyConfigured,
    keySource: r?.keySource ?? null,
    missing: r?.missing ?? [],
  });
  askReasoningEfforts.value = r?.reasoningEfforts ?? [];
}

async function onSaveAsk() {
  savingAsk.value = true;
  try {
    const r = await saveCutoutAskConfig({
      channel: askForm.channel,
      baseUrl: askForm.baseUrl,
      model: askForm.model,
      reasoningEffort: askForm.reasoningEffort,
      ...(askApiKeyInput.value.trim() ? { apiKey: askApiKeyInput.value.trim() } : {}),
    });
    Object.assign(askForm, {
      channel: r?.channel === 'vlm' ? 'vlm' : 'direct',
      baseUrl: r?.baseUrl ?? askForm.baseUrl,
      model: r?.model ?? askForm.model,
      reasoningEffort: r?.reasoningEffort ?? askForm.reasoningEffort,
      keyConfigured: !!r?.keyConfigured,
      keySource: r?.keySource ?? null,
      missing: r?.missing ?? [],
    });
    askApiKeyInput.value = '';
    if (askForm.missing?.length) {
      message.warning(`已保存，但 VLM 反推仍缺：${askForm.missing.join(' / ')}`);
    } else {
      message.success('VLM 反推配置已保存');
    }
  } catch (e) {
    message.error('保存失败：' + (e?.message ?? e));
  } finally {
    savingAsk.value = false;
  }
}

async function onTestAskVlm() {
  askTesting.value = true;
  askTestResult.value = null;
  try {
    const r = await testCutoutAskConfig({
      baseUrl: askForm.baseUrl,
      model: askForm.model,
      reasoningEffort: askForm.reasoningEffort,
      ...(askApiKeyInput.value.trim() ? { apiKey: askApiKeyInput.value.trim() } : {}),
    });
    askTestResult.value = { ok: true, message: `连接成功（${r.model} · ${r.ms}ms · 回复：${r.reply}）` };
  } catch (e) {
    askTestResult.value = { ok: false, message: String(e?.message ?? e) };
  } finally {
    askTesting.value = false;
  }
}

/* ── 3. 工作目录与并发 ── */
const savingDirs = ref(false);
const dirsForm = reactive({ inputDir: '', outDir: '', promptDir: '', askConcurrency: 8 });
const dirDefaults = reactive({ inputDir: 'data/cutout/in', outDir: 'data/cutout/out', promptDir: 'data/cutout/prompts', askConcurrency: 8 });
const dirLimits = reactive({ askConcurrencyMin: 1, askConcurrencyMax: 32 });
const dirsMoved = ref([]);

async function loadDirs() {
  const r = await fetchCutoutSettings();
  Object.assign(dirDefaults, r?.defaults ?? {});
  Object.assign(dirLimits, r?.limits ?? {});
  Object.assign(dirsForm, {
    inputDir: r?.settings?.inputDir ?? dirDefaults.inputDir,
    outDir: r?.settings?.outDir ?? dirDefaults.outDir,
    promptDir: r?.settings?.promptDir ?? dirDefaults.promptDir,
    askConcurrency: r?.settings?.askConcurrency ?? dirDefaults.askConcurrency,
  });
}

function resetDirs() {
  Object.assign(dirsForm, dirDefaults);
  dirsMoved.value = [];
}

async function onSaveDirs() {
  savingDirs.value = true;
  try {
    const r = await saveCutoutSettings({
      inputDir: dirsForm.inputDir,
      outDir: dirsForm.outDir,
      promptDir: dirsForm.promptDir,
      askConcurrency: dirsForm.askConcurrency,
    });
    Object.assign(dirsForm, r?.settings ?? {});
    dirsMoved.value = r?.moved ?? [];
    if (dirsMoved.value.length) {
      message.warning(`已保存，但 ${dirsMoved.value.length} 个目录发生了变更（旧文件不会自动搬移）`);
    } else {
      message.success('目录与并发配置已保存');
    }
  } catch (e) {
    message.error('保存失败：' + (e?.message ?? e));
  } finally {
    savingDirs.value = false;
  }
}

async function openDir(kind) {
  try {
    await openCutoutFolder(kind);
  } catch (e) {
    message.error('打开目录失败：' + (e?.message ?? e));
  }
}

async function onSaveAll() {
  savingAll.value = true;
  try {
    const [rtRes, askRes, dirRes] = await Promise.all([
      saveRuntimeSettings({
        chromePath: runtimeForm.chromePath,
        taojinEnabled: runtimeForm.taojinEnabled,
        taojinProfile: runtimeForm.taojinProfile,
        taojinPort: runtimeForm.taojinPort,
        doubaoAccounts: doubaoDraft.value.map(({ id, label, profile, port }) => ({ id, label, profile, port })),
      }),
      saveCutoutAskConfig({
        channel: askForm.channel,
        baseUrl: askForm.baseUrl,
        model: askForm.model,
        reasoningEffort: askForm.reasoningEffort,
        ...(askApiKeyInput.value.trim() ? { apiKey: askApiKeyInput.value.trim() } : {}),
      }),
      saveCutoutSettings({
        inputDir: dirsForm.inputDir,
        outDir: dirsForm.outDir,
        promptDir: dirsForm.promptDir,
        askConcurrency: dirsForm.askConcurrency,
      }),
    ]);

    Object.assign(runtimeForm, rtRes.runtime ?? {});
    detectedChrome.value = rtRes?.detectedChrome ?? '';
    effectiveChrome.value = rtRes?.effectiveChrome ?? '';
    chromeExists.value = !!rtRes?.chromeExists;
    doubaoDraft.value = (rtRes?.doubaoAccounts ?? []).map((a) => ({
      _uid: uidSeq++,
      id: a.id,
      label: a.label,
      profile: a.profile,
      port: a.port,
    }));

    Object.assign(askForm, {
      channel: askRes?.channel === 'vlm' ? 'vlm' : 'direct',
      baseUrl: askRes?.baseUrl ?? askForm.baseUrl,
      model: askRes?.model ?? askForm.model,
      reasoningEffort: askRes?.reasoningEffort ?? askForm.reasoningEffort,
      keyConfigured: !!askRes?.keyConfigured,
      keySource: askRes?.keySource ?? null,
      missing: askRes?.missing ?? [],
    });
    askApiKeyInput.value = '';

    Object.assign(dirsForm, dirRes?.settings ?? {});
    dirsMoved.value = dirRes?.moved ?? [];

    const warns = [];
    if (askForm.missing?.length) warns.push(`VLM 反推仍缺：${askForm.missing.join(' / ')}`);
    if (dirsMoved.value.length) warns.push(`${dirsMoved.value.length} 个目录已变更（旧文件不自动搬移）`);
    if (warns.length) message.warning(`已保存，但请注意：${warns.join('；')}`);
    else message.success('全部设置已保存');

    await loadLiveStatuses();
  } catch (e) {
    message.error('保存失败：' + (e?.message ?? e));
  } finally {
    savingAll.value = false;
  }
}

async function loadAll() {
  refreshing.value = true;
  try {
    await Promise.all([loadRuntime(), loadAsk(), loadDirs()]);
    await loadLiveStatuses();
  } catch (e) {
    message.error('加载配置失败：' + (e?.message ?? e));
  } finally {
    refreshing.value = false;
  }
}

onMounted(loadAll);
</script>

<style scoped>
.settings-page {
  max-width: 960px;
  margin: 0 auto;
}

.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.page-title {
  margin: 0 0 2px;
  font-size: 18px;
  font-weight: 600;
  color: #111827;
}

.hint {
  font-size: 12px;
  color: #8c8c8c;
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.section-card {
  margin-bottom: 14px;
}

.field-status {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  flex-wrap: wrap;
}

.account-row {
  padding: 10px 12px;
  margin-bottom: 8px;
  border: 1px solid #eef1f6;
  border-radius: 8px;
  background: #fafbfd;
}

.account-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.account-idx {
  font-size: 12px;
  font-weight: 600;
  color: #475569;
}

.taojin-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.toggle-title {
  font-size: 13px;
  font-weight: 500;
  color: #1f2937;
}

.model-picker {
  display: flex;
  align-items: center;
  gap: 6px;
}

.save-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  background: #ffffff;
  border: 1px solid #e8ecf2;
  border-radius: 10px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}
</style>
