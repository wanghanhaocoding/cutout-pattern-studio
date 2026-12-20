import { createRouter, createWebHistory } from 'vue-router';

const LAST_PAGE_KEY = 'ui:lastPage';
const LANDING_PAGES = ['/pod/cutout', '/pod/pattern'];
const DEFAULT_LANDING = '/pod/cutout';

function landingPath() {
  try {
    const last = localStorage.getItem(LAST_PAGE_KEY);
    if (last && LANDING_PAGES.includes(last)) return last;
  } catch { /* 隐私模式下读不到就用默认 */ }
  return DEFAULT_LANDING;
}

const routes = [
  { path: '/', redirect: () => landingPath() },
  {
    path: '/pod/cutout',
    name: 'PodCutout',
    component: () => import('@/views/pod/cutout.vue'),
    meta: { title: '批量抠图' },
  },
  {
    path: '/pod/pattern',
    name: 'PodPattern',
    component: () => import('@/views/pod/pattern.vue'),
    meta: { title: '场景换图' },
  },
  {
    path: '/settings',
    name: 'Settings',
    component: () => import('@/views/settings/index.vue'),
    meta: { title: '设置' },
  },
  { path: '/:pathMatch(.*)*', redirect: '/pod/cutout' },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

router.afterEach((to) => {
  if (to.meta?.title) document.title = `${to.meta.title} - 批量抠图 & 场景换图工作台`;
  if (LANDING_PAGES.includes(to.path)) {
    try { localStorage.setItem(LAST_PAGE_KEY, to.path); } catch { /* 忽略 */ }
  }
});

export default router;
