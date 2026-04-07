<template>
  <component
    :is="tag"
    ref="el"
    class="vue-virtual-list"
    :class="{
      [`vue-virtual-list--${direction}`]: true,
      [`vue-virtual-list--${crossAxisSize}`]: true,
    }"
    @scroll.passive="onScroll"
  >
    <component :is="beforeTag" v-if="$slots.before" ref="before">
      <slot name="before" />
    </component>

    <component :is="listTag" class="vue-virtual-list__item-wrapper" :style="wrapperStyle">
      <VirtualListItem
        v-for="view in viewPool"
        :key="view.id"
        :tag="itemTag"
        :view="view"
        :style="getViewStyle(view)"
        class="vue-virtual-list__item"
        :resizeController="resizeController"
      >
        <template #default="slotProps">
          <slot :name="view.type" v-bind="slotProps">
            <slot name="default" v-bind="slotProps" />
          </slot>
        </template>
      </VirtualListItem>
    </component>

    <component :is="afterTag" v-if="$slots.after" ref="after">
      <slot name="after" />
    </component>
  </component>
</template>

<script setup lang="ts" generic="Item">
import {
  type ShallowReactive,
  computed,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowReactive,
  useTemplateRef,
  watch,
  toRaw,
} from "vue";

import type {
  CrossAxisSize,
  ItemStyle,
  ItemView,
  ItemViewSlotProps,
  ItemWrapperStyle,
  PendingSize,
  ResizeController,
  ScrollDirection,
  ScrollState,
  Size,
} from "@/types.ts";
import VirtualListItem from "@/VirtualListItem.vue";

type ItemKey = string | number;

/* PROPS */
const {
  tag = "div",
  items,
  initialIndex = 0,
  direction = "vertical",
  crossAxisSize = "fill",
  itemTag = "div",
  listTag = "div",
  itemSize,
  minItemSize = 0,
  overscan = 5,
  typeField,
  keyField,
  beforeTag = "div",
  afterTag = "div",
} = defineProps<{
  tag?: string;
  items: Item[];
  initialIndex?: number;
  direction?: ScrollDirection;
  crossAxisSize?: CrossAxisSize;
  itemTag?: string;
  listTag?: string;
  itemSize?: number;
  minItemSize?: number;
  overscan?: number;
  typeField?: string;
  keyField?: string;
  beforeTag?: string;
  afterTag?: string;
}>();

const emit = defineEmits<{
  update: [
    startIndex: number,
    endIndex: number,
    visibleStartIndex: number,
    visibleEndIndex: number,
  ];
  resize: [Size];
}>();

defineSlots<{
  default: (props: ItemViewSlotProps<Item>) => void;
  before: () => void;
  after: () => void;
  [type: string]: (props: ItemViewSlotProps<Item>) => void;
}>();

/* STATE */
const el = useTemplateRef<HTMLElement>("el");
const before = useTemplateRef<HTMLElement>("before");
const after = useTemplateRef<HTMLElement>("after");

const totalSize = ref(0);
const viewportSize = ref<Size>({ width: 0, height: 0 });
const beforeSize = ref<Size>({ width: 0, height: 0 });
const afterSize = ref<Size>({ width: 0, height: 0 });

function getItemKeyValue(item: any, index: number, key: string | undefined): string {
  return String(key ? (item[key] ?? index) : index);
}

let keys: string[] = [];
let keyToIndex = new Map<string, number>();

function rebuildKeyRegister() {
  const newKeys: string[] = Array.from({ length: items.length });
  const newMap = new Map();

  for (let i = 0; i < items.length; i++) {
    const k = getItemKeyValue(items[i], i, keyField);
    newKeys[i] = k;
    newMap.set(k, i);
  }

  keys = newKeys;
  keyToIndex = newMap;
}

const sizes = reactive(new Map<string, number>());

/* OFFSET */
let offsets: number[] = [];

function getOffset(index: number) {
  if (index <= 0) {
    return 0;
  }

  if (itemSize !== undefined) {
    return index * itemSize;
  }

  return offsets[index] || 0;
}

const isVertical = computed(() => direction === "vertical");

/* RAFs */
const rafIds = new Set<number>();
function requestFrame(fn: () => void) {
  const rafId = requestAnimationFrame(() => {
    rafIds.delete(rafId);
    fn();
  });

  rafIds.add(rafId);

  return rafId;
}

function cancelPendingFrames() {
  for (const rafId of rafIds) {
    cancelAnimationFrame(rafId);
  }

  rafIds.clear();
}

/* RAF SCROLL HANDLING */
let scrollPending = false;

function onScroll() {
  if (!scrollPending) {
    scrollPending = true;

    requestFrame(() => {
      scrollPending = false;

      updateVisibleItems(false, true);
    });
  }
}

function getScroll(): ScrollState {
  const elValue = el.value;

  if (!elValue) {
    return { start: 0, end: 0 };
  }

  let scrollState: ScrollState;

  if (isVertical.value) {
    scrollState = {
      start: elValue.scrollTop,
      end: elValue.scrollTop + elValue.clientHeight,
    };
  } else {
    scrollState = {
      start: elValue.scrollLeft,
      end: elValue.scrollLeft + elValue.clientWidth,
    };
  }

  return scrollState;
}

/* OUTER OBSERVER */
const outerObserver = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const size = { width: entry.contentRect.width, height: entry.contentRect.height };

    if (entry.target === el.value) {
      viewportSize.value = size;
      emit("resize", size);
    } else if (entry.target === before.value) {
      beforeSize.value = size;
    } else if (entry.target === after.value) {
      afterSize.value = size;
    }
  }

  updateVisibleItems(false);
});

function observe() {
  if (el.value) {
    viewportSize.value = { width: el.value.clientWidth, height: el.value.clientHeight };
    outerObserver.observe(el.value);
  }

  if (before.value) {
    outerObserver.observe(before.value);
  }

  if (after.value) {
    outerObserver.observe(after.value);
  }
}

/* SIZES */
const resizeObserver: ResizeObserver = new ResizeObserver((entries) => {
  for (const entry of entries) {
    const update = elementUpdateMap.get(entry.target as HTMLElement);

    if (update) {
      if (entry.borderBoxSize.length) {
        const boxSize = entry.borderBoxSize[0]!;
        update(boxSize.inlineSize, boxSize.blockSize);
      } else {
        update(entry.contentRect.width, entry.contentRect.height);
      }
    }
  }
});

const maxCrossAxisSize = ref(0);

const pendingSizes = new Map<string, PendingSize>();
let sizeFlushRaf: number | null = null;

const elementUpdateMap = new Map<HTMLElement, (width: number, height: number) => void>();

function resize(key: string, width: number, height: number) {
  pendingSizes.set(key, {
    key,
    height,
    width,
  });

  if (sizeFlushRaf !== null) {
    return;
  }

  sizeFlushRaf = requestFrame(() => {
    sizeFlushRaf = null;

    let minIndex = Number.POSITIVE_INFINITY;
    let maxCross = maxCrossAxisSize.value;

    for (const u of pendingSizes.values()) {
      const size = isVertical.value ? u.height : u.width;
      const crossSize = isVertical.value ? u.width : u.height;

      if (crossSize > maxCross) {
        maxCross = crossSize;
      }

      const prev = sizes.get(u.key);

      if (prev === undefined || Math.abs(prev - size) > 0.5) {
        sizes.set(u.key, size);

        const index = keyToIndex.get(u.key);
        if (index !== undefined && index < minIndex) {
          minIndex = index;
        }
      }
    }

    pendingSizes.clear();

    if (maxCross > maxCrossAxisSize.value) {
      maxCrossAxisSize.value = maxCross;
    }

    if (minIndex !== Number.POSITIVE_INFINITY) {
      scheduleOffsetUpdate(minIndex);
    }
  });
}

function observeSize(elem: HTMLElement, update: (width: number, height: number) => void) {
  elementUpdateMap.set(elem, update);
  resizeObserver.observe(elem);
}

function unobserveSize(elem: HTMLElement) {
  elementUpdateMap.delete(elem);
  resizeObserver.unobserve(elem);
}

const resizeController = computed<ResizeController | null>(() =>
  itemSize === undefined
    ? {
        resize,
        observeSize,
        unobserveSize,
      }
    : null,
);

/* ZERO-REFLOW BATCH */
let pendingIndex: number | null = null;
let rafId: number | null = null;

function scheduleOffsetUpdate(index: number) {
  pendingIndex = pendingIndex === null ? index : Math.min(pendingIndex, index);

  if (rafId) {
    return;
  }

  rafId = requestFrame(() => {
    if (pendingIndex !== null) {
      updateOffsetFrom(pendingIndex);
      updateVisibleItems(false);
      pendingIndex = null;
      rafId = null;
    }
  });
}

/* OFFSETS */
function initOffsets() {
  if (items.length === 0 || itemSize !== undefined) {
    totalSize.value = items.length * (itemSize || 0);
    return;
  }

  const arr: number[] = Array.from({ length: items.length });
  const size = minItemSize;

  for (let i = 0; i < items.length; i++) {
    arr[i] = i * size;
  }

  offsets = arr;
  totalSize.value = arr.length * size;
}

function updateOffsetFrom(index: number) {
  if (itemSize !== undefined) {
    return;
  }

  const arr = offsets.slice();
  const count = items.length;

  if (arr.length !== count) {
    arr.length = count;

    if (count > offsets.length) {
      for (let i = offsets.length; i < count; i++) {
        arr[i] = i * minItemSize;
      }
    }
  }

  for (let i = index; i < count; i++) {
    const prevIndex = i - 1;
    const prevKey = keys[prevIndex];
    const itemSize = prevKey ? sizes.get(prevKey) : undefined;

    arr[i] = i === 0 ? 0 : (arr[prevIndex] || 0) + (itemSize || minItemSize);
  }

  offsets = arr;

  const lastIndex = arr.length - 1;
  const lastKey = keys[lastIndex]!;
  totalSize.value = arr[lastIndex]! + (sizes.get(lastKey) || minItemSize);
}

/* FIND INDEX */
function findItemIndex(offset: number): number {
  const count = items.length;

  if (!count) {
    return 0;
  }

  if (itemSize !== undefined) {
    const index = Math.floor(offset / itemSize);
    return Math.min(Math.max(index, 0), count - 1);
  }

  let low = 0;
  let high = offsets.length - 1;

  while (low <= high) {
    const mid = (low + high) >> 1;

    if (offsets[mid] !== undefined && offsets[mid] < offset) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return Math.max(0, low - 1);
}

function findEndIndex(startIndex: number, end: number): number {
  const count = items.length;

  if (itemSize !== undefined) {
    const index = Math.ceil(end / itemSize);
    return Math.min(index, count - 1);
  }

  const off = offsets;
  let i = startIndex;

  while (i < count && off[i]! < end) {
    i++;
  }

  return Math.min(i, count - 1);
}

/* MULTI-POOL + OFFSCREEN */
const viewPool = ref<ShallowReactive<ItemView<Item>>[]>([]);
const unusedViews = new Map<string, ItemView<Item>[]>();
const usedViews = new Map<string, ItemView<Item>>();
let viewId = 0;

function createView(item: Item, index: number, key: string, type: string): ItemView<Item> {
  const view = shallowReactive({
    id: viewId++,
    item,
    index,
    key,
    type,
    used: true,
  }) as ItemView<Item>;
  viewPool.value.push(view);

  return view;
}

function getPool(type: string) {
  let pool = unusedViews.get(type);

  if (!pool) {
    pool = [];
    unusedViews.set(type, pool);
  }

  return pool;
}

function getUnusedView(type: string) {
  const pool = getPool(type);
  const view = pool?.pop();

  if (view) {
    view.used = true;
  }

  return view;
}

function recycleAllViews() {
  for (const view of usedViews.values()) {
    recycleView(view);
  }

  usedViews.clear();
}

function recycleView(view: ItemView<Item>) {
  const pool = getPool(view.type);
  pool.push(view);
  view.offset = -9999;
  view.used = false;
}

let sortTimer: number | undefined = undefined;
function sortViews() {
  viewPool.value.sort((first, second) => first.index - second.index);
  sortTimer = undefined;
}

let lastUpdateScrollPosition = 0;
let currentStartIndex = 0;
let currentEndIndex = 0;

function updateVisibleItems(itemsChanged: boolean, checkPositionDiff: boolean = false): boolean {
  let startIndex: number;
  let endIndex: number;
  let visibleStartIndex: number;
  let visibleEndIndex: number;

  if (items.length === 0) {
    startIndex = endIndex = visibleStartIndex = visibleEndIndex = 0;
  } else {
    const scroll = getScroll();

    if (checkPositionDiff) {
      const startDiff = Math.abs(scroll.start - lastUpdateScrollPosition);

      if (itemSize === undefined ? startDiff < minItemSize : startDiff < itemSize) {
        return true;
      }
    }

    lastUpdateScrollPosition = scroll.start;

    const { width: beforeWidth, height: beforeHeight } = beforeSize.value;
    const bSize = isVertical.value ? beforeHeight : beforeWidth;

    if (bSize) {
      scroll.start -= bSize;
      scroll.end -= bSize;
    }

    if (itemSize === undefined) {
      visibleStartIndex = findItemIndex(scroll.start);
      visibleEndIndex = findEndIndex(visibleStartIndex, scroll.end);
    } else {
      visibleStartIndex = Math.floor(scroll.start / itemSize);
      visibleEndIndex = Math.ceil(scroll.end / itemSize);
    }

    startIndex = Math.max(0, visibleStartIndex - overscan);
    endIndex = Math.min(items.length, visibleEndIndex + overscan);
  }

  const needed = new Map<string, { item: Item; index: number; type: string }>();

  for (let index = startIndex; index < endIndex; index++) {
    const item = items[index];

    if (!item) {
      continue;
    }

    const key = keys[index]!;
    const type = (typeField && (item as any)[typeField]) || "default";

    needed.set(key, { item, index, type });
  }

  const continuous = startIndex <= currentEndIndex && endIndex >= currentStartIndex;

  if (!continuous || itemsChanged) {
    recycleAllViews();
  } else {
    for (const [key, view] of usedViews) {
      const m = needed.get(key);

      if (!m || view.type !== m.type) {
        usedViews.delete(key);
        recycleView(view);
      }
    }
  }

  for (const [key, n] of needed) {
    let view = usedViews.get(key);

    if (!view) {
      view = getUnusedView(n.type);

      if (view) {
        view.key = key;
        view.index = n.index;
        view.item = n.item;
      } else {
        view = createView(n.item, n.index, key, n.type);
      }

      usedViews.set(key, view);
    } else {
      view.index = n.index;
    }

    view.offset = getOffset(n.index);
  }

  currentStartIndex = startIndex;
  currentEndIndex = endIndex;

  emit("update", startIndex, endIndex, visibleStartIndex, visibleEndIndex);

  if (sortTimer) {
    clearTimeout(sortTimer);
  }

  sortTimer = setTimeout(sortViews, 500);

  return continuous;
}

/* RANGE GUARD */
watch(
  () => items,
  (_, oldItems) => {
    captureAnchor(oldItems);
    rebuildKeyRegister();

    const valid = new Set(keys);
    for (const key of sizes.keys()) {
      if (!valid.has(key)) {
        sizes.delete(key);
      }
    }

    updateOffsetFrom(0);
    updateVisibleItems(true);
    restoreAnchor();
  },
);

/* VIEW STYLE */
function getViewStyle(view: ItemView<Item>): ItemStyle {
  const style: ItemStyle = {
    visibility: view.used ? "visible" : "hidden",
    transform: `translate${isVertical.value ? "Y" : "X"}(${view.offset}px)`,
    pointerEvents: view.used ? undefined : "none",
  };

  if (itemSize) {
    style[isVertical.value ? "height" : "width"] = itemSize + "px";
  }

  return style;
}

/* INNER STYLE */
const wrapperStyle = computed<ItemWrapperStyle>(() => {
  const style: ItemWrapperStyle = {
    [isVertical.value ? "height" : "width"]: totalSize.value + "px",
  };

  if (crossAxisSize === "max-content" && maxCrossAxisSize.value > 0) {
    style[isVertical.value ? "minWidth" : "minHeight"] = maxCrossAxisSize.value + "px";
  }

  return style;
});

/* ANCHOR */
let anchor: { key: string; offset: number } | null = null;

function captureAnchor(prevItems: Item[]) {
  if (!prevItems.length) {
    return;
  }

  const scroll = getScroll();
  const beforeStart = isVertical.value ? beforeSize.value.height : beforeSize.value.width;
  const scrollOffset = scroll.start - beforeStart;
  const index = findItemIndex(scrollOffset);
  const Item = prevItems[index];
  const key = getItemKeyValue(Item, index, keyField);

  if (key === undefined) {
    return;
  }

  anchor = {
    key,
    offset: scrollOffset - getOffset(index),
  };
}

function restoreAnchor() {
  if (!anchor) {
    return;
  }

  const { key, offset } = anchor;

  const index = keyToIndex.get(key);

  if (!index) {
    anchor = null;
    return;
  }

  const scroll = getScroll();
  const beforeStart = isVertical.value ? beforeSize.value.height : beforeSize.value.width;
  const target = beforeStart + getOffset(index) + offset;

  if (Math.abs(target - scroll.start) < 0.5) {
    anchor = null;
    return;
  }

  scrollToOffset(target);
  anchor = null;
}

/* SCROLL TO */
function scrollToOffset(offset: number, scrollOptions?: ScrollOptions) {
  const elem = el.value;

  if (!elem) {
    return;
  }

  const behavior = scrollOptions?.behavior || "auto";

  elem.scrollTo(isVertical.value ? { top: offset, behavior } : { left: offset, behavior });
}

async function scrollToIndex(index: number, scrollOptions?: ScrollOptions) {
  if (!el.value) {
    return;
  }

  const offset = getOffset(index);

  scrollToOffset(offset, scrollOptions);

  requestFrame(() => {
    const real = getOffset(index);

    if (Math.abs(real - offset) > 0.5) {
      scrollToOffset(real, scrollOptions);
    }
  });
}

async function scrollToKey(key: ItemKey) {
  const index = keyToIndex.get(String(key));

  if (index !== undefined) {
    await scrollToIndex(index);
  }
}

function saveSizes() {
  return toRaw(sizes);
}

function restoreSizes(newSizes: Map<string, number>) {
  sizes.clear();

  for (const [key, value] of newSizes) {
    sizes.set(key, value);
  }

  updateOffsetFrom(0);
  updateVisibleItems(true);
}

defineExpose({
  saveSizes,
  restoreSizes,
  scrollToOffset,
  scrollToKey,
  scrollToIndex,
});

/* INIT */
onMounted(async () => {
  observe();
  rebuildKeyRegister();
  initOffsets();

  updateVisibleItems(true);

  await nextTick();

  if (initialIndex) {
    await scrollToIndex(initialIndex);
  }
});

onActivated(() => {
  const lastPosition = lastUpdateScrollPosition;

  if (lastPosition > 0) {
    nextTick().then(() => {
      scrollToIndex(lastPosition);
    });
  }
});

function cancelPendingTimeouts() {
  if (sortTimer) {
    clearTimeout(sortTimer);
  }
}

onBeforeUnmount(() => {
  cancelPendingFrames();
  cancelPendingTimeouts();
  pendingSizes.clear();
  outerObserver.disconnect();
  resizeObserver?.disconnect();
});
</script>

<style scoped>
.vue-virtual-list {
  overflow: auto;
}

.vue-virtual-list__item-wrapper {
  position: relative;
}

.vue-virtual-list__item {
  position: absolute;
  top: 0;
  left: 0;
  will-change: transform;
}

.vue-virtual-list--max-content.vue-virtual-list--vertical .vue-virtual-list__item {
  min-width: 100%;
}

.vue-virtual-list--max-content.vue-virtual-list--horizontal .vue-virtual-list__item {
  min-height: 100%;
}

.vue-virtual-list--fill.vue-virtual-list--vertical .vue-virtual-list__item,
.vue-virtual-list--fill.vue-virtual-list--vertical > .vue-virtual-list__item-wrapper {
  width: 100%;
}

.vue-virtual-list--fill.vue-virtual-list--horizontal .vue-virtual-list__item,
.vue-virtual-list--fill.vue-virtual-list--horizontal > .vue-virtual-list__item-wrapper {
  height: 100%;
}
</style>
