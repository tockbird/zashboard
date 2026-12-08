/**
 * 策略组写服务（跑在路由器上的容器，仅局域网可达）。
 * 内核没有「新建策略组」的 API，所以只能由这个服务改配置文件 + 热重载。
 */

const WRITER_PORT = 18099

let writerBaseOverride = ''

/** 通过域名访问面板时，writer 可能不在同 host 的同一个端口上，允许配置文件指定 */
export const setWriterBaseUrl = (url: string) => {
  writerBaseOverride = url.replace(/\/$/, '')
}

const base = () =>
  writerBaseOverride || `${window.location.protocol}//${window.location.hostname}:${WRITER_PORT}`

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error))

export const checkWriter = async () => {
  try {
    const res = await fetch(`${base()}/api/health`, { signal: AbortSignal.timeout(3000) })
    return res.ok
  } catch {
    return false
  }
}

export type CreateGroupPayload = {
  name: string
  type: string
  providers?: string[]
  proxies?: string[]
}

export const createGroupAPI = async (payload: CreateGroupPayload) => {
  let res: Response
  try {
    res = await fetch(`${base()}/api/groups`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    })
  } catch (error) {
    throw new Error(`WRITER_UNREACHABLE: ${describe(error)}`)
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
  return data as { ok: boolean; groups: string[] }
}

export const deleteGroupAPI = async (name: string) => {
  const res = await fetch(`${base()}/api/groups/${encodeURIComponent(name)}`, { method: 'DELETE' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
  return data as { ok: boolean; groups: string[] }
}

export const listGroupsAPI = async () => {
  const res = await fetch(`${base()}/api/groups`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return (data.groups || []) as string[]
}

export type GroupSpec = {
  name: string
  type: string
  use: string[]
  proxies: string[]
}

export const getGroupAPI = async (name: string) => {
  const res = await fetch(`${base()}/api/groups/${encodeURIComponent(name)}`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data as GroupSpec
}

export const updateGroupAPI = async (name: string, payload: Partial<CreateGroupPayload>) => {
  const res = await fetch(`${base()}/api/groups/${encodeURIComponent(name)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
  return data as { ok: boolean; groups: string[] }
}

export type DeviceMode = 'direct' | 'rules' | 'global'

export type DeviceRoute = {
  ip: string
  mode: DeviceMode
  /** mode 为 group 时的专属策略组名 */
  group?: string
}

export const listDeviceModesAPI = async () => {
  const res = await fetch(`${base()}/api/device-modes`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return (data.devices || []) as DeviceRoute[]
}

export const setDeviceModeAPI = async (ip: string, mode: DeviceMode, group?: string) => {
  const res = await fetch(`${base()}/api/device-modes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ip, mode, group }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
  return data as { ok: boolean; ip: string; mode: DeviceMode }
}

export const deleteDeviceModeAPI = async (ip: string) => {
  const res = await fetch(`${base()}/api/device-modes`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ip }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
  return data as { ok: boolean; ip: string }
}

export type Binding = { ip: string; group: string; noResolve?: boolean }

export const listBindingsAPI = async () => {
  const res = await fetch(`${base()}/api/bindings`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return (data.bindings || []) as Binding[]
}

export const bindDeviceAPI = async (ip: string, group: string, node?: string) => {
  const res = await fetch(`${base()}/api/bindings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ip, group, node }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
  return data
}

export const unbindDeviceAPI = async (ip: string) => {
  const res = await fetch(`${base()}/api/bindings`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ip }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
  return data
}

export type DomainTarget = 'direct' | 'proxy'

export type DomainRule = { type: string; domain: string; target: DomainTarget }

export const listDomainsAPI = async () => {
  const res = await fetch(`${base()}/api/domains`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return (data.domains || []) as DomainRule[]
}

export const addDomainAPI = async (domain: string, target: DomainTarget) => {
  const res = await fetch(`${base()}/api/domains`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ domain, target }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
  return data
}

export const deleteDomainAPI = async (domain: string) => {
  const res = await fetch(`${base()}/api/domains`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ domain }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
  return data
}

// ---------- DNS 分流策略（dns.nameserver-policy）----------
// 内核的 /rules 接口不返回 DNS 规则，这些是 dns 配置项，只能由 writer 读写
// user.yaml（ShellCrash 会把它覆盖进运行态配置），改完自动热重载。

export type DnsRule = { match: string; servers: string[] }

export type DnsRuleList = { rules: DnsRule[]; nameservers: string[] }

export const listDnsRulesAPI = async () => {
  const res = await fetch(`${base()}/api/dns-rules`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data as DnsRuleList
}

export const setDnsRuleAPI = async (
  match: string,
  servers: string[],
  previousMatch?: string,
  index?: number,
) => {
  const res = await fetch(`${base()}/api/dns-rules`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ match, servers, previousMatch, index }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
  return data as { ok: boolean } & DnsRuleList
}

export const deleteDnsRuleAPI = async (match: string) => {
  const res = await fetch(`${base()}/api/dns-rules`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ match }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
  return data as { ok: boolean } & DnsRuleList
}

/**
 * 面板配置存储：writer 侧的 panel-storage.json，作为配置的权威来源，
 * 浏览器不再用 localStorage 存任何面板状态。
 */
export const getPanelStorageAPI = async (): Promise<Record<string, string>> => {
  const res = await fetch(`${base()}/api/storage`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data as Record<string, string>
}

export const setPanelStorageAPI = async (values: Record<string, string | null>) => {
  const res = await fetch(`${base()}/api/storage`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ values }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data as { ok: boolean; count: number }
}

export type ProviderSpec = {
  name: string
  type: string
  url: string
  interval: string
  path: string
}

export const listProvidersAPI = async () => {
  const res = await fetch(`${base()}/api/providers`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return (data.providers || []) as ProviderSpec[]
}

/** 改订阅地址：写回内核配置并热重载 */
export const updateProviderAPI = async (name: string, url: string) => {
  const res = await fetch(`${base()}/api/providers/${encodeURIComponent(name)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data as { ok: boolean; name: string; url: string }
}

// ---------- hosts（本地域名映射）----------
// mihomo 的 hosts: 段，让内网域名指向内网 IP，如 nas.home -> 192.168.50.214

export type HostEntry = { host: string; ips: string[] }

export const listHostsAPI = async () => {
  const res = await fetch(`${base()}/api/hosts`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return (data.hosts || []) as HostEntry[]
}

export const setHostAPI = async (host: string, ips: string[]) => {
  const res = await fetch(`${base()}/api/hosts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ host, ips }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
  return data as { ok: boolean; host: string; ips: string[] }
}

export const deleteHostAPI = async (host: string) => {
  const res = await fetch(`${base()}/api/hosts`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ host }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.detail || data.error || `HTTP ${res.status}`)
  return data as { ok: boolean; host: string }
}

/** 问内核该域名现在解析成什么，用来验证 hosts 是否生效 */
export const resolveHostAPI = async (host: string) => {
  const res = await fetch(`${base()}/api/hosts/resolve?host=${encodeURIComponent(host)}`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data as { host: string; ips: string[] }
}
