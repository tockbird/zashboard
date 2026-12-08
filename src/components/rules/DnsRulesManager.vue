<template>
  <div class="flex flex-col gap-3 p-1">
    <div class="base-container flex flex-col gap-2">
      <div class="flex items-center gap-2">
        <input
          v-model="match"
          class="input input-sm flex-1 font-mono"
          :placeholder="t('dnsRuleMatchPlaceholder')"
          @keyup.enter="add"
        />
        <button
          class="btn btn-primary btn-sm shrink-0"
          :disabled="saving || !match.trim()"
          @click="add"
        >
          {{ t('addDomain') }}
        </button>
      </div>
      <input
        v-model="servers"
        class="input input-sm w-full font-mono"
        :placeholder="t('dnsRuleServersPlaceholder')"
        @keyup.enter="add"
      />
      <div
        v-if="dnsNameservers.length"
        class="flex flex-wrap items-center gap-1"
      >
        <span class="text-xs opacity-40">{{ t('dnsRuleQuickPick') }}</span>
        <button
          v-for="item in dnsNameservers"
          :key="item"
          class="btn btn-ghost btn-xs font-mono opacity-70"
          @click="appendServer(item)"
        >
          {{ item }}
        </button>
      </div>
      <p class="text-xs leading-relaxed opacity-50">{{ t('dnsRuleHint') }}</p>
      <div
        v-if="errorMessage"
        class="text-error text-xs break-all"
      >
        {{ errorMessage }}
      </div>
    </div>

    <div
      v-if="dnsLoading && dnsRuleList.length === 0"
      class="text-xs opacity-50"
    >
      {{ t('dnsRuleLoading') }}
    </div>
    <div
      v-else-if="renderDnsRules.length === 0"
      class="text-xs opacity-50"
    >
      {{ t('dnsRuleEmpty') }}
    </div>

    <div
      v-for="item in renderDnsRules"
      :key="item.match"
      class="base-container flex flex-col gap-2 text-sm"
    >
      <div class="flex items-start gap-2">
        <span class="badge badge-ghost badge-xs mt-1 shrink-0">{{ badgeOf(item.match) }}</span>
        <span class="font-mono break-all">{{ item.match }}</span>
        <div
          v-if="editing !== item.match"
          class="ms-auto flex shrink-0 items-center gap-1"
        >
          <button
            class="btn btn-ghost btn-xs"
            :disabled="busy === item.match"
            @click="startEdit(item)"
          >
            {{ t('localDNSEdit') }}
          </button>
          <button
            class="btn btn-ghost btn-xs text-error"
            :disabled="busy === item.match"
            @click="remove(item)"
          >
            {{ t('delete') }}
          </button>
        </div>
      </div>

      <template v-if="editing === item.match">
        <input
          v-model="editMatch"
          class="input input-sm w-full font-mono"
          :placeholder="t('dnsRuleMatchPlaceholder')"
        />
        <input
          v-model="editServers"
          class="input input-sm w-full font-mono"
          :placeholder="t('dnsRuleServersPlaceholder')"
        />
        <div class="flex items-center gap-2">
          <button
            class="btn btn-primary btn-xs"
            :disabled="busy === item.match"
            @click="save(item)"
          >
            {{ t('save') }}
          </button>
          <button
            class="btn btn-ghost btn-xs"
            @click="cancelEdit"
          >
            {{ t('cancel') }}
          </button>
        </div>
      </template>
      <div
        v-else
        class="flex flex-wrap items-center gap-1"
      >
        <span class="opacity-40">→</span>
        <span
          v-for="server in item.servers"
          :key="server"
          class="badge badge-outline badge-sm font-mono"
        >
          {{ server }}
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { deleteDnsRuleAPI, setDnsRuleAPI, type DnsRule } from '@/api/writer'
import { showNotification } from '@/helper/notification'
import {
  dnsLoading,
  dnsNameservers,
  dnsRuleList,
  fetchDnsRules,
  renderDnsRules,
} from '@/store/dns-rules'
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const match = ref('')
const servers = ref('')
const editing = ref('')
const editMatch = ref('')
const editServers = ref('')
const saving = ref(false)
const busy = ref('')
const errorMessage = ref('')

const splitServers = (value: string) =>
  value
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean)

const badgeOf = (value: string) => {
  if (value.startsWith('geosite:')) return 'geosite'
  if (value.startsWith('rule-set:') || value.startsWith('ruleset:')) return 'rule-set'
  if (value.startsWith('+.')) return 'suffix'
  if (/^\d/.test(value) || value.includes(':')) return 'ip'
  return 'domain'
}

const appendServer = (value: string) => {
  const list = splitServers(servers.value)
  if (list.includes(value)) return
  servers.value = [...list, value].join(', ')
}

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error))

const add = async () => {
  const key = match.value.trim()
  const list = splitServers(servers.value)
  if (!key) return
  if (list.length === 0) {
    errorMessage.value = t('dnsRuleNeedServer')
    return
  }
  saving.value = true
  errorMessage.value = ''
  try {
    await setDnsRuleAPI(key, list)
    match.value = ''
    servers.value = ''
    await fetchDnsRules()
    showNotification({ content: t('dnsRuleSaved'), type: 'alert-success' })
  } catch (error) {
    errorMessage.value = describe(error)
  } finally {
    saving.value = false
  }
}

const startEdit = (item: DnsRule) => {
  editing.value = item.match
  editMatch.value = item.match
  editServers.value = item.servers.join(', ')
  errorMessage.value = ''
}

const cancelEdit = () => {
  editing.value = ''
  editMatch.value = ''
  editServers.value = ''
}

const save = async (item: DnsRule) => {
  const key = editMatch.value.trim()
  const list = splitServers(editServers.value)
  if (!key) return
  if (list.length === 0) {
    errorMessage.value = t('dnsRuleNeedServer')
    return
  }
  busy.value = item.match
  errorMessage.value = ''
  try {
    await setDnsRuleAPI(key, list, item.match)
    cancelEdit()
    await fetchDnsRules()
    showNotification({ content: t('dnsRuleSaved'), type: 'alert-success' })
  } catch (error) {
    errorMessage.value = describe(error)
  } finally {
    busy.value = ''
  }
}

const remove = async (item: DnsRule) => {
  busy.value = item.match
  errorMessage.value = ''
  try {
    await deleteDnsRuleAPI(item.match)
    if (editing.value === item.match) cancelEdit()
    await fetchDnsRules()
    showNotification({ content: t('dnsRuleDeleted'), type: 'alert-success' })
  } catch (error) {
    errorMessage.value = describe(error)
  } finally {
    busy.value = ''
  }
}

onMounted(() => {
  if (dnsRuleList.value.length === 0) fetchDnsRules()
})
</script>
