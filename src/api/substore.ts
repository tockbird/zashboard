import { substoreBaseUrl, substoreTarget } from '@/store/substore'
import axios from 'axios'

/** Sub-Store 的订阅条目（字段随版本变化，只声明用到的部分） */
export interface SubStoreSubscription {
  name: string
  source: 'remote' | 'local'
  url: string
  ua?: string
  subUserinfo?: string
  noFlow?: boolean
  [key: string]: unknown
}

export interface SubStoreFlow {
  upload?: number
  download?: number
  total?: number
  expire?: number
  remainingDays?: number
  [key: string]: unknown
}

export interface SubStorePayload {
  name: string
  source: 'remote' | 'local'
  url: string
  ua: string
}

export const normalizeBaseUrl = (raw: string) => raw.trim().replace(/\/+$/, '')

/**
 * 独立实例：不能复用全局 axios，
 * 那里有拦截器会把 baseURL 覆盖成 Clash 内核地址并注入 Bearer 密码。
 */
const client = axios.create({ timeout: 30000 })

client.interceptors.request.use((config) => {
  const base = normalizeBaseUrl(substoreBaseUrl.value)
  if (!base) return Promise.reject(new Error('SUBSTORE_NOT_CONFIGURED'))
  config.baseURL = base
  return config
})

interface SubStoreResponse<T> {
  status: string
  data?: T
  message?: string
}

const unwrap = <T>(payload: SubStoreResponse<T> | undefined) => {
  if (!payload) throw new Error('SUBSTORE_EMPTY_RESPONSE')
  if (payload.status !== 'success') throw new Error(payload.message || `SUBSTORE_${payload.status}`)
  return payload.data as T
}

export const listSubscriptionsAPI = async () => {
  const res = await client.get<SubStoreResponse<SubStoreSubscription[]>>('/api/subs')
  return unwrap(res.data) ?? []
}

export const createSubscriptionAPI = async (subscription: SubStorePayload) => {
  const res = await client.post<SubStoreResponse<SubStoreSubscription>>('/api/subs', subscription)
  return unwrap(res.data)
}

export const updateSubscriptionAPI = async (name: string, subscription: SubStorePayload) => {
  const res = await client.patch<SubStoreResponse<SubStoreSubscription>>(
    `/api/sub/${encodeURIComponent(name)}`,
    subscription,
  )
  return unwrap(res.data)
}

export const deleteSubscriptionAPI = async (name: string) => {
  await client.delete(`/api/sub/${encodeURIComponent(name)}`)
}

export const fetchSubscriptionFlowAPI = async (name: string) => {
  const res = await client.get<SubStoreResponse<SubStoreFlow>>(
    `/api/sub/flow/${encodeURIComponent(name)}`,
  )
  return unwrap(res.data)
}

const buildDownloadPath = (name: string, target: string) =>
  `/download/${encodeURIComponent(name)}?target=${encodeURIComponent(target)}`

/** 给 Clash / Mihomo 客户端用的订阅地址 */
export const buildSubscriptionLink = (name: string, target = substoreTarget.value) =>
  `${normalizeBaseUrl(substoreBaseUrl.value)}${buildDownloadPath(name, target)}`

/** 取回转换后的配置正文，用于直接下发给内核 */
export const fetchSubscriptionContent = async (name: string, target = substoreTarget.value) => {
  const res = await client.get<string>(buildDownloadPath(name, target), {
    responseType: 'text',
    transformResponse: (data) => data,
  })
  return typeof res.data === 'string' ? res.data : String(res.data)
}
