import { createApp } from 'vue'

import App from './App.vue'
import { createAppRouter } from './router'
import { loadEditionManifest, routerBase } from './edition/runtime'
import './styles/global.css'

// 先领取本印次的公开清单，再以该印次子目录为 router base 挂载，
// 保证直达 /editions/<印次>/print-proofs 与站内导航都留在同一印次。
void loadEditionManifest().then((manifest) => {
  const app = createApp(App)
  app.use(createAppRouter(routerBase(manifest)))
  app.mount('#app')
})
