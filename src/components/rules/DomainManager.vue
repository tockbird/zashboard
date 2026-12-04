<template>
  <div class="flex flex-col gap-3 p-1">
    <div class="base-container flex flex-col gap-2">
      <div class="flex items-center gap-2">
        <input
          v-model="domain"
          class="input input-sm flex-1 font-mono"
          :placeholder="t('domainPlaceholder')"
        />
        <select
          v-model="group"
          class="select select-sm w-36"
        >
          <option
            v-for="name in groups"
            :key="name"
            :value="name"
          >
            {{ name }}
          </option>
        </select>
        <button
          class="btn btn-primary btn-sm"
          :disabled="saving"
          @click="add"
        >
          {{ t('addDomain') }}
        </button>
      </div>
      <p class="text-xs leading-relaxed opacity-50">{{ t('domainHint') }}</p>
      <div
        v-if="errorMessage"
        class="text-error text-xs break-all"
      >
        {{ errorMessage }}
      </div>
    </div>

    <div
      v-if="domains.length === 0"
      class="text-xs opacity-50"
    >
      {{ t('domainEmpty') }}
    </div>
    <div
      v-for="item in domains"
      :key="item.domain"
      class="base-container flex items-center gap-2 text-sm"
    >
      <span class="badge badge-ghost badge-xs">{{ item.type.replace('DOMAIN-', '') }}</span>
      <span class="font-mono">{{ item.domain }}</span>
      <span class="opacity-50">→</span>
      <span class="truncate opacity-80">{{ item.group }}</span>
      <button
        class="btn btn-ghost btn-xs text-error ms-auto"
        @click="remove(item)"
      >
        {{ t('delete') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { addDomainAPI, deleteDomainAPI, listDomainsAPI, type DomainRule } from '@/api/writer'
import { proxyGroupList } from '@/assembly/proxies'
import { showNotification } from '@/helper/notification'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const saving = ref(false)
const errorMessage = ref('')
const domain = ref('')
const group = ref('')
const domains = ref<DomainRule[]>([])

const groups = computed(() => proxyGroupList.value.filter((name) => name !== 'GLOBAL'))

const refresh = async () => {
  try {
    domains.value = await listDomainsAPI()
    if (!group.value) group.value = groups.value[0] ?? ''
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  }
}

const add = async () => {
  const value = domain.value.trim()
  if (!value) return
  saving.value = true
  errorMessage.value = ''
  try {
    await addDomainAPI(value, group.value)
    domain.value = ''
    await refresh()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    saving.value = false
  }
}

const remove = async (item: DomainRule) => {
  try {
    await deleteDomainAPI(item.domain)
    showNotification({ content: t('domainDeleted'), type: 'alert-success' })
    await refresh()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  }
}

onMounted(refresh)
</script>
