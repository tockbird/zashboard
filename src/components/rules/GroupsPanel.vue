<template>
  <div class="flex flex-col gap-3 p-1">
    <div class="flex items-center justify-between gap-2">
      <span class="text-xs opacity-50">{{ t('groupPanelHint') }}</span>
      <button
        class="btn btn-primary btn-sm shrink-0"
        @click="dialogOpen = true"
      >
        {{ t('groupCreate') }}
      </button>
    </div>

    <div class="grid gap-2 sm:grid-cols-2">
      <ProxyGroup
        v-for="name in groups"
        :key="name"
        :name="name"
        compact
      />
    </div>

    <GroupDialog v-model="dialogOpen" />
  </div>
</template>

<script setup lang="ts">
import { proxyGroupList } from '@/assembly/proxies'
import GroupDialog from '@/components/proxies/GroupDialog.vue'
import ProxyGroup from '@/components/proxies/ProxyGroup.vue'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
const dialogOpen = ref(false)
const groups = computed(() => proxyGroupList.value)
</script>
