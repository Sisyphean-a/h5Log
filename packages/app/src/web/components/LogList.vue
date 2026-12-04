<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import type { StoredLog } from "@h5-log/sdk";
import { highlightLogText, tokenClass } from "../highlight.js";
import {
  clientLabel,
  formatTime,
  httpPayload,
  levelLabels,
  messageText,
  requestIdOf,
  sourceLabels,
} from "../format.js";

const props = defineProps<{
  logs: StoredLog[];
  selectedId: number | undefined;
  query?: string;
  scrollElement?: HTMLElement;
}>();
const emit = defineEmits<{
  select: [number];
  contextmenu: [log: StoredLog, event: MouseEvent];
}>();

// Rule: 单行与采集分隔的高度同时驱动布局和索引，不依赖未挂载行的测量。
const ROW_HEIGHT = 40;
const MARKER_HEIGHT = 28.5;
const OVERSCAN = 8;
const listEl = ref<HTMLElement>();
const viewportTop = ref(0);
const viewportHeight = ref(0);
const linkPaths = ref<string[]>([]);
const summaries = new WeakMap<StoredLog, string>();
// Rule: 实时更新复用未变日志的高亮结果，切换关键词才重算。
const highlights = computed(() => {
  const query = props.query ?? "";
  const cache = new WeakMap<StoredLog, ReturnType<typeof highlightLogText>>();
  return { query, cache };
});
let resizeObserver: ResizeObserver | undefined;

function summary(log: StoredLog): string {
  const text = messageText(log);
  return text.length > 400 ? `${text.slice(0, 400)}…` : text;
}

function failed(log: StoredLog): boolean {
  const status = httpPayload(log)?.status;
  return typeof status === "number" && status >= 400;
}

function piecesFor(log: StoredLog) {
  const { query, cache } = highlights.value;
  let pieces = cache.get(log);
  if (pieces) return pieces;
  let text = summaries.get(log);
  if (text === undefined) {
    text = summary(log);
    summaries.set(log, text);
  }
  pieces = highlightLogText(text, query);
  cache.set(log, pieces);
  return pieces;
}

// Rule: 边界按完整阅读窗口计算，虚拟滚动不制造新的“开始上报”。
const boundaries = computed(() => {
  const seen = new Map<string, Map<string, string>>();
  const starts = new Map<number, string>();
  const pageEnds = new Set<number>();
  let previous: StoredLog | undefined;
  for (const log of props.logs) {
    let sessions = seen.get(log.clientKey);
    if (!sessions) {
      sessions = new Map();
      seen.set(log.clientKey, sessions);
    }
    const pageUrl = sessions.get(log.sessionId);
    if (pageUrl === undefined) {
      starts.set(log.id, sessions.size === 0 ? "开始上报" : "重新开始上报");
    } else if (pageUrl !== log.pageUrl && previous) {
      pageEnds.add(previous.id);
    }
    sessions.set(log.sessionId, log.pageUrl);
    previous = log;
  }
  return { starts, pageEnds, showDevice: seen.size > 1 };
});

const layout = computed(() => {
  let height = 0;
  const entries = props.logs.map((log, index) => {
    const top = height;
    const rowTop = top + (boundaries.value.starts.has(log.id) ? MARKER_HEIGHT : 0);
    height = rowTop + ROW_HEIGHT;
    return { log, index, top, rowTop, bottom: height };
  });
  return { entries, byId: new Map(entries.map((entry) => [entry.log.id, entry])), height };
});

function indexAt(offset: number): number {
  const entries = layout.value.entries;
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (entries[middle]!.bottom <= offset) low = middle + 1;
    else high = middle;
  }
  return Math.min(low, Math.max(0, entries.length - 1));
}

const visibleEntries = computed(() => {
  const start = Math.max(0, indexAt(viewportTop.value) - OVERSCAN);
  const end = indexAt(viewportTop.value + viewportHeight.value) + OVERSCAN + 1;
  return layout.value.entries.slice(start, end);
});

function syncViewport(): void {
  const viewport = props.scrollElement;
  if (!viewport || !listEl.value) return;
  viewportTop.value = Math.max(0, viewport.scrollTop - listEl.value.offsetTop);
  viewportHeight.value = viewport.clientHeight;
}

function getReadingAnchor(topInset = 0): { id: number; offset: number } | undefined {
  const viewport = props.scrollElement;
  const list = listEl.value;
  if (!viewport || !list || viewport.clientHeight <= topInset) return;
  const top = viewport.scrollTop - list.offsetTop;
  const entry = layout.value.entries[indexAt(top + topInset)];
  if (!entry || entry.rowTop >= top + viewport.clientHeight) return;
  return { id: entry.log.id, offset: entry.rowTop - top };
}

function restoreReadingAnchor(anchor: { id: number; offset: number }): void {
  const entry = layout.value.byId.get(anchor.id);
  if (!entry || !props.scrollElement || !listEl.value) return;
  props.scrollElement.scrollTop = listEl.value.offsetTop + entry.rowTop - anchor.offset;
  syncViewport();
}

defineExpose({ getReadingAnchor, restoreReadingAnchor, syncViewport });

// Rule: 焦点行被回收时保留列表焦点，Ctrl+C 仍由工作台复制选中日志的完整正文。
watch(visibleEntries, (entries) => {
  const list = listEl.value;
  const active = document.activeElement as HTMLElement | null;
  if (!list || !active || !list.contains(active)) return;
  const id = active.closest<HTMLElement>("[data-log-id]")?.dataset.logId;
  if (id && !entries.some((entry) => entry.log.id === Number(id)))
    list.focus({ preventScroll: true });
}, { flush: "pre" });

async function onRowKeydown(event: KeyboardEvent, index: number): Promise<void> {
  if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
  const next = layout.value.entries[index + (event.shiftKey ? -1 : 1)];
  const list = listEl.value;
  const viewport = props.scrollElement;
  if (!next || !list || !viewport || list.querySelector(`[data-log-id="${next.log.id}"]`)) return;
  event.preventDefault();
  viewport.scrollTop = next.top;
  syncViewport();
  await nextTick();
  list.querySelector<HTMLElement>(`[data-log-id="${next.log.id}"]`)?.focus({ preventScroll: true });
}

// Rule: 关联仍按完整窗口识别，连线使用布局坐标，不要求两端都挂载。
const relatedIds = computed(() => {
  const selected = props.logs.find((log) => log.id === props.selectedId);
  if (!selected || selected.source !== "http") return new Set<number>();
  const requestId = requestIdOf(selected);
  if (!requestId) return new Set<number>();
  return new Set(
    props.logs
      .filter(
        (log) =>
          log.id !== selected.id &&
          log.source === "http" &&
          log.clientKey === selected.clientKey &&
          log.sessionId === selected.sessionId &&
          requestIdOf(log) === requestId,
      )
      .map((log) => log.id),
  );
});

function linkPath(x: number, y1: number, y2: number): string {
  const tip = x + 8;
  const direction = y2 > y1 ? 1 : -1;
  const radius = Math.min(3, Math.abs(y2 - y1) / 2);
  return `M ${tip} ${y1} H ${x + radius} Q ${x} ${y1} ${x} ${y1 + direction * radius} V ${y2 - direction * radius} Q ${x} ${y2} ${x + radius} ${y2} H ${tip}`;
}

function measureLinks(): void {
  const list = listEl.value;
  linkPaths.value = [];
  if (!list || props.selectedId === undefined || relatedIds.value.size === 0) return;
  const selected = layout.value.byId.get(props.selectedId);
  const text = list.querySelector<HTMLElement>(".log-text");
  if (!selected || !text) return;
  const x = text.getBoundingClientRect().left - list.getBoundingClientRect().left - 6;
  const y1 = selected.rowTop + ROW_HEIGHT / 2;
  linkPaths.value = [...relatedIds.value].flatMap((id) => {
    const entry = layout.value.byId.get(id);
    return entry ? [linkPath(x, y1, entry.rowTop + ROW_HEIGHT / 2)] : [];
  });
}

function scheduleMeasure(): void {
  void nextTick(measureLinks);
}

function onResize(): void {
  syncViewport();
  scheduleMeasure();
}

watch(() => props.scrollElement, (viewport, previous) => {
  previous?.removeEventListener("scroll", syncViewport);
  resizeObserver?.disconnect();
  viewport?.addEventListener("scroll", syncViewport, { passive: true });
  if (viewport && typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(viewport);
  }
  onResize();
}, { immediate: true, flush: "post" });
watch(() => [props.selectedId, visibleEntries.value], scheduleMeasure, { flush: "post" });
watch(layout, syncViewport, { flush: "post" });
onMounted(() => {
  window.addEventListener("resize", onResize);
  onResize();
});
onBeforeUnmount(() => {
  props.scrollElement?.removeEventListener("scroll", syncViewport);
  window.removeEventListener("resize", onResize);
  resizeObserver?.disconnect();
});
</script>

<template>
  <div
    ref="listEl"
    class="log-list"
    role="list"
    tabindex="0"
    :style="{ height: `${layout.height}px`, '--log-row-height': `${ROW_HEIGHT}px`, '--reporting-marker-height': `${MARKER_HEIGHT}px` }"
  >
    <svg
      v-if="linkPaths.length > 0"
      class="log-links"
      :height="layout.height"
      aria-hidden="true"
    >
      <path v-for="path in linkPaths" :key="path" :d="path" />
    </svg>
    <div
      v-for="entry in visibleEntries"
      :key="entry.log.id"
      class="virtual-log-entry"
      :style="{ top: `${entry.top}px` }"
    >
      <div
        v-if="boundaries.starts.has(entry.log.id)"
        class="reporting-marker"
        :data-reporting-log-id="entry.log.id"
        role="separator"
        :aria-label="`${boundaries.showDevice ? clientLabel(entry.log) + '，' : ''}${boundaries.starts.get(entry.log.id)}`"
        title="这是这次采集的首条可见记录，不代表设备实时在线状态或实际启动时间。"
      >
        <span v-if="boundaries.showDevice" class="reporting-device" :title="clientLabel(entry.log)">{{ clientLabel(entry.log) }}</span>
        <span class="reporting-label">{{ boundaries.starts.get(entry.log.id) }}</span>
      </div>
      <button
        :data-log-id="entry.log.id"
        :aria-posinset="entry.index + 1"
        :aria-setsize="logs.length"
        type="button"
        role="listitem"
        class="log-row"
        :class="[
          `level-${entry.log.level}`,
          {
            selected: entry.log.id === selectedId,
            related: relatedIds.has(entry.log.id),
            failed: failed(entry.log),
            'page-end': boundaries.pageEnds.has(entry.log.id),
          },
        ]"
        @click="emit('select', entry.log.id)"
        @contextmenu.prevent="emit('contextmenu', entry.log, $event)"
        @keydown="onRowKeydown($event, entry.index)"
      >
        <span class="log-time" title="发生时间（设备时间）">{{ formatTime(entry.log.timestamp) }}</span>
        <span
          class="log-source"
          :title="`${sourceLabels[entry.log.source] ?? entry.log.source} · ${levelLabels[entry.log.level] ?? entry.log.level}`"
        >{{ sourceLabels[entry.log.source] ?? entry.log.source }}</span>
        <span class="log-text">
          <span
            v-for="(piece, index) in piecesFor(entry.log)"
            :key="index"
            :class="[tokenClass(piece.kind), { 'search-hit': piece.hit }]"
          >{{ piece.text }}</span>
        </span>
      </button>
    </div>
  </div>
</template>
