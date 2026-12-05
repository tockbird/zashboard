<template>
  <DialogWrapper
    v-model="open"
    :title="t('providerEdit')"
    box-class="w-full max-w-lg"
  >
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-1.5">
        <span class="text-xs opacity-60">{{ t('providerEditName') }}</span>
        <input
          v-model="displayName"
          class="input input-sm w-full"
          :placeholder="providerName"
        />
        <span class="text-xs opacity-50">{{ t('providerEditNameHint') }}</span>
      </div>

      <div class="flex flex-col gap-1.5">
        <span class="text-xs opacity-60">{{ t('providerEditUrl') }}</span>
        <input
          v-model="url"
          class="input input-sm w-full font-mono"
          placeholder="http://"
          :disabled="!urlEditable"
        />
        <span
          v-if="!urlEditable"
          class="text-xs opacity-50"
        >
          {{ t('providerEditUrlUnavailable') }}
        </span>
        <span
          v-else
          class="text-xs opacity-50"
        >
          {{ t('providerEditUrlHint') }}
        </span>
      </div>

      <div class="flex items-center justify-end gap-2">
        <button
          class="btn btn-ghost btn-sm"
          @click="open = false"
        >
          {{ t('cancel') }}
        </button>
        <button
          class="btn btn-primary btn-sm"
          :disabled="saving"
          @click="save"
        >
          <span
            v-if="saving"
            class="loading loading-spinner loading-xs"
          />
          {{ t('save') }}
        </button>
      </div>
    </div>
  </DialogWrapper>
</template>

<script setup lang="ts">
import { listProvidersAPI, updateProviderAPI } from '@/api/writer'
import { updateProxyProvider } from '@/assembly/proxies'
import { notifyRequestError } from '@/helper/request-error'
import { showNotification } from '@/helper/notification'
import { providerLabelList } from '@/store/settings'
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import DialogWrapper from '../common/DialogWrapper.vue'

const props = defineProps<{
  providerName: string
}>()

const emit = defineEmits<{
  (e: 'saved'): void
}>()

const { t } = useI18n()

const open = defineModel<boolean>({ default: false })

const displayName = ref('')
const url = ref('')
const originalUrl = ref('')
const urlEditable = ref(false)
const saving = ref(false)

watch(
  () => props.providerName,
  () => {
    displayName.value = providerLabelList.value[props.providerName] || ''
    url.value = ''
    originalUrl.value = ''
    urlEditable.value = false
  },
)

watch(open, async (visible) => {
  if (!visible) return

  displayName.value = providerLabelList.value[props.providerName] || ''

  try {
    const providers = await listProvidersAPI()
    const provider = providers.find((item) => item.name === props.providerName)

    if (provider?.url) {
      url.value = provider.url
      originalUrl.value = provider.url
      urlEditable.value = true
    }
  } catch (error) {
    notifyRequestError(error)
  }
})

const save = async () => {
  if (saving.value) return

  saving.value = true
  try {
    const name = displayName.value.trim()

    if (name) {
      providerLabelList.value = { ...providerLabelList.value, [props.providerName]: name }
    } else {
      const next = { ...providerLabelList.value }
      delete next[props.providerName]
      providerLabelList.value = next
    }

    const target = url.value.trim()
    if (urlEditable.value && target && target !== originalUrl.value) {
      await updateProviderAPI(props.providerName, target)
      // 地址变了就立刻重新拉一次节点
      await updateProxyProvider(props.providerName)
      showNotification({ content: t('providerEditSaved'), type: 'alert-success' })
    } else {
      showNotification({ content: t('providerEditSaved'), type: 'alert-success' })
    }

    emit('saved')
    open.value = false
  } catch (error) {
    notifyRequestError(error)
  } finally {
    saving.value = false
  }
}
</script>
