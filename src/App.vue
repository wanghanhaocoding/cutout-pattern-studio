<template>
  <div class="studio-app">
    <a-layout class="studio-layout">
      <a-layout-header class="studio-header">
        <div class="studio-brand">
          <span class="brand-dot" />
          <span class="logo-text">批量抠图 &amp; 场景换图</span>
        </div>

        <nav class="studio-tabs" aria-label="主导航">
          <button
            v-for="item in navItems"
            :key="item.key"
            type="button"
            class="nav-pill"
            :class="{ active: activeKey === item.key }"
            @click="onNavClick(item.key)"
          >
            <component :is="item.icon" class="nav-icon" />
            <span>{{ item.label }}</span>
          </button>
        </nav>
      </a-layout-header>

      <a-layout-content class="studio-body">
        <div class="studio-view">
          <router-view />
        </div>
      </a-layout-content>
    </a-layout>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { ScissorOutlined, SwapOutlined, SettingOutlined } from '@ant-design/icons-vue';

const router = useRouter();
const route = useRoute();
const activeKey = ref('cutout');

const navItems = [
  { key: 'cutout', icon: ScissorOutlined, label: '批量抠图' },
  { key: 'pattern', icon: SwapOutlined, label: '场景换图' },
  { key: 'settings', icon: SettingOutlined, label: '设置' },
];

function onNavClick(key) {
  if (key === 'cutout') router.push('/pod/cutout');
  else if (key === 'pattern') router.push('/pod/pattern');
  else if (key === 'settings') router.push('/settings');
}

watch(
  () => route.path,
  (p) => {
    if (p.startsWith('/pod/pattern')) activeKey.value = 'pattern';
    else if (p.startsWith('/settings')) activeKey.value = 'settings';
    else activeKey.value = 'cutout';
  },
  { immediate: true },
);
</script>

<style scoped>
.studio-app,
.studio-layout {
  height: 100%;
  background: #f3f5f9;
}

.studio-header {
  display: flex;
  align-items: center;
  gap: 24px;
  height: 54px;
  padding: 0 20px;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid #e6eaf0;
  line-height: normal;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
  z-index: 10;
}

.studio-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  white-space: nowrap;
}

.brand-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: linear-gradient(135deg, #2563eb, #6366f1);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14);
}

.logo-text {
  font-size: 15px;
  font-weight: 600;
  color: #111827;
  letter-spacing: 0.2px;
}

.studio-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px;
  background: #f1f4f9;
  border-radius: 9px;
}

.nav-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 14px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: #4b5563;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.18s ease;
}

.nav-pill:hover {
  color: #111827;
  background: rgba(255, 255, 255, 0.65);
}

.nav-pill.active {
  background: #ffffff;
  color: #1677ff;
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
}

.nav-icon {
  font-size: 14px;
}

.studio-body {
  padding: 14px 20px 20px;
  overflow: auto;
  background: #f3f5f9;
  height: calc(100% - 54px);
}

.studio-view {
  min-height: 100%;
}
</style>
