import { activeUuid, backendList } from '@/store/setup'
import { substoreBaseUrl, substoreTarget } from '@/store/substore'
import type { Backend } from '@/types'

/**
 * 启动时读面板同目录的 config.json，把后端配置写进去就不用每个浏览器/每个域名各配一次。
 * 文件没有、格式不对、或者探测 /version 不通 —— 都退回原来的行为（localStorage 或配置页）。
 *
 * 例：
 * {
 *   "backend": { "host": "192.168.50.1", "port": "9999" },
 *   "substore": { "baseUrl": "http://192.168.50.227:3001/2f8a1c9d4e7b" }
 * }
 */

const CONFIG_URL = './config.json'
const PROBE_TIMEOUT = 4000

type RawBackend = Partial<Backend> & { host?: string; port?: string }

type FileConfig = {
  backend?: RawBackend
  backends?: RawBackend[]
  activeUuid?: string
  substore?: { baseUrl?: string; target?: string }
}

export type BootResult = 'applied' | 'unreachable' | 'absent'

const normalize = (raw: RawBackend): Backend => {
  const host = raw.host || window.location.hostname
  const port = raw.port || (window.location.protocol === 'https:' ? '443' : '9999')
  return {
    type: 'clash',
    protocol: (raw.protocol || window.location.protocol.replace(':', '')) as Backend['protocol'],
    host,
    port,
    secondaryPath: raw.secondaryPath || '',
    password: raw.password || '',
    username: raw.username,
    uuid: raw.uuid || `file-${host}-${port}`,
    label: raw.label || '',
    disableUpgradeCore: raw.disableUpgradeCore,
    disableTunMode: raw.disableTunMode,
  } as Backend
}

const probeBackend = async (backend: Backend) => {
  const base = `${backend.protocol}://${backend.host}:${backend.port}`
  const path = backend.secondaryPath ? `/${backend.secondaryPath.replace(/^\/+/, '')}` : ''
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT)

  try {
    const res = await fetch(`${base}${path}/version`, {
      signal: controller.signal,
      headers: backend.password ? { Authorization: `Bearer ${backend.password}` } : {},
    })
    return res.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export const loadBootConfig = async (): Promise<BootResult> => {
  let config: FileConfig

  try {
    const res = await fetch(CONFIG_URL, { cache: 'no-store' })
    if (!res.ok) return 'absent'
    config = (await res.json()) as FileConfig
  } catch {
    return 'absent'
  }

  const rawList = config.backends?.length ? config.backends : config.backend ? [config.backend] : []

  if (!rawList.length) return 'absent'

  const list = rawList.map(normalize)
  const active = list.find((item) => item.uuid === config.activeUuid) || list[0]

  const reachable = await probeBackend(active)
  if (!reachable) {
    console.warn('[boot-config] 配置里的后端连不通，回退到浏览器本地配置', active)
    return 'unreachable'
  }

  backendList.value = list
  activeUuid.value = active.uuid

  if (typeof config.substore?.baseUrl === 'string') substoreBaseUrl.value = config.substore.baseUrl
  if (typeof config.substore?.target === 'string') substoreTarget.value = config.substore.target

  return 'applied'
}
