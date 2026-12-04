import '@/helper/dayjs'
import 'tippy.js/animations/scale.css'
import 'tippy.js/dist/tippy.css'
import { createApp } from 'vue'
import App from './App.vue'
import { loadFonts } from './assets/load-fonts'
import './assets/main.css'
import { applyCustomCSS, applyCustomThemes, applyKsuTheme } from './helper'
import { i18n } from './i18n'
import router from './router'
import { loadBootConfig } from './store/boot-config'

const isEdge = /Edg\//.test(navigator.userAgent)

if (isEdge) {
  const originalReplaceState = history.replaceState
  history.replaceState = function (...args) {
    if (document.visibilityState === 'hidden') return
    return originalReplaceState.apply(this, args)
  }
}

applyCustomThemes()
applyCustomCSS()
applyKsuTheme()
loadFonts()

const app = createApp(App)

// 必须先读配置再装路由：router 安装时就会触发首次导航，
// 那时守卫若看不到后端会把人踢到配置页，之后再填也回不去了。
loadBootConfig().finally(() => {
  app.use(router)
  app.use(i18n)
  app.mount('#app')
})
