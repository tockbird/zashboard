<template>
  <div class="flex size-full flex-col gap-3 overflow-y-auto p-3">
    <div class="flex items-center justify-between gap-2">
      <span class="text-xs opacity-60">{{ t('devicePanelHint') }}</span>
      <button
        class="btn btn-ghost btn-xs"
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
      {{ t('deviceNoDevices') }}
    </div>

    <div class="border-base-content/10 divide-base-content/10 overflow-hidden rounded-lg border">
      <div
        class="bg-base-200/60 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-3 py-2 text-xs opacity-60 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_4rem_auto]"
      >
        <span>IP</span>
        <span class="hidden md:block">{{ t('deviceLastHost') }}</span>
        <span class="hidden text-right md:block">{{ t('deviceConnections') }}</span>
        <span class="text-right">{{ t('deviceMode') }}</span>
      </div>

      <div
        v-for="device in devices"
        :key="device.ip"
        class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-t px-3 py-2 text-sm md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_4rem_auto]"
      >
        <div class="min-w-0">
          <div class="truncate font-mono">{{ device.ip }}</div>
          <div class="truncate text-xs opacity-50 md:hidden">
            {{ device.hostname || '—' }} · {{ device.count }} {{ t('deviceConnections') }}
          </div>
        </div>

        <div
          class="hidden truncate text-xs opacity-60 md:block"
          :title="device.hostname"
        >
          {{ device.hostname || '—' }}
        </div>
        <div class="hidden text-right text-xs opacity-60 md:block">
          {{ device.count }}
        </div>

        <div class="flex items-center justify-end gap-2">
          <span
            v-if="device.saved"
            class="badge badge-success badge-xs hidden lg:inline-flex"
          >
            {{ t('deviceSaved') }}
          </span>
          <div class="join shrink-0">
            <button
              v-for="mode in modes"
              :key="mode"
              class="btn join-item btn-xs"
              :class="device.mode === mode ? 'btn-primary' : 'btn-ghost'"
              :disabled="savingIp === device.ip"
              @click="setMode(device, mode)"
            >
              {{ t(modeLabel[mode]) }}
            </button>
          </div>
          <button
            v-if="device.saved"
            class="btn btn-ghost btn-xs text-error shrink-0"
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
import type { Connection } from '@/types'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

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

const devices = computed<DeviceItem[]>(() => {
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
