import { createRouter, createWebHistory } from 'vue-router'

import PrintProofs from '@/views/PrintProofs.vue'
import Overview from '@/views/Overview.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

// base 由印次清单 edition.json 的 publicPrefix 决定：
// 根目录旧印次为 '/'，子目录新印次为 '/editions/<印次>/'。
export function createAppRouter(base: string) {
  return createRouter({
    history: createWebHistory(base),
    routes: [
      { path: '/', name: 'overview', component: Overview },
      { path: '/print-proofs', name: 'print-proofs', component: PrintProofs },
      { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
    ],
  })
}

export default createAppRouter('/')
