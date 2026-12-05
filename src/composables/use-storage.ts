import { panelStorage } from '@/store/panel-storage'
import type { StorageLike, UseStorageOptions } from '@vueuse/core'
import { useStorage as useVueUseStorage } from '@vueuse/core'
import type { MaybeRefOrGetter } from 'vue'

/**
 * 面板状态一律存服务端（路由器上的 panel-storage.json），浏览器只保留内存副本；
 * 需要会话级或临时存储的调用点自己显式传 storage（例如 sessionStorage）。
 */
export function useStorage<T>(
  key: MaybeRefOrGetter<string>,
  defaults: MaybeRefOrGetter<T>,
  storage?: StorageLike,
  options?: UseStorageOptions<T>,
) {
  return useVueUseStorage(key, defaults, storage ?? panelStorage, {
    writeDefaults: false,
    ...options,
  })
}
