<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { RESOURCE_HISTORY_MS, RESOURCE_INTERVAL_MS, type ResourceSample } from "../../service-status.js";

const props = defineProps<{
  label: string;
  history: ResourceSample[];
  metric: "hostCpu" | "hostMemory" | "processCpu" | "processMemory";
  format: (value: number | null) => string;
}>();
const selected = ref<number | undefined>();
watch(() => props.history, () => { selected.value = undefined; });
const time = (value: number) => new Date(value).toLocaleTimeString("zh-CN", { hour12: false });
const chart = computed(() => {
  const end = props.history.at(-1)?.sampledAt ?? 0;
  const start = end - RESOURCE_HISTORY_MS;
  const values = props.history.map((point) => point[props.metric]).filter((value): value is number => value !== null);
  const cpu = props.metric.endsWith("Cpu");
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 0;
  const padding = Math.max((high - low) * 0.15, high * 0.01, 1);
  const min = cpu ? 0 : Math.max(0, low - padding);
  const max = cpu ? Math.max(100, high) : high + padding;
  const points = props.history.map((point) => ({
    time: point.sampledAt,
    value: point[props.metric],
    x: 2 + (point.sampledAt - start) / RESOURCE_HISTORY_MS * 296,
    y: 66 - ((point[props.metric] ?? min) - min) / (max - min) * 60,
  }));
  const segments: typeof points[] = [];
  let segment: typeof points = [];
  for (const point of points) {
    if (point.value === null || (segment.length && point.time - segment.at(-1)!.time > RESOURCE_INTERVAL_MS * 2)) {
      if (segment.length) segments.push(segment);
      segment = [];
    }
    if (point.value !== null) segment.push(point);
  }
  if (segment.length) segments.push(segment);
  return { start, end, min, max, points, segments, ready: values.length >= 2 };
});
const active = computed(() => selected.value === undefined ? undefined : chart.value.points[selected.value]);
function inspect(event: PointerEvent): void {
  const rect = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
  const x = (event.clientX - rect.left) / rect.width * 300;
  let nearest = 0;
  chart.value.points.forEach((point, index) => {
    if (Math.abs(point.x - x) < Math.abs(chart.value.points[nearest]!.x - x)) nearest = index;
  });
  selected.value = nearest;
}
function navigate(event: KeyboardEvent): void {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const last = chart.value.points.length - 1;
  selected.value = event.key === "Home" ? 0 : event.key === "End" ? last
    : Math.max(0, Math.min(last, (selected.value ?? last) + (event.key === "ArrowLeft" ? -1 : 1)));
}
</script>

<template>
  <div class="resource-trend">
    <template v-if="chart.ready">
      <div class="trend-scale"><span>纵轴 {{ format(chart.min) }} — {{ format(chart.max) }}</span></div>
      <svg
        viewBox="0 0 300 72" preserveAspectRatio="none" role="img" tabindex="0"
        :aria-label="`${label}最近十分钟趋势，纵轴 ${format(chart.min)} 至 ${format(chart.max)}；左右方向键查看采样`"
        @pointermove="inspect" @pointerleave="selected = undefined"
        @focus="selected = chart.points.length - 1" @blur="selected = undefined" @keydown="navigate"
      >
        <path class="trend-grid" d="M2 6H298 M2 36H298 M2 66H298" />
        <template v-for="(segment, index) in chart.segments" :key="index">
          <polygon v-if="segment.length > 1" class="trend-fill" :points="`${segment[0]!.x},66 ${segment.map(p => `${p.x},${p.y}`).join(' ')} ${segment.at(-1)!.x},66`" />
          <polyline class="trend-line" :points="segment.map(p => `${p.x},${p.y}`).join(' ')" />
          <circle v-if="segment.length === 1" :cx="segment[0]!.x" :cy="segment[0]!.y" r="2" class="trend-dot" />
        </template>
        <template v-if="active">
          <path class="trend-cursor" :d="`M${active.x} 3V69`" />
          <circle v-if="active.value !== null" :cx="active.x" :cy="active.y" r="3" class="trend-dot" />
        </template>
      </svg>
      <div class="trend-caption mono" aria-live="polite">
        <span v-if="active">{{ time(active.time) }} · {{ format(active.value) }}</span>
        <template v-else><span>{{ time(chart.start) }}</span><span>{{ time(chart.end) }}</span></template>
      </div>
    </template>
    <div v-else class="trend-empty">{{ history.length < 2 || history.some(point => point[metric] !== null) ? '正在积累趋势…' : '暂无有效采样' }}</div>
  </div>
</template>

<style scoped>
.resource-trend { margin-top: 12px; }
.trend-scale, .trend-caption { display: flex; justify-content: space-between; min-height: 18px; color: var(--muted); font-size: 11px; line-height: 18px; }
.trend-scale { margin-bottom: 4px; }
svg { display: block; width: 100%; height: 72px; overflow: hidden; border-radius: 2px; }
svg:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.trend-grid { fill: none; stroke: var(--line-soft); stroke-width: 1; }
.trend-fill { fill: var(--accent); opacity: 0.07; }
.trend-line { fill: none; stroke: var(--accent); stroke-width: 1.6; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.trend-cursor { stroke: var(--muted); stroke-dasharray: 3 3; }
.trend-dot { fill: var(--accent); }
.trend-caption { margin-top: 4px; }
.trend-empty { display: grid; place-items: center; height: 116px; color: var(--muted); font-size: 12px; background: var(--surface); border-radius: 4px; }
</style>
