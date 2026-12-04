<template>
  <DialogWrapper
    v-model="open"
    :title="t('bindDevice')"
    box-class="w-full max-w-md"
  >
    <div class="flex flex-col gap-3">
      <div class="flex flex-col gap-1">
        <span class="text-xs opacity-60">{{ t('bindExisting') }}</span>
        <div
          v-if="bindings.length === 0"
          class="text-xs opacity-50"
        >
          {{ t('bindEmpty') }}
        </div>
        <div
          v-for="item in bindings"
          :key="item.ip"
          class="border-base-content/10 flex items-center gap-2 rounded-lg border px-2 py-1.5 text-sm"
        >
          <span class="font-mono">{{ item.ip }}</span>
          <span class="opacity-60">→</span>
          <span class="truncate">{{ item.group }}</span>
          <button
            class="btn btn-ghost btn-xs text-error ms-auto"
            @click="unbind(item)"
          >
            {{ t('unbind') }}
          </button>
        </div>
      </div>

      <div class="divider my-1" />

      <div class="flex items-center gap-2">
        <input
          v-model="ip"
          class="input input-sm flex-1 font-mono"
          :placeholder="t('bindIpPlaceholder')"
          list="bind-ip-candidates"
        />
        <datalist id="bind-ip-candidates">
          <option
            v-for="candidate in candidates"
            :key="candidate"
            :value="candidate"
          />
        </datalist>
      </div>

      <div class="flex items-center gap-2">
        <select
          v-model="group"
          class="select select-sm flex-1"
          @change="syncNode"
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
          @click="bind"
        >
          {{ t('bindAction') }}
        </button>
      </div>

      <div
        v-if="isSelectGroup"
        class="flex items-center gap-2"
      >
        <span class="w-10 shrink-0 text-xs opacity-60">{{ t('bindNode') }}</span>
        <select
          v-model="node"
          class="select select-sm flex-1"
        >
          <option
            v-for="item in groupNodes"
            :key="item"
            :value="item"
          >
            {{ item }}
          </option>
        </select>
      </div>

      <p class="text-xs leading-relaxed opacity-50">{{ t('bindHint') }}</p>

      <div
        v-if="errorMessage"
        class="text-error text-xs break-all"
      >
        {{ errorMessage }}
      </div>
    </div>
  </DialogWrapper>
</template>

<script setup lang="ts">
import { bindDeviceAPI, listBindingsAPI, unbindDeviceAPI, type Binding } from '@/api/writer'
import { activeConnections } from '@/assembly/connections'
import { proxyGroupList, proxyMap } from '@/assembly/proxies'
import DialogWrapper from '@/components/common/DialogWrapper.vue'
import { showNotification } from '@/helper/notification'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const open = defineModel<boolean>({ default: false })
const { t } = useI18n()

const saving = ref(false)
const errorMessage = ref('')
const ip = ref('')
const node = ref('')
const group = ref('')
const bindings = ref<Binding[]>([])

const groups = computed(() => proxyGroupList.value.filter((name) => name !== 'GLOBAL'))

const isSelectGroup = computed(() => proxyMap.value[group.value]?.type === 'Selector')
const groupNodes = computed(() => proxyMap.value[group.value]?.all ?? [])

const syncNode = () => {
  node.value = proxyMap.value[group.value]?.now ?? groupNodes.value[0] ?? ''
}

const candidates = computed(() => {
  const set = new Set<string>()
  for (const connection of activeConnections.value) {
    const source = (connection as unknown as { metadata?: { sourceIP?: string } }).metadata
      ?.sourceIP
    if (source) set.add(source)
  }
  return [...set]
})

const refresh = async () => {
  try {
    bindings.value = await listBindingsAPI()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  }
}

watch(open, async (value) => {
  if (!value) return
  errorMessage.value = ''
  ip.value = ''
  group.value = groups.value.find((name) => name.includes('固定')) ?? groups.value[0] ?? ''
  syncNode()
  await refresh()
})

const bind = async () => {
  const address = ip.value.trim()
  if (!address || !group.value) return
  saving.value = true
  errorMessage.value = ''
  try {
    await bindDeviceAPI(address, group.value, isSelectGroup.value ? node.value : undefined)
    showNotification({ content: t('bindDone'), type: 'alert-success' })
    ip.value = ''
    await refresh()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  } finally {
    saving.value = false
  }
}

const unbind = async (item: Binding) => {
  try {
    await unbindDeviceAPI(item.ip)
    showNotification({ content: t('unbindDone'), type: 'alert-success' })
    await refresh()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error)
  }
}
</script>
