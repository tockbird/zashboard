<template>
  <div
    ref="rootRef"
    class="relative"
  >
    <button
      ref="buttonRef"
      type="button"
      class="select select-xs w-full gap-1"
      :disabled="disabled"
      :title="title"
      @click="toggle"
      @keydown.escape="close"
    >
      <span class="truncate">{{ displayText }}</span>
      <ChevronDownIcon class="h-3 w-3 shrink-0 opacity-60" />
    </button>

    <Teleport to="body">
      <div
        v-if="open"
        ref="panelRef"
        class="border-base-content/10 bg-base-100 fixed z-[60] overflow-y-auto rounded-lg border shadow-lg"
        :style="panelStyle"
        @scroll.stop
        @click.stop
      >
        <button
          v-for="option in options"
          :key="option.value"
          type="button"
          class="hover:bg-base-content/10 flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs"
          :class="option.value === modelValue ? 'bg-base-content/10 font-medium' : ''"
          @click="select(option.value)"
        >
          <span class="truncate">{{ option.text }}</span>
          <span
            v-if="option.delay !== undefined"
            class="ms-auto shrink-0 tabular-nums"
            :class="delayClass(option.delay)"
          >
            {{ option.delay }}ms
          </span>
          <CheckIcon
            v-if="option.value === modelValue"
            class="h-3 w-3 shrink-0 opacity-70"
            :class="option.delay !== undefined ? '' : 'ms-auto'"
          />
        </button>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { NOT_CONNECTED } from '@/constant'
import { getColorForLatency } from '@/helper'
import { CheckIcon, ChevronDownIcon } from '@heroicons/vue/24/outline'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

export type DropdownOption = {
  value: string
  text: string
  /** 延迟毫秒数，缺省不显示 */
  delay?: number
}

const props = withDefaults(
  defineProps<{
    options: DropdownOption[]
    modelValue: string
    disabled?: boolean
    placeholder?: string
    title?: string
  }>(),
  {
    disabled: false,
    placeholder: '',
    title: undefined,
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
  (e: 'open'): void
}>()

const open = ref(false)
const dropUp = ref(false)
const rootRef = ref<HTMLElement | null>(null)
const buttonRef = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const rect = ref({ top: 0, left: 0, width: 0, maxHeight: 300 })

const delayClass = (delay: number) =>
  delay === NOT_CONNECTED ? 'opacity-50' : getColorForLatency(delay)

const displayText = computed(
  () =>
    props.options.find((option) => option.value === props.modelValue)?.text ?? props.placeholder,
)

/**
 * 弹层用 fixed 定位并自己算坐标：原生 select 的弹层是系统控件，
 * 靠近视口底部时浏览器会自动滚页面，看起来整个框往上飘。
 * 这里自己画，位置固定，内部出滚动条。
 */
const updatePosition = () => {
  const element = buttonRef.value
  if (!element) return

  const box = element.getBoundingClientRect()
  const spaceBelow = window.innerHeight - box.bottom - 16
  const spaceAbove = box.top - 16
  const up = spaceBelow < 200 && spaceAbove > spaceBelow
  const maxHeight = Math.max(140, Math.min(300, up ? spaceAbove : spaceBelow))

  dropUp.value = up
  rect.value = {
    top: up ? box.top - 6 : box.bottom + 6,
    left: box.left,
    width: box.width,
    maxHeight,
  }
}

const panelStyle = computed(() => ({
  top: `${rect.value.top}px`,
  left: `${rect.value.left}px`,
  width: `${rect.value.width}px`,
  maxHeight: `${rect.value.maxHeight}px`,
  transform: dropUp.value ? 'translateY(-100%)' : '',
}))

const close = () => {
  open.value = false
}

const toggle = async () => {
  if (props.disabled) return

  if (open.value) {
    close()
    return
  }

  updatePosition()
  open.value = true
  emit('open')

  await nextTick()
  // 把当前选中项滚到可见位置
  const panel = panelRef.value
  if (!panel) return
  const index = props.options.findIndex((option) => option.value === props.modelValue)
  if (index < 0) return
  const item = panel.children[index] as HTMLElement | undefined
  item?.scrollIntoView({ block: 'nearest' })
}

const select = (value: string) => {
  emit('update:modelValue', value)
  close()
}

const onPointerDown = (event: MouseEvent) => {
  const target = event.target as Node
  if (rootRef.value?.contains(target)) return
  if (panelRef.value?.contains(target)) return
  close()
}

const onKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') close()
}

watch(open, (visible) => {
  if (visible) {
    document.addEventListener('mousedown', onPointerDown, true)
    document.addEventListener('keydown', onKeydown, true)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', updatePosition, true)
  } else {
    document.removeEventListener('mousedown', onPointerDown, true)
    document.removeEventListener('keydown', onKeydown, true)
    window.removeEventListener('resize', close)
    window.removeEventListener('scroll', updatePosition, true)
  }
})

onMounted(() => {
  document.addEventListener('mousedown', onPointerDown, true)
  document.addEventListener('keydown', onKeydown, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onPointerDown, true)
  document.removeEventListener('keydown', onKeydown, true)
  window.removeEventListener('resize', close)
  window.removeEventListener('scroll', updatePosition, true)
})
</script>
