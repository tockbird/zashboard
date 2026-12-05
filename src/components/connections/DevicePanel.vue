<template>
  <div class="flex size-full flex-col gap-3 overflow-y-auto p-3">
    <div class="flex items-center gap-2">
      <input
        v-model="query"
        class="input input-sm flex-1"
        :placeholder="t('deviceSearch')"
      />
      <button
        class="btn btn-ghost btn-sm"
        :disabled="loading"
        @click="refresh"
      >
        {{ t('deviceRefresh') }}
      </button>
    </div>

    <div
      v-if="errorMessage"
      class="text-error text-xs break-all"
    >
      {{ errorMessage }}
    </div>

    <div
      v-if="devices.length === 0"
      class="text-sm opacity-50"
    >
      {{ query.trim() ? t('deviceNoMatch') : t('deviceNoDevices') }}
    </div>

    <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      <div
        v-for="device in devices"
        :key="device.ip"
        class="border-base-content/10 bg-base-200/40 flex flex-col gap-2 rounded-lg border p-3"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1">
              <input
                v-if="editingIp === device.ip"
                v-model="draftName"
                class="input input-xs min-w-0 flex-1"
                :placeholder="device.ip"
                @keydown.enter="saveRename(device)"
                @keydown.esc="cancelRename"
                @blur="saveRename(device)"
                autofocus
              />
              <template v-else>
                <span
                  class="min-w-0 truncate text-sm font-semibold"
                  :class="labelOf(device.ip) ? '' : 'font-mono'"
                >
                  {{ labelOf(device.ip) || device.ip }}
                </span>
                <button
                  class="btn btn-circle btn-ghost btn-xs shrink-0 opacity-60"
                  :title="t('deviceRename')"
                  @click="startRename(device)"
                >
                  <PencilSquareIcon class="h-3 w-3" />
                </button>
                <button
                  v-if="labelOf(device.ip)"
                  class="btn btn-circle btn-ghost btn-xs shrink-0 opacity-60"
                  :title="t('deviceRenameClear')"
                  @click="clearRename(device)"
                >
                  <XMarkIcon class="h-3 w-3" />
                </button>
              </template>
            </div>
            <div class="truncate text-xs opacity-50">
              <template v-if="labelOf(device.ip)">
                <span class="font-mono">{{ device.ip }}</span> ·
              </template>
              {{ device.hostname || '—' }} · {{ device.count }} {{ t('deviceConnections') }}
            </div>
          </div>
        </div>

        <div class="join w-full">
          <button
            v-for="mode in modes"
            :key="mode"
            class="btn join-item btn-xs flex-1"
            :class="device.mode === mode ? 'btn-primary' : 'btn-ghost'"
            :disabled="savingIp === device.ip"
            @click="setMode(device, mode)"
          >
            {{ t(modeLabel[mode]) }}
          </button>
        </div>

        <DropdownSelect
          :options="nodeDropdownOptions"
          :model-value="fixedNodeOf(device)"
          :disabled="savingIp === device.ip || nodeOptions.length === 0 || device.mode === 'direct'"
          :title="device.mode === 'direct' ? t('deviceFixedNodeDirect') : t('deviceFixedNodeHint')"
          @update:model-value="onFixedNodeChange(device, $event)"
          @open="ensureLatency"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  createGroupAPI,
  deleteDeviceModeAPI,
  deleteGroupAPI,
  listDeviceModesAPI,
  setDeviceModeAPI,
  type DeviceMode,
  type DeviceRoute,
} from '@/api/writer'
import { activeConnections, closedConnections, disconnectById } from '@/assembly/connections'
import { driver } from '@/assembly/driver'
import {
  fetchProxies,
  handlerProxySelect,
  latencyMapOf,
  proxyMap,
  proxyProviederList,
} from '@/assembly/proxies'
import { TEST_URL } from '@/constant'
import { getConnectionHostname, getConnectionSourceIP } from '@/helper'
import { sourceIPLabelList, speedtestTimeout, speedtestUrl } from '@/store/settings'
import { activeBackend } from '@/store/setup'
import type { Connection } from '@/types'
import { PencilSquareIcon, XMarkIcon } from '@heroicons/vue/24/outline'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { v4 as uuid } from 'uuid'
import DropdownSelect from '../common/DropdownSelect.vue'

const { t } = useI18n()

const modes: ('direct' | 'rules' | 'global')[] = ['direct', 'rules', 'global']
const modeLabel: Record<'direct' | 'rules' | 'global', string> = {
  direct: 'deviceDirect',
  rules: 'deviceRules',
  global: 'deviceGlobal',
}

const saved = ref<DeviceRoute[]>([])
const loading = ref(false)
const savingIp = ref('')
const errorMessage = ref('')
const query = ref('')
const editingIp = ref('')
const draftName = ref('')

type DeviceItem = {
  ip: string
  hostname: string
  count: number
  mode: DeviceMode
  saved: boolean
  /** 固定节点模式下指向的专属策略组 */
  group?: string
}

const refresh = async () => {
  loading.value = true
  errorMessage.value = ''
  try {
    saved.value = await listDeviceModesAPI()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    loading.value = false
  }
}

const allDevices = computed<DeviceItem[]>(() => {
  const map = new Map<string, DeviceItem>()

  const upsert = (ip: string, connection: Connection) => {
    if (!ip) return
    const key = ip.includes('/') ? ip.split('/')[0] : ip
    const existing = map.get(key)
    if (existing) {
      existing.count += 1
      return
    }
    map.set(key, {
      ip: key,
      hostname: getConnectionHostname(connection) || '',
      count: 1,
      mode: 'rules',
      saved: false,
    })
  }

  for (const connection of activeConnections.value) {
    upsert(getConnectionSourceIP(connection), connection)
  }
  for (const connection of closedConnections.value) {
    upsert(getConnectionSourceIP(connection), connection)
  }

  for (const route of saved.value) {
    const ip = route.ip.includes('/') ? route.ip.split('/')[0] : route.ip
    const existing = map.get(ip)
    if (existing) {
      existing.mode = route.mode
      existing.saved = true
      existing.group = route.group
    } else {
      map.set(ip, {
        ip,
        hostname: '',
        count: 0,
        mode: route.mode,
        saved: true,
        group: route.group,
      })
    }
  }

  // 排序只看 IP，设备状态变化不会让卡片换位置
  return [...map.values()].sort((a, b) => a.ip.localeCompare(b.ip, undefined, { numeric: true }))
})

/** 读取设备自定义名称（沿用面板的「设备标签」机制，日志里也会同步显示） */
const labelOf = (ip: string) => {
  const backendUuid = activeBackend.value?.uuid as string
  const item = sourceIPLabelList.value.find(
    (entry) => entry.key === ip && (!entry.scope || entry.scope.includes(backendUuid)),
  )

  return item?.label ?? ''
}

const devices = computed<DeviceItem[]>(() => {
  const keyword = query.value.trim().toLowerCase()
  if (!keyword) return allDevices.value
  return allDevices.value.filter(
    (device) =>
      device.ip.toLowerCase().includes(keyword) ||
      device.hostname.toLowerCase().includes(keyword) ||
      labelOf(device.ip).toLowerCase().includes(keyword),
  )
})

const startRename = (device: DeviceItem) => {
  editingIp.value = device.ip
  draftName.value = labelOf(device.ip)
}

const cancelRename = () => {
  editingIp.value = ''
  draftName.value = ''
}

const saveRename = (device: DeviceItem) => {
  if (editingIp.value !== device.ip) return

  const name = draftName.value.trim()
  const index = sourceIPLabelList.value.findIndex((entry) => entry.key === device.ip)

  if (!name) {
    if (index !== -1) sourceIPLabelList.value.splice(index, 1)
  } else if (index !== -1) {
    sourceIPLabelList.value[index] = { ...sourceIPLabelList.value[index], label: name }
  } else {
    sourceIPLabelList.value.push({ key: device.ip, label: name, id: uuid() })
  }

  cancelRename()
}

const clearRename = (device: DeviceItem) => {
  const index = sourceIPLabelList.value.findIndex((entry) => entry.key === device.ip)
  if (index !== -1) sourceIPLabelList.value.splice(index, 1)
}

const setMode = async (device: DeviceItem, mode: DeviceMode) => {
  // 「按规则代理」就是默认状态，对已保存的设备点它等于恢复默认
  if (mode === 'rules' && device.saved) {
    await reset(device)
    return
  }

  if (device.mode === mode && device.saved) return
  savingIp.value = device.ip
  errorMessage.value = ''
  try {
    // 固定节点是模式之上的附加层：切模式时保留，直连用不到代理才清掉
    const group = mode === 'direct' ? undefined : device.group
    await setDeviceModeAPI(device.ip, mode, group)
    if (mode === 'direct') await cleanupFixedGroup(device)
    await closeDeviceConnections(device.ip)
    await refresh()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    savingIp.value = ''
  }
}

const reset = async (device: DeviceItem) => {
  savingIp.value = device.ip
  errorMessage.value = ''
  try {
    await deleteDeviceModeAPI(device.ip)
    await cleanupFixedGroup(device)
    await refresh()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    savingIp.value = ''
  }
}

/** 全局代理组（名字里带「固定」的那个），节点列表从它取 */
const fixedGroupName = computed(() => {
  const name = Object.keys(proxyMap.value).find(
    (item) => item.includes('固定') && Array.isArray(proxyMap.value[item]?.all),
  )

  return name ?? '🔒 固定'
})

const nodeOptions = computed(() => {
  const all = proxyMap.value[fixedGroupName.value]?.all
  if (!Array.isArray(all)) return []

  return all.map((item) => String(item).trim()).filter(Boolean)
})

const latencyMap = latencyMapOf(() => fixedGroupName.value)

const nodeDropdownOptions = computed(() => [
  { value: '', text: t('deviceNodeAuto') },
  ...nodeOptions.value.map((node) => ({
    value: node,
    text: node,
    delay: latencyMap.value.get(node),
  })),
])

/**
 * 展开下拉时如果还没有可用的延迟数据，测一次（静默，不弹提示）。
 * 注意：改配置会让内核热重载，延迟历史会被清空（记录还在但值都是 0），
 * 所以不能只看有没有记录，得看有没有测得通的。
 */
const hasLiveLatency = computed(() => {
  for (const delay of latencyMap.value.values()) {
    if (delay > 0) return true
  }
  return false
})

const ensureLatency = async () => {
  if (hasLiveLatency.value) return
  if (!nodeOptions.value.length) return

  try {
    await driver().proxies.testGroup(
      fixedGroupName.value,
      speedtestUrl.value || TEST_URL,
      Math.min(5000, Math.max(1000, speedtestTimeout.value || 5000)),
    )
    await fetchProxies()
  } catch {
    // 测不出来就算了，下拉里不显示延迟
  }
}

/**
 * 切换模式后把该设备已建立的连接断掉。
 * 内核改规则不会掐断存量连接，浏览器的 keep-alive 会一直复用旧连接，
 * 结果就是「模式改了但看起来没生效」。
 */
const closeDeviceConnections = async (ip: string) => {
  const targets = activeConnections.value.filter(
    (connection) => getConnectionSourceIP(connection) === ip,
  )

  await Promise.all(targets.map((connection) => disconnectById(connection.id).catch(() => {})))
}

/** 设备专属策略组名，一台设备一个 */
const fixedGroupOf = (device: DeviceItem) => `📌 ${device.ip}`

/** 专属组没人用了就删掉，避免配置里堆一堆空组 */
const cleanupFixedGroup = async (device: DeviceItem) => {
  if (!device.group) return
  try {
    await deleteGroupAPI(device.group)
  } catch {
    // 组不存在或删除失败都不影响主流程
  }
}

/** 当前选中的固定节点；没设置固定节点时返回空（跟随全局） */
const fixedNodeOf = (device: DeviceItem) => {
  if (!device.group) return ''
  return String(proxyMap.value[device.group]?.now ?? '').trim()
}

const onFixedNodeChange = async (device: DeviceItem, node: string) => {
  if (savingIp.value) return

  savingIp.value = device.ip
  errorMessage.value = ''
  try {
    if (!node) {
      // 清掉固定节点，模式保持不变
      await setDeviceModeAPI(device.ip, device.mode)

      // 专属组没用了就清掉，免得配置里堆一堆空组
      await cleanupFixedGroup(device)
    } else {
      const group = fixedGroupOf(device)

      // 专属组不存在就先建一个（已存在时忽略）
      const provider = proxyProviederList.value[0]?.name
      try {
        await createGroupAPI({
          name: group,
          type: 'select',
          providers: provider ? [provider] : [],
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (!message.includes('group exists')) throw error
      }

      // 新组要等内核热重载完才会出现在代理列表里，先刷新再选节点
      await fetchProxies()

      await setDeviceModeAPI(device.ip, device.mode === 'direct' ? 'global' : device.mode, group)
      await handlerProxySelect(group, node)
    }

    await refresh()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    savingIp.value = ''
  }
}

onMounted(refresh)
</script>
