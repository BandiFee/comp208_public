import './assets/main.css'

import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { applyRouteSeo } from './seo/applyRouteSeo'

const app = createApp(App)
app.use(router)

router.afterEach((to) => {
  applyRouteSeo(to)
})

router.isReady().then(() => {
  applyRouteSeo(router.currentRoute.value)
  app.mount('#app')
})
