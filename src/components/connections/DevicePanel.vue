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
          <span
            v-if="device.saved"
            class="badge badge-success badge-xs shrink-0"
          >
            {{ t('deviceSaved') }}
          </span>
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

        <div class="flex items-center justify-between text-xs opacity-50">
          <span>{{ t('deviceCurrent') }}: {{ t(modeLabel[device.mode]) }}</span>
          <button
            v-if="device.saved"
            class="link link-hover text-error"
            :disabled="savingIp === device.ip"
            @click="reset(device)"
          >
            {{ t('deviceReset') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  deleteDeviceModeAPI,
  listDeviceModesAPI,
  setDeviceModeAPI,
  type DeviceMode,
  type DeviceRoute,
} from '@/api/writer'
import { activeConnections, closedConnections } from '@/assembly/connections'
import { getConnectionHostname, getConnectionSourceIP } from '@/helper'
import { showNotification } from '@/helper/notification'
import { sourceIPLabelList } from '@/store/settings'
import { activeBackend } from '@/store/setup'
import type { Connection } from '@/types'
import { PencilSquareIcon, XMarkIcon } from '@heroicons/vue/24/outline'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { v4 as uuid } from 'uuid'

const { t } = useI18n()

const modes: DeviceMode[] = ['direct', 'rules', 'global']
const modeLabel: Record<DeviceMode, string> = {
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
    } else {
      map.set(ip, { ip, hostname: '', count: 0, mode: route.mode, saved: true })
    }
  }

  return [...map.values()].sort((a, b) => {
    if (a.saved !== b.saved) return a.saved ? -1 : 1
    return a.ip.localeCompare(b.ip, undefined, { numeric: true })
  })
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
  if (device.mode === mode && device.saved) return
  savingIp.value = device.ip
  errorMessage.value = ''
  try {
    await setDeviceModeAPI(device.ip, mode)
    showNotification({ content: t('deviceModeSaved'), type: 'alert-success' })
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
    showNotification({ content: t('deviceModeReset'), type: 'alert-success' })
    await refresh()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    savingIp.value = ''
  }
}

onMounted(refresh)
</script>
