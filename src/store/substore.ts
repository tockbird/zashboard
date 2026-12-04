import { useStorage } from '@/composables/use-storage'

export const SUBSTORE_KEY_PREFIX = 'config/substore'

/**
 * Sub-Store 后端的完整地址，形如 http://192.168.1.10:3001/2f8a1c9d4e7b
 * 其中末尾的随机串是 SUB_STORE_FRONTEND_BACKEND_PATH
 */
export const substoreBaseUrl = useStorage<string>(`${SUBSTORE_KEY_PREFIX}/base-url`, '')

/** 生成订阅时的目标平台，mihomo 即 Clash.Meta 内核 */
export const substoreTarget = useStorage<string>(`${SUBSTORE_KEY_PREFIX}/target`, 'mihomo')

export const isSubstoreConfigured = () => substoreBaseUrl.value.trim().length > 0
