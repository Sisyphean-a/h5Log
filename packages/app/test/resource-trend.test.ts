// @vitest-environment jsdom
import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import ResourceTrend from "../src/web/components/ResourceTrend.vue";
import type { ResourceSample } from "../src/service-status.js";

it("键盘可查看首尾和缺失采样，不把采样失败显示为零", async () => {
  const history: ResourceSample[] = [1, null, 2].map((value, index) => ({
    sampledAt: 1_700_000_000_000 + index * 10_000,
    hostCpu: value, hostMemory: null, processCpu: null, processMemory: null,
  }));
  const wrapper = mount(ResourceTrend, { props: {
    label: "宿主机 CPU", history, metric: "hostCpu",
    format: (value: number | null) => value === null ? "—" : `${value}%`,
  } });
  try {
    const chart = wrapper.get('[role="img"]');
    await chart.trigger("focus");
    expect(wrapper.get('[aria-live="polite"]').text()).toContain("· 2%");
    await chart.trigger("keydown", { key: "ArrowLeft" });
    expect(wrapper.get('[aria-live="polite"]').text()).toContain("· —");
    await chart.trigger("keydown", { key: "Home" });
    await chart.trigger("keydown", { key: "ArrowLeft" });
    expect(wrapper.get('[aria-live="polite"]').text()).toContain("· 1%");
    await chart.trigger("keydown", { key: "End" });
    await chart.trigger("keydown", { key: "ArrowRight" });
    expect(wrapper.get('[aria-live="polite"]').text()).toContain("· 2%");
  } finally {
    wrapper.unmount();
  }
});
