<template>
  <div
    class="relative flex size-full flex-col overflow-hidden"
    :style="padding"
  >
    <DevicePanel />
  </div>
</template>

<script setup lang="ts">
import DevicePanel from '@/components/connections/DevicePanel.vue'
import { usePaddingForViews } from '@/composables/use-padding-for-views'

const { padding } = usePaddingForViews({
  offsetTop: 0,
  offsetBottom: 0,
})
</script>
