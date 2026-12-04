import { activeConnections, downloadTotal, uploadTotal } from '@/assembly/connections'
import { downloadSpeed, memory, uploadSpeed } from '@/assembly/overview'
import { proxyMap } from '@/assembly/proxies'
import { GLOBAL } from '@/constant'
import { prettyBytesHelper, prettySpeedHelper } from '@/helper/utils'
import {
  ArrowDownIcon,
  ArrowsRightLeftIcon,
  ArrowUpIcon,
  CpuChipIcon,
  MapPinIcon,
} from '@heroicons/vue/24/outline'
import type { Options } from 'pretty-bytes'
import { computed, type Component } from 'vue'

export type SidebarStatItem = {
  key: string
  icon: Component
  iconClass?: string
  label: string
  value: string | number
  unit?: string
  total?: string
  totalLabel?: string
  valueClass?: string
  tipLabel?: string
  tipValue?: string
}

export type SidebarStatGridItem = Omit<SidebarStatItem, 'icon' | 'iconClass'>

const splitText = (text: string) => {
  const at = text.lastIndexOf(' ')

  return at === -1
    ? { value: text, unit: '' }
    : { value: text.slice(0, at), unit: text.slice(at + 1) }
}

const splitBytes = (bytes: number, opts?: Options) =>
  splitText(prettyBytesHelper(bytes, { maximumFractionDigits: 1, ...opts }))

const splitSpeed = (bytes: number) => splitText(prettySpeedHelper(bytes))

/** 当前生效的节点：优先取「固定」策略组的当前节点 */
export const currentProxyNode = computed(() => {
  const fixed = Object.values(proxyMap.value).find(
    (proxy) => proxy.name.includes('固定') && Array.isArray(proxy.all),
  )
  const now = fixed?.now ?? proxyMap.value[GLOBAL]?.now ?? ''

  if (!now || now === 'DIRECT' || now === 'REJECT' || now === 'PASS') return ''

  return now
})

/** 窄栏里只显示地区一类的短标识，完整名称放在悬浮提示里 */
const compactNodeName = (name: string) => {
  const parts = name.split('|')

  if (parts.length >= 3) return parts[1].trim() || name

  return name.length > 8 ? `${name.slice(0, 7)}…` : name
}

export const sidebarStatItems = computed<SidebarStatItem[]>(() => {
  const download = splitSpeed(downloadSpeed.value)
  const upload = splitSpeed(uploadSpeed.value)
  const mem = splitBytes(memory.value, { binary: true })

  return [
    {
      key: 'currentNode',
      icon: MapPinIcon,
      label: 'currentNode',
      value: currentProxyNode.value ? compactNodeName(currentProxyNode.value) : '-',
      valueClass: 'sidebar-stat-value-compact',
      tipLabel: 'currentNode',
      tipValue: currentProxyNode.value,
    },
    {
      key: 'connections',
      icon: ArrowsRightLeftIcon,
      label: 'connections',
      value: activeConnections.value.length,
    },
    {
      key: 'download',
      icon: ArrowDownIcon,
      iconClass: 'sidebar-stat-icon-arrow',
      label: 'dlSpeed',
      value: download.value,
      unit: `${download.unit}/s`,
      total: prettyBytesHelper(downloadTotal.value, { maximumFractionDigits: 1 }),
      totalLabel: 'download',
    },
    {
      key: 'upload',
      icon: ArrowUpIcon,
      iconClass: 'sidebar-stat-icon-arrow',
      label: 'ulSpeed',
      value: upload.value,
      unit: `${upload.unit}/s`,
      total: prettyBytesHelper(uploadTotal.value, { maximumFractionDigits: 1 }),
      totalLabel: 'upload',
    },
    {
      key: 'memory',
      icon: CpuChipIcon,
      label: 'memoryUsage',
      value: mem.value,
      unit: mem.unit,
    },
  ]
})

export const sidebarStatGrid = computed<SidebarStatGridItem[]>(() => {
  const download = splitSpeed(downloadSpeed.value)
  const upload = splitSpeed(uploadSpeed.value)
  const mem = splitBytes(memory.value, { binary: true })
  const downloaded = splitBytes(downloadTotal.value)
  const uploaded = splitBytes(uploadTotal.value)

  return [
    {
      key: 'currentNode',
      label: 'currentNode',
      value: currentProxyNode.value || '-',
    },
    {
      key: 'connections',
      label: 'connections',
      value: activeConnections.value.length,
    },
    {
      key: 'memory',
      label: 'memoryUsage',
      value: mem.value,
      unit: mem.unit,
    },
    {
      key: 'download',
      label: 'download',
      value: downloaded.value,
      unit: downloaded.unit,
    },
    {
      key: 'upload',
      label: 'upload',
      value: uploaded.value,
      unit: uploaded.unit,
    },
    {
      key: 'dlSpeed',
      label: 'dlSpeed',
      value: download.value,
      unit: `${download.unit}/s`,
    },
    {
      key: 'ulSpeed',
      label: 'ulSpeed',
      value: upload.value,
      unit: `${upload.unit}/s`,
    },
  ]
})

export const statTipOf = (item: SidebarStatItem, t: (key: string) => string) => {
  if (item.tipLabel) {
    return item.tipValue ? `${t(item.tipLabel)} · ${item.tipValue}` : t(item.tipLabel)
  }

  return item.totalLabel ? `${t(item.label)} · ${t(item.totalLabel)} ${item.total}` : t(item.label)
}
