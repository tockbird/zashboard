import 'tippy.js/animations/scale.css'
import 'tippy.js/dist/tippy.css'
import { createApp } from 'vue'
import './assets/main.css'

const isEdge = /Edg\//.test(navigator.userAgent)

if (isEdge) {
  const originalReplaceState = history.replaceState
  history.replaceState = function (...args) {
    if (document.visibilityState === 'hidden') return
    return originalReplaceState.apply(this, args)
  }
}

/**
 * 配置存在路由器上（writer 服务的 panel-storage.json），所以启动顺序是：
 * 先把服务端配置拉进内存，再加载应用 —— 否则各 store 初始化时读到的都是默认值。
 * 因此下面这些会碰到 store 的模块全部改成动态导入。
 */
const boot = async () => {
  const { loadPanelStorage } = await import('./store/panel-storage')

  await loadPanelStorage()

  const [appModule, routerModule, i18nModule, helperModule, fontsModule, bootConfigModule] =
    await Promise.all([
      import('./App.vue'),
      import('./router'),
      import('./i18n'),
      import('./helper'),
      import('./assets/load-fonts'),
      import('./store/boot-config'),
      import('./helper/dayjs'),
    ])

  const { default: App } = appModule
  const { default: router } = routerModule
  const { i18n } = i18nModule
  const { applyCustomCSS, applyCustomThemes, applyKsuTheme } = helperModule
  const { loadFonts } = fontsModule
  const { loadBootConfig } = bootConfigModule

  applyCustomThemes()
  applyCustomCSS()
  applyKsuTheme()
  loadFonts()

  try {
    // 必须先读配置再装路由：router 安装时就会触发首次导航，
    // 那时守卫若看不到后端会把人踢到配置页，之后再填也回不去了。
    await loadBootConfig()
  } finally {
    const app = createApp(App)

    app.use(router)
    app.use(i18n)
    app.mount('#app')
  }
}

void boot()
