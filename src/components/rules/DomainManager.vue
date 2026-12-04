<template>
  <div class="flex flex-col gap-3 p-1">
    <div class="base-container flex flex-col gap-2">
      <div class="flex items-center gap-2">
        <input
          v-model="domain"
          class="input input-sm flex-1 font-mono"
          :placeholder="t('domainPlaceholder')"
        />
        <div class="join shrink-0">
          <button
            v-for="item in targets"
            :key="item"
            class="btn join-item btn-sm"
            :class="target === item ? 'btn-primary' : 'btn-ghost'"
            @click="target = item"
          >
            {{ t(item === 'direct' ? 'domainDirect' : 'domainProxy') }}
          </button>
        </div>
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
      <div class="join shrink-0">
        <button
          v-for="value in targets"
          :key="value"
          class="btn join-item btn-xs"
          :class="item.target === value ? 'btn-primary' : 'btn-ghost'"
          :disabled="savingDomain === item.domain"
          @click="update(item, value)"
        >
          {{ t(value === 'direct' ? 'domainDirect' : 'domainProxy') }}
        </button>
      </div>
      <button
        class="btn btn-ghost btn-xs text-error ms-auto"
        :disabled="savingDomain === item.domain"
        @click="remove(item)"
      >
        {{ t('delete') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  addDomainAPI,
  deleteDomainAPI,
  listDomainsAPI,
  type DomainRule,
  type DomainTarget,
} from '@/api/writer'
import { showNotification } from '@/helper/notification'
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const targets: DomainTarget[] = ['direct', 'proxy']
const saving = ref(false)
const savingDomain = ref('')
const errorMessage = ref('')
const domain = ref('')
const target = ref<DomainTarget>('proxy')
const domains = ref<DomainRule[]>([])

const refresh = async () => {
  try {
    domains.value = await listDomainsAPI()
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
    await addDomainAPI(value, target.value)
    domain.value = ''
    await refresh()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    saving.value = false
  }
}

const update = async (item: DomainRule, value: DomainTarget) => {
  if (item.target === value) return
  savingDomain.value = item.domain
  errorMessage.value = ''
  try {
    await addDomainAPI(item.domain, value)
    await refresh()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    savingDomain.value = ''
  }
}

const remove = async (item: DomainRule) => {
  savingDomain.value = item.domain
  errorMessage.value = ''
  try {
    await deleteDomainAPI(item.domain)
    showNotification({ content: t('domainDeleted'), type: 'alert-success' })
    await refresh()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    savingDomain.value = ''
  }
}

onMounted(refresh)
</script>
