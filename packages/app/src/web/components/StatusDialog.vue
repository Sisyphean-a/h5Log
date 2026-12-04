<script setup lang="ts">
import { computed } from "vue";
import { NModal } from "naive-ui";
import type { WorkbenchServiceStatus } from "../../service-status.js";
import ResourceTrend from "./ResourceTrend.vue";

const props = defineProps<{
  show: boolean;
  service: WorkbenchServiceStatus | undefined;
  error: string;
}>();
const emit = defineEmits<{ "update:show": [boolean] }>();

const cpu = (value: number | null): string => value === null ? "—" : `${value.toFixed(1)}%`;
const mib = (value: number | null): string => value === null ? "—" : `${(value / 2 ** 20).toFixed(1)} MiB`;
const gib = (value: number | null): string => value === null ? "—" : `${(value / 2 ** 30).toFixed(2)} GiB`;
const count = (value: number): string => value.toLocaleString("zh-CN");
const time = (value: number): string => new Date(value).toLocaleTimeString("zh-CN", { hour12: false });
const resources = computed(() => props.service?.resources);
const metrics = [
  { key: "hostCpu", label: "宿主机 CPU", format: cpu },
  { key: "hostMemory", label: "宿主机内存", format: gib },
  { key: "processCpu", label: "H5 Log CPU", format: cpu },
  { key: "processMemory", label: "H5 Log 内存", format: mib },
] as const;
const capacities = computed(() => {
  const service = props.service;
  if (!service) return [];
  return [
    { label: "日志条数", current: service.logs, max: service.limits.maxLogs, format: count },
    { label: "日志体积", current: service.bytes, max: service.limits.maxBytes, format: mib },
  ];
});
const statusRows = computed(() => {
  const service = props.service;
  if (!service) return [];
  const minutes = Math.floor(service.uptimeSeconds / 60);
  return [
    ["运行时长", minutes >= 60 ? `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分钟` : `${minutes} 分钟`],
    ["设备", count(service.clients)],
    ["查看连接", `${count(service.subscribers)} / ${count(service.limits.maxSubscribers)}`],
    ["累计接收", count(service.received)],
    ["累计淘汰", count(service.evicted)],
  ];
});
</script>

<template>
  <NModal
    :show="show" preset="card" title="服务状态" to=".app"
    style="width: min(780px, calc(100vw - 24px))"
    @update:show="emit('update:show', $event)"
  >
    <div class="status-body">
      <p v-if="error" class="status-error" role="status">{{ error }}{{ service ? "（保留上次结果）" : "" }}</p>
      <p v-else-if="!service" class="status-note" role="status">正在读取服务状态…</p>
      <template v-if="service && resources">
        <section aria-labelledby="resource-heading">
          <div class="status-heading">
            <h3 id="resource-heading">资源监控</h3>
            <span class="status-note">最近 10 分钟 · 每 10 秒采样</span>
          </div>
          <div class="resource-cards">
            <article v-for="metric in metrics" :key="metric.key" class="resource-card" :aria-label="metric.label">
              <h4>{{ metric.label }}</h4>
              <div class="metric-value mono">
                {{ metric.format(resources[metric.key].current) }}
                <span v-if="metric.key === 'hostMemory' && resources.hostMemory.total !== null" class="metric-total">/ {{ gib(resources.hostMemory.total) }}</span>
              </div>
              <p class="metric-peak">运行以来峰值 <span class="mono">{{ metric.format(resources[metric.key].peak) }}</span></p>
              <ResourceTrend :label="metric.label" :metric="metric.key" :history="resources.history" :format="metric.format" />
            </article>
          </div>
          <div class="resource-footnote status-note">
            <span>{{ resources.sampledAt === null ? '等待首次采样' : `更新于 ${time(resources.sampledAt)}` }}</span>
            <span>H5 Log CPU 100% = 一核 · 内存为 RSS</span>
          </div>
        </section>
        <section class="log-status" aria-labelledby="log-status-heading">
          <h3 id="log-status-heading">日志服务</h3>
          <div class="capacity-list">
            <div v-for="capacity in capacities" :key="capacity.label" class="capacity-item">
              <div class="capacity-heading"><span>{{ capacity.label }}</span><span class="mono">{{ capacity.format(capacity.current) }} <span class="capacity-limit">/ {{ capacity.format(capacity.max) }}</span></span></div>
              <progress :value="capacity.current" :max="capacity.max" :aria-label="capacity.label" :aria-valuetext="`${capacity.format(capacity.current)} / ${capacity.format(capacity.max)}`" />
            </div>
          </div>
          <dl class="status-list">
            <div v-for="[label, value] in statusRows" :key="label"><dt>{{ label }}</dt><dd class="mono">{{ value }}</dd></div>
          </dl>
        </section>
      </template>
    </div>
  </NModal>
</template>

<style scoped>
.status-body { max-height: calc(100dvh - 110px); overflow: auto; }
.status-heading, .resource-footnote { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 4px 12px; }
h3 { margin: 0; font-size: 14px; font-weight: 600; color: var(--ink); }
.status-note, .status-error { margin: 0; font-size: 12px; line-height: 1.6; color: var(--muted); }
.status-error { margin-bottom: 12px; color: #a22b30; }
.resource-cards { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 12px; }
.resource-card { min-width: 0; padding: 16px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
h4 { margin: 0 0 8px; font-size: 13px; font-weight: 500; color: var(--muted); }
.metric-value { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; font-size: 24px; font-weight: 600; line-height: 1.3; color: var(--ink); }
.metric-total { color: var(--muted); font-size: 12px; font-weight: 400; }
.metric-peak { margin: 5px 0 0; color: var(--muted); font-size: 11px; }
.resource-footnote { margin-top: 8px; font-size: 11px; }
.log-status { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--line-soft); }
.capacity-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 24px; margin-top: 12px; }
.capacity-heading { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 8px; font-size: 12px; color: var(--ink); }
.capacity-heading > span:first-child, .capacity-limit { color: var(--muted); }
progress { display: block; appearance: none; width: 100%; height: 5px; margin-top: 8px; border: 0; border-radius: 4px; overflow: hidden; background: var(--line-soft); color: var(--accent); }
progress::-webkit-progress-bar { background: var(--line-soft); }
progress::-webkit-progress-value { background: var(--accent); border-radius: 4px; }
progress::-moz-progress-bar { background: var(--accent); border-radius: 4px; }
.status-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 24px; margin: 16px 0 0; font-size: 12px; }
.status-list > div { display: flex; justify-content: space-between; gap: 12px; }
.status-list dt { white-space: nowrap; color: var(--muted); }
.status-list dd { margin: 0; overflow-wrap: anywhere; text-align: right; }
@media (max-width: 560px) {
  .resource-cards, .capacity-list, .status-list { grid-template-columns: minmax(0, 1fr); }
  .resource-card { padding: 14px; }
  .metric-value { font-size: 22px; }
}
</style>
