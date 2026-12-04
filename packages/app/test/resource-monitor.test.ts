import { afterEach, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { createResourceMonitor } from "../src/server/resource-monitor.js";
import { RESOURCE_HISTORY_LIMIT, RESOURCE_HISTORY_MS, RESOURCE_INTERVAL_MS } from "../src/service-status.js";

vi.mock("node:fs/promises", () => ({ readFile: vi.fn(async (path: string) => path === "/proc/stat"
  ? "cpu 100 0 50 800 50 0 0 0\n"
  : "MemTotal: 8192 kB\nMemAvailable: 4096 kB\n") }));
vi.mock("node:os", () => ({
  cpus: () => [{ times: { user: 100, nice: 0, sys: 50, idle: 850, irq: 0 } }],
  totalmem: () => 8192 * 1024,
  freemem: () => 4096 * 1024,
}));

let monitor: ReturnType<typeof createResourceMonitor> | undefined;
afterEach(() => {
  monitor?.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("无人查看也积累历史，重复读取不采样，窗口与点数有界且峰值不随窗口淘汰", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T00:00:00Z"));
  monitor = createResourceMonitor();
  expect(monitor.read().history).toEqual([]);
  monitor.start();
  await vi.advanceTimersByTimeAsync(0);
  const first = monitor.read();
  expect(first.history).toHaveLength(1);
  expect(first.history[0]!.hostCpu).toBeNull();
  expect(monitor.read()).toBe(first);
  expect(monitor.read().history).toHaveLength(1);

  await vi.advanceTimersByTimeAsync(RESOURCE_INTERVAL_MS * (RESOURCE_HISTORY_LIMIT + 4));
  const latest = monitor.read();
  expect(latest.history).toHaveLength(RESOURCE_HISTORY_LIMIT);
  expect(latest.history.every(point => point.sampledAt > latest.sampledAt! - RESOURCE_HISTORY_MS)).toBe(true);
  expect(latest.history.at(-1)!.sampledAt).toBe(latest.sampledAt);
  expect(latest.history[0]!.sampledAt).toBeGreaterThan(first.sampledAt!);
  expect(latest.processMemory.peak).toBeGreaterThanOrEqual(first.processMemory.peak!);
  expect(first.history).toHaveLength(1);

  vi.setSystemTime(Date.now() + RESOURCE_HISTORY_MS);
  await vi.advanceTimersByTimeAsync(RESOURCE_INTERVAL_MS);
  expect(monitor.read().history).toHaveLength(1);
  monitor.stop();
  const stopped = monitor.read();
  await vi.advanceTimersByTimeAsync(RESOURCE_INTERVAL_MS * 2);
  expect(monitor.read()).toBe(stopped);
});

it.runIf(process.platform === "linux")("采样失败保留缺口与峰值，不把不可用指标记为零", async () => {
  vi.useFakeTimers();
  monitor = createResourceMonitor();
  monitor.start();
  await vi.advanceTimersByTimeAsync(0);
  const peak = monitor.read().hostMemory.peak;
  vi.mocked(readFile).mockRejectedValueOnce(new Error("stat unavailable"));
  vi.mocked(readFile).mockRejectedValueOnce(new Error("meminfo unavailable"));
  await vi.advanceTimersByTimeAsync(RESOURCE_INTERVAL_MS);
  expect(monitor.read().history.at(-1)).toMatchObject({ hostCpu: null, hostMemory: null });
  expect(monitor.read().hostMemory).toMatchObject({ current: null, peak });
});
