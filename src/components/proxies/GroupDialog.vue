<template>
  <DialogWrapper
    v-model="open"
    :title="isEdit ? t('groupEdit') : t('groupCreate')"
    box-class="w-full max-w-md"
  >
    <div class="flex flex-col gap-3">
      <div class="join w-full">
        <button
          class="btn join-item btn-sm flex-1"
          :class="!isEdit && 'btn-active'"
          @click="switchMode(false)"
        >
          {{ t('groupModeCreate') }}
        </button>
        <button
          class="btn join-item btn-sm flex-1"
          :class="isEdit && 'btn-active'"
          :disabled="groupNames.length === 0"
          @click="switchMode(true)"
        >
          {{ t('groupModeEdit') }}
        </button>
      </div>

      <div
        v-if="isEdit"
        class="flex items-center gap-2"
      >
        <span class="w-16 shrink-0 text-xs opacity-60">{{ t('groupSelect') }}</span>
        <select
          v-model="selected"
          class="select select-sm flex-1"
          @change="loadGroup"
        >
          <option
            v-for="name in groupNames"
            :key="name"
            :value="name"
          >
            {{ name }}
          </option>
        </select>
      </div>

      <input
        v-model="draft.name"
        class="input input-sm"
        :placeholder="t('groupName')"
        :disabled="isEdit"
      />

      <div class="flex items-center gap-2">
        <span class="w-16 shrink-0 text-xs opacity-60">{{ t('groupType') }}</span>
        <select
          v-model="draft.type"
          class="select select-sm flex-1"
        >
          <option value="select">select</option>
          <option value="url-test">url-test</option>
          <option value="fallback">fallback</option>
          <option value="load-balance">load-balance</option>
        </select>
      </div>

      <div class="flex flex-col gap-1">
        <span class="text-xs opacity-60">{{ t('groupSource') }}</span>
        <label
          v-for="provider in providers"
          :key="provider"
          class="border-base-content/10 flex items-center gap-2 rounded-lg border px-2 py-1.5 text-sm"
        >
          <input
            v-model="draft.providers"
            class="checkbox checkbox-sm"
            type="checkbox"
            :value="provider"
          />
          <span>{{ provider }}</span>
        </label>
        <p class="text-xs opacity-50">{{ t('groupSourceHint') }}</p>
      </div>

      <div
        v-if="errorMessage"
        class="text-error text-xs break-all"
      >
        {{ errorMessage }}
      </div>

      <div class="flex justify-end gap-2">
        <button
          class="btn btn-ghost btn-sm"
          @click="open = false"
        >
          {{ t('cancel') }}
        </button>
        <button
          class="btn btn-primary btn-sm"
          :disabled="saving || (isEdit && !selected)"
          @click="submit"
        >
          {{ saving ? t('saving') : t('save') }}
        </button>
      </div>
    </div>
  </DialogWrapper>
</template>

<script setup lang="ts">
import { createGroupAPI, getGroupAPI, listGroupsAPI, updateGroupAPI } from '@/api/writer'
import { fetchProxies, proxyProviederList } from '@/assembly/proxies'
import DialogWrapper from '@/components/common/DialogWrapper.vue'
import { showNotification } from '@/helper/notification'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const open = defineModel<boolean>({ default: false })
const { t } = useI18n()

const saving = ref(false)
const errorMessage = ref('')
const isEdit = ref(false)
const selected = ref('')
const groupNames = ref<string[]>([])
const draft = ref({ name: '', type: 'select', providers: [] as string[] })

const providers = computed(() => proxyProviederList.value.map((item) => item.name))

const reset = () => {
  draft.value = { name: '', type: 'select', providers: providers.value.slice(0, 1) }
  errorMessage.value = ''
}

const refreshGroups = async () => {
  try {
    groupNames.value = await listGroupsAPI()
    selected.value = groupNames.value[0] ?? ''
    if (selected.value) await loadGroup()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  }
}

const switchMode = async (edit: boolean) => {
  isEdit.value = edit
  selected.value = ''
  reset()
  if (edit) await refreshGroups()
}

const loadGroup = async () => {
  if (!selected.value) return
  errorMessage.value = ''
  try {
    const spec = await getGroupAPI(selected.value)
    draft.value = {
      name: spec.name,
      type: spec.type,
      providers: spec.use?.length ? [...spec.use] : providers.value.slice(0, 1),
    }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  }
}

watch(open, (value) => {
  if (!value) return
  isEdit.value = false
  selected.value = ''
  reset()
  listGroupsAPI()
    .then((names) => (groupNames.value = names))
    .catch(() => (groupNames.value = []))
})

const submit = async () => {
  if (!draft.value.providers.length) {
    errorMessage.value = t('groupNoSource')
    return
  }

  saving.value = true
  errorMessage.value = ''
  try {
    if (isEdit.value && selected.value) {
      await updateGroupAPI(selected.value, {
        type: draft.value.type,
        providers: draft.value.providers,
      })
      showNotification({ content: t('groupUpdated'), type: 'alert-success' })
    } else {
      const name = draft.value.name.trim()
      if (!name) {
        errorMessage.value = t('groupNameRequired')
        return
      }
      await createGroupAPI({ name, type: draft.value.type, providers: draft.value.providers })
      showNotification({ content: t('groupCreated'), type: 'alert-success' })
    }
    await fetchProxies()
    open.value = false
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    errorMessage.value = message.includes('WRITER_UNREACHABLE')
      ? t('groupWriterUnreachable')
      : message
  } finally {
    saving.value = false
  }
}
</script>
