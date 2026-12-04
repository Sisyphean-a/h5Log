import type { ServiceStatus } from "@h5-log/sdk";

export const RESOURCE_INTERVAL_MS = 10_000;
export const RESOURCE_HISTORY_MS = 10 * 60_000;
export const RESOURCE_HISTORY_LIMIT = RESOURCE_HISTORY_MS / RESOURCE_INTERVAL_MS;

export interface ResourceSample {
  sampledAt: number;
  hostCpu: number | null;
  hostMemory: number | null;
  processCpu: number | null;
  processMemory: number | null;
}

export interface ResourceMetric {
  current: number | null;
  peak: number | null;
}

export interface ResourceSnapshot {
  sampledAt: number | null;
  history: ResourceSample[];
  hostCpu: ResourceMetric;
  hostMemory: ResourceMetric & { total: number | null };
  processCpu: ResourceMetric;
  processMemory: ResourceMetric;
}

export interface WorkbenchServiceStatus extends ServiceStatus {
  resources: ResourceSnapshot;
}
