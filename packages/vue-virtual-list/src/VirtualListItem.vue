<template>
  <component :is="tag" ref="el">
    <slot :item="view.item" :index="view.index" :active="view.used" />
  </component>
</template>

<script setup lang="ts" generic="Item">
import { nextTick, onBeforeUnmount, onMounted, useTemplateRef, watch } from "vue";
import type { ItemView, ResizeController } from "@/types.ts";

const { tag, view, resizeController } = defineProps<{
  tag: string;
  view: ItemView<Item>;
  resizeController: ResizeController | null;
}>();

defineSlots<{ default: (props: { item: Item; index: number; active: boolean }) => void }>();

const el = useTemplateRef<HTMLElement>("el");

function measureAndEmit() {
  const elem = el.value;

  if (!elem) {
    return;
  }

  resize(elem.offsetWidth, elem.offsetHeight);
}

function resize(width: number, height: number) {
  resizeController?.resize(view.key, width, height);
}

onMounted(() => {
  if (el.value && resizeController) {
    resizeController.observeSize(el.value, resize);
    requestAnimationFrame(() => measureAndEmit());
  }
});

watch(
  () => [view.key, view.index],
  () => {
    if (view.used && resizeController) {
      nextTick().then(measureAndEmit);
    }
  },
);

watch(
  () => resizeController,
  () => {
    if (resizeController && el.value) {
      resizeController.observeSize(el.value, resize);
    }
  },
);

onBeforeUnmount(() => {
  if (el.value && resizeController) {
    resizeController.unobserveSize(el.value);
  }
});
</script>
