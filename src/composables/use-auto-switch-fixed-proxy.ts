import { driver } from '@/assembly/driver'
import { fetchProxies, fetchProxiesSnapshot } from '@/assembly/proxies'
import { TEST_URL } from '@/constant'
import { showNotification } from '@/helper/notification'
import {
  autoSwitchFixedProxy,
  autoSwitchFixedProxyImprovement,
  autoSwitchFixedProxyInterval,
  autoSwitchFixedProxyThreshold,
  speedtestTimeout,
  speedtestUrl,
} from '@/store/settings'
import { onScopeDispose, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const FIXED_GROUP_FALLBACK = '🔒 固定'

export const useAutoSwitchFixedProxy = () => {
  const { t } = useI18n()
  const checking = ref(false)
  let timer: ReturnType<typeof setInterval> | null = null

  const stop = () => {
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
  }

  const check = async () => {
    if (!autoSwitchFixedProxy.value || checking.value) return

    checking.value = true
    try {
      const proxies = await fetchProxiesSnapshot()
      const group =
        Object.keys(proxies).find(
          (name) => name.includes('固定') && Array.isArray(proxies[name]?.all),
        ) ?? FIXED_GROUP_FALLBACK
      const current = proxies[group]?.now?.trim()
      if (!current) return

      const timeout = Math.min(5000, Math.max(1000, speedtestTimeout.value || 5000))
      const delays = await driver().proxies.testGroup(
        group,
        speedtestUrl.value || TEST_URL,
        timeout,
      )
      const entries = Object.entries(delays)
        .map(([name, delay]) => [name.trim(), Number(delay)] as const)
        .filter(([, delay]) => Number.isFinite(delay) && delay > 0 && delay < timeout)

      const currentDelay = entries.find(([name]) => name === current)?.[1]
      const threshold = Math.max(0, autoSwitchFixedProxyThreshold.value)
      if (currentDelay === undefined || currentDelay <= threshold) return

      const best = entries.filter(([name]) => name !== current).sort((a, b) => a[1] - b[1])[0]
      if (!best) return

      const improvement = Math.max(0, autoSwitchFixedProxyImprovement.value)
      if (currentDelay - best[1] < improvement) return

      await driver().proxies.select(group, best[0])
      await fetchProxies()
      showNotification({
        content: t('autoSwitchFixedProxyDone', { from: current, to: best[0] }),
        type: 'alert-success',
      })
    } catch {
      // 巡检失败时静默跳过，下一轮再试
    } finally {
      checking.value = false
    }
  }

  const start = () => {
    stop()
    if (!autoSwitchFixedProxy.value) return

    const minutes = Math.max(1, autoSwitchFixedProxyInterval.value || 5)
    timer = setInterval(check, minutes * 60_000)
    void check()
  }

  watch(
    [autoSwitchFixedProxy, autoSwitchFixedProxyInterval],
    () => {
      start()
    },
    { immediate: true },
  )

  onScopeDispose(stop)
}
