<template>
  <DialogWrapper
    v-model="open"
    :title="t('subStoreAdd')"
    box-class="w-full max-w-xl"
  >
    <div class="flex flex-col gap-3">
      <!-- Sub-Store 地址 -->
      <div class="flex items-center gap-2">
        <button
          class="btn btn-ghost btn-xs btn-square"
          :title="t('subStoreBaseUrl')"
          @click="settingsOpen = !settingsOpen"
        >
          <Cog6ToothIcon class="h-3.5 w-3.5" />
        </button>
        <span class="text-xs break-all opacity-50">
          {{ configured ? substoreBaseUrl : t('subStoreNotConfigured') }}
        </span>
        <button
          class="btn btn-ghost btn-xs ms-auto"
          :disabled="loading"
          @click="refresh"
        >
          <ArrowPathIcon
            class="h-3.5 w-3.5"
            :class="{ 'animate-spin': loading }"
          />
        </button>
      </div>

      <div
        v-if="settingsOpen"
        class="flex flex-col gap-2"
      >
        <div class="flex flex-wrap items-center gap-2">
          <input
            v-model="baseUrlDraft"
            class="input input-xs min-w-40 flex-1 font-mono"
            :placeholder="t('subStoreBaseUrlHint')"
            @keydown.enter="saveSettings"
          />
          <button
            class="btn btn-primary btn-xs"
            @click="saveSettings"
          >
            {{ t('save') }}
          </button>
        </div>
        <p class="text-xs leading-relaxed opacity-50">{{ t('subStoreCorsHint') }}</p>
      </div>

      <!-- 新增/编辑表单 -->
      <div class="border-base-content/10 flex flex-col gap-2 rounded-lg border p-2">
        <div
          v-if="editingName"
          class="text-xs font-bold opacity-60"
        >
          {{ t('subStoreEdit') }}：{{ editingName }}
        </div>
        <input
          v-model="draft.name"
          class="input input-sm"
          :placeholder="t('subStoreName')"
        />
        <textarea
          v-model="draft.url"
          class="textarea textarea-sm min-h-16 font-mono text-xs"
          :placeholder="t('subStoreUrl')"
        />
        <div class="flex items-center gap-2">
          <input
            v-model="draft.ua"
            class="input input-sm flex-1"
            :placeholder="t('subStoreUserAgent')"
          />
          <button
            v-if="editingName"
            class="btn btn-ghost btn-sm"
            @click="cancelEdit"
          >
            {{ t('cancel') }}
          </button>
          <button
            class="btn btn-primary btn-sm"
            :disabled="saving"
            @click="submit"
          >
            {{ editingName ? t('save') : t('subStoreAdd') }}
          </button>
        </div>
      </div>

      <!-- 已有订阅 -->
      <div
        v-if="errorMessage"
        class="text-error text-xs"
      >
        {{ errorMessage }}
      </div>
      <div
        v-else-if="!loading && subscriptions.length === 0"
        class="text-xs opacity-50"
      >
        {{ t('subStoreNoSubs') }}
      </div>
      <div
        v-for="sub in subscriptions"
        :key="sub.name"
        class="border-base-content/10 flex items-center gap-2 rounded-lg border px-2 py-1.5"
      >
        <span class="truncate text-sm font-bold">{{ sub.name }}</span>
        <span class="badge badge-outline badge-xs">{{ sub.source }}</span>
        <span class="ms-auto flex shrink-0 items-center gap-1">
          <button
            class="btn btn-ghost btn-xs"
            @click="copyLink(sub.name)"
          >
            {{ t('subStoreCopyLink') }}
          </button>
          <button
            class="btn btn-ghost btn-xs"
            @click="startEdit(sub)"
          >
            {{ t('subStoreEdit') }}
          </button>
          <button
            class="btn btn-ghost btn-xs text-error"
            @click="remove(sub)"
          >
            {{ t('delete') }}
          </button>
        </span>
      </div>

      <p class="text-xs leading-relaxed opacity-50">{{ t('subStoreProviderHint') }}</p>
    </div>
  </DialogWrapper>
</template>

<script setup lang="ts">
import {
  createSubscriptionAPI,
  deleteSubscriptionAPI,
  listSubscriptionsAPI,
  normalizeBaseUrl,
  updateSubscriptionAPI,
  buildSubscriptionLink,
  type SubStoreSubscription,
} from '@/api/substore'
import DialogWrapper from '@/components/common/DialogWrapper.vue'
import { showConfirmDialog } from '@/helper/confirm-dialog'
import { showNotification } from '@/helper/notification'
import { substoreBaseUrl } from '@/store/substore'
import { ArrowPathIcon, Cog6ToothIcon } from '@heroicons/vue/24/outline'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const open = defineModel<boolean>({ default: false })

const { t } = useI18n()

const subscriptions = ref<SubStoreSubscription[]>([])
const loading = ref(false)
const saving = ref(false)
const errorMessage = ref('')
const settingsOpen = ref(false)
const baseUrlDraft = ref(substoreBaseUrl.value)
const draft = ref({ name: '', url: '', ua: 'clash.meta' })
const editingName = ref<string | null>(null)

const configured = computed(() => substoreBaseUrl.value.trim().length > 0)

const describeError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('SUBSTORE_NOT_CONFIGURED')) return t('subStoreNotConfigured')
  if (message.includes('Network Error') || message.includes('403')) return t('subStoreCorsFailed')
  return message
}

const refresh = async () => {
  if (!configured.value) {
    subscriptions.value = []
    settingsOpen.value = true
    return
  }
  loading.value = true
  errorMessage.value = ''
  try {
    subscriptions.value = await listSubscriptionsAPI()
  } catch (error) {
    errorMessage.value = describeError(error)
    subscriptions.value = []
  } finally {
    loading.value = false
  }
}

watch(open, (value) => {
  if (value) refresh()
})

const saveSettings = async () => {
  substoreBaseUrl.value = normalizeBaseUrl(baseUrlDraft.value)
  baseUrlDraft.value = substoreBaseUrl.value
  settingsOpen.value = false
  await refresh()
}

const resetDraft = () => {
  draft.value = { name: '', url: '', ua: 'clash.meta' }
  editingName.value = null
}

const startEdit = (sub: SubStoreSubscription) => {
  editingName.value = sub.name
  draft.value = { name: sub.name, url: sub.url, ua: sub.ua || 'clash.meta' }
}

const cancelEdit = () => resetDraft()

const submit = async () => {
  const name = draft.value.name.trim()
  const url = draft.value.url.trim()
  if (!name || !url) {
    showNotification({ content: t('subStoreRequired'), type: 'alert-warning' })
    return
  }
  saving.value = true
  try {
    const payload = {
      name,
      source: 'remote' as const,
      url,
      ua: draft.value.ua.trim() || 'clash.meta',
    }
    if (editingName.value) await updateSubscriptionAPI(editingName.value, payload)
    else await createSubscriptionAPI(payload)
    resetDraft()
    showNotification({ content: t('subStoreSaved'), type: 'alert-success' })
    await refresh()
  } catch (error) {
    showNotification({ content: describeError(error), type: 'alert-error', timeout: 6000 })
  } finally {
    saving.value = false
  }
}

const remove = async (sub: SubStoreSubscription) => {
  const { confirmed } = await showConfirmDialog({
    title: t('subStoreDeleteTitle'),
    message: t('subStoreDeleteMessage', { name: sub.name }),
    confirmButtonClass: 'btn-error',
  })
  if (!confirmed) return
  try {
    await deleteSubscriptionAPI(sub.name)
    if (editingName.value === sub.name) resetDraft()
    await refresh()
  } catch (error) {
    showNotification({ content: describeError(error), type: 'alert-error', timeout: 6000 })
  }
}

const copyLink = async (name: string) => {
  const link = buildSubscriptionLink(name)
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(link)
    } else {
      const textarea = document.createElement('textarea')
      textarea.value = link
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      document.body.removeChild(textarea)
    }
    showNotification({ content: t('subStoreCopied'), type: 'alert-success' })
  } catch {
    showNotification({ content: link, type: 'alert-info', timeout: 8000 })
  }
}
</script>
