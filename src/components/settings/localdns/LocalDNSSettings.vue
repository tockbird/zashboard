<template>
  <div class="text-sm">
    <div class="settings-section-label">{{ $t('settingsSectionLocalDNS') }}</div>
    <div class="flex flex-col gap-3 p-1">
      <!-- 输入区 -->
      <div class="base-container flex flex-col gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <input
            v-model="host"
            class="input input-sm min-w-32 flex-1 font-mono"
            :placeholder="$t('localDNSHostPlaceholder')"
            @keyup.enter="save"
          />
          <span class="shrink-0 opacity-50">→</span>
          <input
            v-model="ip"
            class="input input-sm min-w-36 flex-1 font-mono"
            :placeholder="$t('localDNSIpPlaceholder')"
            @keyup.enter="save"
          />
          <button
            class="btn btn-primary btn-sm shrink-0"
            :disabled="saving"
            @click="save"
          >
            {{ editing ? $t('save') : $t('addDomain') }}
          </button>
          <button
            v-if="editing"
            class="btn btn-ghost btn-sm shrink-0"
            @click="reset"
          >
            {{ $t('cancel') }}
          </button>
        </div>
        <p class="text-xs leading-relaxed opacity-50">{{ $t('localDNSHint') }}</p>
        <div
          v-if="errorMessage"
          class="text-error text-xs break-all"
        >
          {{ errorMessage }}
        </div>
      </div>

      <!-- 列表 -->
      <div
        v-if="loading"
        class="loading loading-spinner loading-sm"
      />
      <div
        v-else-if="entries.length === 0"
        class="text-xs opacity-50"
      >
        {{ $t('localDNSEmpty') }}
      </div>
      <div
        v-for="item in entries"
        :key="item.host"
        class="base-container flex flex-wrap items-center gap-2"
      >
        <span class="font-mono">{{ item.host }}</span>
        <span class="opacity-50">→</span>
        <span class="text-base-content/70 font-mono">{{ item.ips.join(', ') }}</span>
        <span
          v-if="resolved[item.host]"
          class="badge badge-xs"
          :class="isResolvedOk(item) ? 'badge-success' : 'badge-error'"
          :title="$t('localDNSResolvedTip')"
        >
          {{ resolved[item.host]!.join(', ') }}
        </span>
        <span class="ms-auto flex shrink-0 gap-1">
          <button
            class="btn btn-ghost btn-xs"
            @click="startEdit(item)"
          >
            {{ $t('localDNSEdit') }}
          </button>
          <button
            class="btn btn-ghost btn-xs"
            :disabled="saving"
            @click="probe(item)"
          >
            {{ $t('localDNSVerify') }}
          </button>
          <button
            class="btn btn-ghost btn-xs text-error"
            :disabled="saving"
            @click="remove(item)"
          >
            {{ $t('delete') }}
          </button>
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  deleteHostAPI,
  listHostsAPI,
  resolveHostAPI,
  setHostAPI,
  type HostEntry,
} from '@/api/writer'
import { showNotification } from '@/helper/notification'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const entries = ref<HostEntry[]>([])
const resolved = ref<Record<string, string[]>>({})
const host = ref('')
const ip = ref('')
const editing = ref(false)
const saving = ref(false)
const loading = ref(true)
const errorMessage = ref('')

const reset = () => {
  host.value = ''
  ip.value = ''
  editing.value = false
  errorMessage.value = ''
}

const load = async () => {
  loading.value = true
  try {
    entries.value = await listHostsAPI()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    loading.value = false
  }
}

const normalizeHost = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')

const parseIps = (value: string) =>
  value
    .split(/[\s,]+/)
    .map((x) => x.trim())
    .filter(Boolean)

const save = async () => {
  const h = normalizeHost(host.value)
  const ips = parseIps(ip.value)
  errorMessage.value = ''
  if (!h) {
    errorMessage.value = t('localDNSHostRequired')
    return
  }
  if (ips.length === 0) {
    errorMessage.value = t('localDNSIpRequired')
    return
  }
  saving.value = true
  try {
    await setHostAPI(h, ips)
    showNotification({ content: t('localDNSSaved', { host: h }), type: 'alert-success' })
    reset()
    await load()
    // 保存后自动验证一次
    await probe({ host: h, ips })
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    saving.value = false
  }
}

const startEdit = (item: HostEntry) => {
  host.value = item.host
  ip.value = item.ips.join(', ')
  editing.value = true
  errorMessage.value = ''
}

const remove = async (item: HostEntry) => {
  saving.value = true
  try {
    await deleteHostAPI(item.host)
    showNotification({ content: t('localDNSDeleted', { host: item.host }), type: 'alert-success' })
    delete resolved.value[item.host]
    await load()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    saving.value = false
  }
}

const probe = async (item: HostEntry) => {
  try {
    const res = await resolveHostAPI(item.host)
    resolved.value = { ...resolved.value, [item.host]: res.ips }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  }
}

const isResolvedOk = (item: HostEntry) => {
  const got = resolved.value[item.host]
  if (!got || got.length === 0) return false
  return item.ips.some((wanted) => got.includes(wanted))
}

const hasEntries = computed(() => entries.value.length > 0)

onMounted(load)

defineExpose({ hasEntries })
</script>
