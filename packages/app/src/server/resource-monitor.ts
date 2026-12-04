import { readFile } from "node:fs/promises";
import { cpus, freemem, totalmem } from "node:os";
import { RESOURCE_HISTORY_LIMIT, RESOURCE_HISTORY_MS, RESOURCE_INTERVAL_MS, type ResourceMetric, type ResourceSnapshot } from "../service-status.js";

type CpuTimes = { total: number; idle: number };
type Memory = { total: number; used: number };

async function hostCpuTimes(): Promise<CpuTimes | null> {
  if (process.platform === "linux") {
    const stat = await readFile("/proc/stat", "utf8");
    const fields = stat.slice(0, stat.indexOf("\n")).trim().split(/\s+/);
    if (fields[0] !== "cpu") return null;
    // Rule: guest 时间已包含在 user/nice 中；iowait 不算 CPU 忙碌。
    const times = fields.slice(1, 9).map(Number);
    if (times.length < 4 || times.some((time) => !Number.isFinite(time) || time < 0)) return null;
    return { total: times.reduce((sum, time) => sum + time, 0), idle: times[3]! + (times[4] ?? 0) };
  }
  return cpus().reduce<CpuTimes>((sum, { times }) => ({
    total: sum.total + times.user + times.nice + times.sys + times.idle + times.irq,
    idle: sum.idle + times.idle,
  }), { total: 0, idle: 0 });
}

async function hostMemory(): Promise<Memory | null> {
  if (process.platform !== "linux") {
    const total = totalmem();
    return { total, used: total - freemem() };
  }
  const info = await readFile("/proc/meminfo", "utf8");
  const total = Number(/^MemTotal:\s+(\d+) kB/m.exec(info)?.[1]) * 1024;
  const available = Number(/^MemAvailable:\s+(\d+) kB/m.exec(info)?.[1]) * 1024;
  return total > 0 && available >= 0 && available <= total ? { total, used: total - available } : null;
}

function track(previous: ResourceMetric, current: number | null): ResourceMetric {
  return { current, peak: current === null ? previous.peak : Math.max(previous.peak ?? current, current) };
}

function hostCpuPercent(previous: CpuTimes | null, current: CpuTimes | null): number | null {
  if (!previous || !current) return null;
  const elapsed = current.total - previous.total;
  const busy = elapsed - (current.idle - previous.idle);
  return elapsed > 0 && busy >= 0 && busy <= elapsed ? 100 * busy / elapsed : null;
}

export function createResourceMonitor() {
  const empty = { current: null, peak: null };
  let snapshot: ResourceSnapshot = {
    sampledAt: null,
    history: [],
    hostCpu: empty,
    hostMemory: { ...empty, total: null },
    processCpu: empty,
    processMemory: empty,
  };
  let previous: { host: CpuTimes | null; cpu: NodeJS.CpuUsage; time: number } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  async function sample(): Promise<void> {
    const [host, memory] = await Promise.allSettled([hostCpuTimes(), hostMemory()]);
    if (stopped) return;
    const hostTimes = host.status === "fulfilled" ? host.value : null;
    const memoryUsage = memory.status === "fulfilled" ? memory.value : null;
    const cpu = process.cpuUsage();
    const time = performance.now();
    const cpuPercent = previous
      ? (cpu.user + cpu.system - previous.cpu.user - previous.cpu.system) / (time - previous.time) / 10
      : null;
    const sampledAt = Date.now();
    const point = {
      sampledAt,
      hostCpu: hostCpuPercent(previous?.host ?? null, hostTimes),
      hostMemory: memoryUsage?.used ?? null,
      processCpu: cpuPercent,
      processMemory: process.memoryUsage.rss(),
    };
    // Rule: 历史只保留最近十分钟且最多六十点；读取不采样，查看者共享同一份缓存。
    const history = [...snapshot.history.filter((entry) => entry.sampledAt > sampledAt - RESOURCE_HISTORY_MS), point]
      .slice(-RESOURCE_HISTORY_LIMIT);
    snapshot = {
      sampledAt,
      history,
      hostCpu: track(snapshot.hostCpu, point.hostCpu),
      hostMemory: { ...track(snapshot.hostMemory, point.hostMemory), total: memoryUsage?.total ?? null },
      processCpu: track(snapshot.processCpu, point.processCpu),
      processMemory: track(snapshot.processMemory, point.processMemory),
    };
    previous = { host: hostTimes, cpu, time };
    timer = setTimeout(() => void sample(), RESOURCE_INTERVAL_MS).unref();
  }

  return {
    start: () => { if (!stopped) void sample(); },
    read: () => snapshot,
    stop: () => { stopped = true; clearTimeout(timer); },
  };
}
