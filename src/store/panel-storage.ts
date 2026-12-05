/**
 * 面板配置存储中枢。
 *
 * 配置只有一份，放在路由器上（writer 服务的 panel-storage.json），
 * 浏览器不再用 localStorage 存任何面板状态：换设备、清缓存、重装面板都照样在。
 *
 * 流程：
 *   启动  loadPanelStorage() 先把服务端配置拉进内存，再加载应用（首屏就读到最新值）
 *   写入  useStorage 适配器 → 内存立刻更新 → 防抖 400ms 推给服务端
 *
 * 一次性迁移：首次接入时把浏览器里旧的 localStorage 内容整体搬上服务端，
 * 搬完就清掉本地那份，之后只有服务端一份。
 */

import { getPanelStorageAPI, setPanelStorageAPI, setWriterBaseUrl } from '@/api/writer'

/** 服务端是否已经被接管过；没有的话做一次旧数据迁移 */
const INITIALIZED_KEY = '__meta/initialized'

const FLUSH_DELAY = 400
const MAX_PENDING = 200
/** 单次请求的体积上限，超过就拆批 */
const CHUNK_LIMIT = 512 * 1024

/** 服务端配置的内存镜像，唯一数据源 */
const values = new Map<string, string>()

/** 待推送到服务端的改动 */
const pending = new Map<string, string | null>()

let flushTimer: ReturnType<typeof setTimeout> | null = null
let ready = false
let failed = false

export const getPanelValue = (key: string) => values.get(key) ?? null

export const setPanelValue = (key: string, value: string) => {
  values.set(key, value)
  queue(key, value)
}

export const removePanelValue = (key: string) => {
  values.delete(key)
  queue(key, null)
}

/** 整份配置的快照，导出设置时用 */
export const getPanelSnapshot = () => Object.fromEntries(values)

const queue = (key: string, value: string | null) => {
  if (!ready) return

  pending.set(key, value)
  if (pending.size > MAX_PENDING) pending.delete(pending.keys().next().value!)

  if (failed) return
  if (flushTimer) clearTimeout(flushTimer)
  flushTimer = setTimeout(() => {
    flushTimer = null
    void flush()
  }, FLUSH_DELAY)
}

/** 大改动里可能有几百 KB 的缓存值，一次发太多会被服务端拒收，按体积拆批 */
const splitBatch = (batch: Record<string, string | null>) => {
  const chunks: Record<string, string | null>[] = []
  let current: Record<string, string | null> = {}
  let size = 0

  for (const [key, value] of Object.entries(batch)) {
    const entrySize = key.length + (value?.length ?? 0) + 16

    if (size + entrySize > CHUNK_LIMIT && Object.keys(current).length) {
      chunks.push(current)
      current = {}
      size = 0
    }

    current[key] = value
    size += entrySize
  }

  if (Object.keys(current).length) chunks.push(current)

  return chunks
}

export const flush = async () => {
  if (!pending.size) return

  const batch = Object.fromEntries(pending)
  pending.clear()

  for (const chunk of splitBatch(batch)) {
    try {
      await setPanelStorageAPI(chunk)
    } catch (error) {
      // 写失败放回队列，等 writer 恢复后重试
      for (const [key, value] of Object.entries(chunk)) {
        if (!pending.has(key)) pending.set(key, value)
      }
      if (!failed) {
        console.warn('[panel-storage] 写入服务端失败，配置暂时只在内存里', error)
        failed = true
        setTimeout(() => {
          failed = false
          void flush()
        }, 30_000)
      }
      return
    }
  }
}

/** 给 useStorage 用的存储适配器：读写内存镜像并同步到服务端 */
export const panelStorage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => {
    values.set(key, value)
    queue(key, value)
  },
  removeItem: (key: string) => {
    values.delete(key)
    queue(key, null)
  },
}

const legacyLocalKeys = () => {
  const keys: string[] = []

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key) keys.push(key)
  }

  return keys
}

/** writer 的地址：优先取面板同目录 config.json 里的 writer.baseUrl */
const resolveWriterBase = async () => {
  try {
    const res = await fetch('./config.json', { cache: 'no-store' })
    if (res.ok) {
      const config = await res.json()
      const url = config?.writer?.baseUrl
      if (typeof url === 'string' && url) {
        setWriterBaseUrl(url)
        return
      }
    }
  } catch {
    // 没有配置文件就用同 host 的默认端口
  }
}

/**
 * 启动第一步：把服务端配置拉进内存。
 * 必须在任何 store 模块被加载之前调用，否则首屏会读到默认值。
 */
export const loadPanelStorage = async () => {
  let server: Record<string, string> = {}

  await resolveWriterBase()

  try {
    server = await getPanelStorageAPI()
  } catch (error) {
    console.warn('[panel-storage] 读取服务端配置失败，本次使用默认配置', error)
    ready = true
    failed = true
    setTimeout(() => {
      failed = false
      void loadPanelStorage()
    }, 30_000)
    return
  }

  const initialized = Object.prototype.hasOwnProperty.call(server, INITIALIZED_KEY)
  const serverKeys = Object.keys(server).filter((key) => key !== INITIALIZED_KEY)

  if (!initialized) {
    // 首次接管：把浏览器里旧的数据整体搬上服务端，之后本地那份就作废了
    const migrated: Record<string, string | null> = {}
    for (const key of legacyLocalKeys()) {
      const value = localStorage.getItem(key)
      if (value === null) continue
      migrated[key] = value
    }

    if (Object.keys(migrated).length) {
      migrated[INITIALIZED_KEY] = '1'

      for (const [key, value] of Object.entries(migrated)) {
        if (value === null) continue
        values.set(key, value)
        pending.set(key, value)
      }
      await flush()

      // 迁移完就把本地那份清掉，只留服务端一份
      for (const key of legacyLocalKeys()) localStorage.removeItem(key)
    } else {
      // 本地没有旧数据：服务端现有的内容直接生效
      for (const key of serverKeys) values.set(key, server[key]!)
    }
  } else {
    for (const key of serverKeys) values.set(key, server[key]!)
  }

  ready = true
}
