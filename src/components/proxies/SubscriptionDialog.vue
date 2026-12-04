<template>
  <DialogWrapper
    v-model="open"
    :title="t('subStoreAdd')"
    box-class="w-full max-w-md"
  >
    <div class="flex flex-col gap-3">
      <input
        v-model="draft.name"
        class="input input-sm"
        :placeholder="t('subStoreName')"
      />
      <textarea
        v-model="draft.url"
        class="textarea textarea-sm min-h-20 font-mono text-xs"
        :placeholder="t('subStoreUrl')"
      />
      <div
        v-if="errorMessage"
        class="text-error text-xs break-all"
      >
        {{ errorMessage }}
      </div>
      <button
        class="btn btn-primary btn-sm"
        :disabled="saving"
        @click="submit"
      >
        {{ t('subStoreAdd') }}
      </button>
    </div>
  </DialogWrapper>
</template>

<script setup lang="ts">
import { createSubscriptionAPI } from '@/api/substore'
import DialogWrapper from '@/components/common/DialogWrapper.vue'
import { showNotification } from '@/helper/notification'
import { substoreBaseUrl } from '@/store/substore'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const open = defineModel<boolean>({ default: false })

const { t } = useI18n()

const draft = ref({ name: '', url: '' })
const saving = ref(false)
const errorMessage = ref('')

const configured = computed(() => substoreBaseUrl.value.trim().length > 0)

const describeError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  if (message.includes('SUBSTORE_NOT_CONFIGURED') || !configured.value) {
    return t('subStoreNotConfigured')
  }
  if (message.includes('Network Error') || message.includes('403')) return t('subStoreCorsFailed')
  return message
}

const resetDraft = () => {
  draft.value = { name: '', url: '' }
  errorMessage.value = ''
}

watch(open, (value) => {
  if (value) resetDraft()
})

const submit = async () => {
  const name = draft.value.name.trim()
  const url = draft.value.url.trim()
  if (!name || !url) {
    showNotification({ content: t('subStoreRequired'), type: 'alert-warning' })
    return
  }
  if (!configured.value) {
    errorMessage.value = t('subStoreNotConfigured')
    return
  }

  saving.value = true
  errorMessage.value = ''
  try {
    await createSubscriptionAPI({
      name,
      source: 'remote',
      url,
      ua: 'clash.meta',
    })
    resetDraft()
    showNotification({ content: t('subStoreSaved'), type: 'alert-success' })
    open.value = false
  } catch (error) {
    errorMessage.value = describeError(error)
  } finally {
    saving.value = false
  }
}
</script>
