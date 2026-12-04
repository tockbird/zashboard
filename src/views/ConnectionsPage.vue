<template>
  <div
    class="relative flex size-full flex-col overflow-hidden"
    :style="padding"
  >
    <ConnectionCtrl />
    <DevicePanel />
  </div>
</template>

<script setup lang="ts">
import DevicePanel from '@/components/connections/DevicePanel.vue'
import ConnectionCtrl from '@/components/controls/ConnectionCtrl.tsx'
import { usePaddingForViews } from '@/composables/use-padding-for-views'

const { padding } = usePaddingForViews({
  offsetTop: 0,
  offsetBottom: 0,
})
</script>
