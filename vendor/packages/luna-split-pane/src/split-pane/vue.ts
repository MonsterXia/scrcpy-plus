// SPDX-License-Identifier: MIT
import { defineComponent, h, inject, onBeforeUnmount, onMounted, provide, ref, shallowRef, watchEffect, type PropType, type ShallowRef } from 'vue'
import SplitPane from './index.js'

const parentKey = Symbol('split-pane')
export default defineComponent({
  name: 'LunaSplitPane',
  props: {
    direction: { type: String as PropType<'horizontal' | 'vertical'>, default: 'horizontal' },
    theme: { type: String, default: 'light' },
    separatorLabel: String,
  },
  emits: ['resize'],
  setup(props, { emit, slots }) {
    const host = ref<HTMLElement>()
    const pane = shallowRef<SplitPane>()
    provide(parentKey, pane)
    onMounted(() => {
      pane.value = new SplitPane(host.value!, { theme: props.theme, direction: props.direction, separatorLabel: props.separatorLabel })
      pane.value.on('resize', weights => emit('resize', weights))
    })
    watchEffect(() => pane.value?.setOption({ theme: props.theme, direction: props.direction, separatorLabel: props.separatorLabel }))
    onBeforeUnmount(() => pane.value?.destroy(true))
    return () => h('div', { ref: host }, slots.default?.())
  },
})

export const LunaSplitPaneItem = defineComponent({
  name: 'LunaSplitPaneItem',
  props: { weight: Number, minSize: { type: Number, default: 24 }, visible: { type: Boolean, default: true } },
  setup(props, { slots }) {
    const host = ref<HTMLElement>()
    const parent = inject<ShallowRef<SplitPane | undefined>>(parentKey)
    watchEffect(() => {
      if (host.value && parent?.value) parent.value.append(host.value, {
        weight: props.weight, minSize: props.minSize, visible: props.visible,
      })
    })
    onBeforeUnmount(() => { if (host.value) parent?.value?.remove(host.value, false) })
    return () => h('div', { ref: host }, slots.default?.())
  },
})
