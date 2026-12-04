// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { StoredLog } from "@h5-log/sdk";
import LogList from "../src/web/components/LogList.vue";

function httpLog(
  id: number,
  requestId: string,
  phase: "request" | "response",
): StoredLog {
  return {
    id,
    appId: "demo-h5",
    environment: "test",
    deviceId: "device-a",
    sessionId: "session-a",
    deviceName: "",
    userAgent: "WebView",
    pageUrl: "https://h5.test/home",
    eventId: `evt-${id}`,
    timestamp: 1700000000000 + id,
    receivedAt: 1700000000000 + id,
    level: "info",
    source: "http",
    args: [{ requestId, phase, method: "GET", url: "/api/health" }],
    clientKey: "device-a|demo-h5|test",
  };
}

it("选中网络日志时标记同一次请求的可见记录", async () => {
  const wrapper = mount(LogList, {
    props: {
      logs: [
        httpLog(1, "request-a", "request"),
        httpLog(2, "request-a", "response"),
        httpLog(3, "request-b", "request"),
      ],
      selectedId: 1,
    },
  });
  await flushPromises();

  expect(wrapper.find(".log-source").attributes("title")).toBe("接口 · 信息");
  expect(wrapper.find('[data-log-id="2"]').classes()).toContain("related");
  expect(wrapper.find('[data-log-id="3"]').classes()).not.toContain("related");
  expect(wrapper.find('[data-log-id="1"] .log-text').text()).toBe(
    "→ GET /api/health",
  );

  await wrapper.setProps({ selectedId: 2 });
  await flushPromises();
  expect(wrapper.find('[data-log-id="1"]').classes()).toContain("related");
});

it("同一设备的新采集只提示一次，交错上报不重复提示且不跨采集关联请求", async () => {
  const logs = [
    httpLog(1, "request-a", "request"),
    { ...httpLog(2, "request-a", "request"), sessionId: "session-b" },
    httpLog(3, "request-a", "response"),
    { ...httpLog(4, "request-a", "response"), sessionId: "session-b" },
  ];
  const raw = JSON.stringify(logs);
  const wrapper = mount(LogList, { props: { logs, selectedId: 1 } });
  expect(wrapper.findAll(".reporting-label").map((item) => item.text()))
    .toEqual(["开始上报", "重新开始上报"]);
  expect(wrapper.findAll(".reporting-marker").map((item) => item.attributes("data-reporting-log-id")))
    .toEqual(["1", "2"]);
  expect(wrapper.findAll(".log-row.related").map((item) => item.attributes("data-log-id")))
    .toEqual(["3"]);
  expect(wrapper.findAll(".log-row")).toHaveLength(4);
  expect(wrapper.find(".reporting-marker").attributes("title")).toContain("首条可见");
  expect(wrapper.text()).not.toContain("断开");
  expect(JSON.stringify(logs)).toBe(raw);

  await wrapper.setProps({ logs: logs.slice(2) });
  expect(wrapper.findAll(".reporting-marker").map((item) => item.attributes("data-reporting-log-id")))
    .toEqual(["3", "4"]);
  wrapper.unmount();
});

it("多设备分别识别开始上报，空列表不制造状态提示", async () => {
  const wrapper = mount(LogList, { props: {
    logs: [
      { ...httpLog(1, "request-a", "request"), deviceName: "设备 A" },
      { ...httpLog(2, "request-b", "request"), clientKey: "client-b", deviceId: "device-b", deviceName: "设备 B" },
      { ...httpLog(3, "request-c", "request"), sessionId: "session-b", deviceName: "设备 A" },
    ],
    selectedId: undefined,
  } });
  expect(wrapper.findAll(".reporting-label").map((item) => item.text()))
    .toEqual(["开始上报", "开始上报", "重新开始上报"]);
  expect(wrapper.findAll(".reporting-device").map((item) => item.text()))
    .toEqual(["设备 A · demo-h5/test", "设备 B · demo-h5/test", "设备 A · demo-h5/test"]);
  await wrapper.setProps({ logs: [] });
  expect(wrapper.findAll(".reporting-marker, .log-row")).toHaveLength(0);
  wrapper.unmount();
});

it("页面 URL 变化时分隔日志，筛选后边界跟随可见记录且不受接口 URL 影响", async () => {
  const logs = [
    httpLog(1, "request-a", "request"),
    { ...httpLog(2, "request-b", "request"), args: [{ phase: "request", method: "GET", url: "/api/other" }] },
    { ...httpLog(3, "request-c", "request"), pageUrl: "https://h5.test/detail" },
    { ...httpLog(4, "request-c", "response"), pageUrl: "https://h5.test/detail" },
    { ...httpLog(5, "request-d", "request"), pageUrl: "https://h5.test/detail?id=1" },
    { ...httpLog(6, "request-e", "request"), pageUrl: "https://h5.test/detail?id=1#info" },
  ];
  const wrapper = mount(LogList, { props: { logs, selectedId: 4 } });
  const pageEnds = () => wrapper.findAll(".log-row.page-end")
    .map((row) => row.attributes("data-log-id"));

  expect(pageEnds()).toEqual(["2", "4", "5"]);
  expect(wrapper.find('[data-log-id="4"]').classes()).toContain("selected");
  expect(wrapper.findAll(".log-row")).toHaveLength(logs.length);

  await wrapper.setProps({ logs: [logs[0]!, logs[3]!, logs[5]!] });
  expect(pageEnds()).toEqual(["1", "4"]);
  await wrapper.setProps({ logs: logs.slice(4) });
  expect(pageEnds()).toEqual(["5"]);
  await wrapper.setProps({ logs: [] });
  expect(pageEnds()).toEqual([]);
  wrapper.unmount();
});

it("页面边界不跨设备或采集比较，首次上报只显示已有提示", () => {
  const otherDevice = {
    clientKey: "client-b", deviceId: "device-b", pageUrl: "https://h5.test/other",
  };
  const wrapper = mount(LogList, { props: {
    logs: [
      httpLog(1, "request-a", "request"),
      { ...httpLog(2, "request-b", "request"), ...otherDevice },
      httpLog(3, "request-c", "request"),
      { ...httpLog(4, "request-d", "request"), sessionId: "session-b", pageUrl: "https://h5.test/detail" },
      httpLog(5, "request-e", "request"),
      { ...httpLog(6, "request-f", "request"), ...otherDevice },
      { ...httpLog(7, "request-g", "request"), pageUrl: "https://h5.test/detail" },
      { ...httpLog(8, "request-h", "request"), sessionId: "session-b", pageUrl: "https://h5.test/detail" },
      { ...httpLog(9, "request-i", "request"), ...otherDevice, sessionId: "session-b", pageUrl: "https://h5.test/new" },
    ],
    selectedId: undefined,
  } });

  expect(wrapper.findAll(".log-row.page-end").map((row) => row.attributes("data-log-id")))
    .toEqual(["6"]);
  expect(wrapper.findAll(".reporting-marker").map((item) => item.attributes("data-reporting-log-id")))
    .toEqual(["1", "2", "4", "9"]);
  wrapper.unmount();
});

it("仅挂载视窗附近日志，滚动不会重建采集边界，原始正文仍可选中和复制", async () => {
  const viewport = document.createElement("div");
  document.body.append(viewport);
  Object.defineProperty(viewport, "clientHeight", { value: 320 });
  const logs = Array.from({ length: 2000 }, (_, index) => ({
    ...httpLog(index + 1, `request-${index}`, "request"),
    source: "console" as const,
    sessionId: index >= 999 ? "session-b" : "session-a",
    pageUrl: index >= 1000 ? "https://h5.test/detail" : "https://h5.test/home",
    args: [`完整正文-${index + 1}-${"x".repeat(1000)}`],
  }));
  const wrapper = mount(LogList, { attachTo: viewport, props: { logs, selectedId: undefined, scrollElement: viewport } });
  try {
    await flushPromises();
    expect(wrapper.findAll(".log-row").length).toBeLessThan(40);
    expect(wrapper.get(".log-row").attributes("aria-setsize")).toBe("2000");
    viewport.scrollTop = 40000;
    viewport.dispatchEvent(new Event("scroll"));
    await flushPromises();
    expect(wrapper.findAll(".reporting-label").map((label) => label.text())).toEqual(["重新开始上报"]);
    expect(wrapper.get('[data-log-id="1000"]').classes()).toContain("page-end");
    viewport.scrollTop = Number.parseFloat((wrapper.element as HTMLElement).style.height) - 320;
    viewport.dispatchEvent(new Event("scroll"));
    await flushPromises();
    expect(wrapper.findAll(".log-row").length).toBeLessThan(40);
    expect(wrapper.find('[data-log-id="1"]').exists()).toBe(false);
    expect(wrapper.findAll(".reporting-marker")).toHaveLength(0);
    const last = wrapper.get('[data-log-id="2000"]');
    await last.trigger("click");
    await last.trigger("contextmenu");
    expect(wrapper.emitted("select")?.at(-1)).toEqual([2000]);
    expect((wrapper.emitted("contextmenu")?.at(-1)?.[0] as StoredLog).args).toEqual(logs[1999]!.args);
  } finally {
    wrapper.unmount();
    viewport.remove();
  }
});

it("跨出渲染窗口的淘汰仍能恢复阅读锚点，焦点行被回收时保留列表焦点", async () => {
  const viewport = document.createElement("div");
  document.body.append(viewport);
  Object.defineProperty(viewport, "clientHeight", { value: 320 });
  const logs = Array.from({ length: 2000 }, (_, index) => httpLog(index + 1, `request-${index}`, "request"));
  const wrapper = mount(LogList, { attachTo: viewport, props: { logs, selectedId: 1, scrollElement: viewport } });
  try {
    await flushPromises();
    (wrapper.get('[data-log-id="1"]').element as HTMLElement).focus();
    viewport.scrollTop = 40000;
    viewport.dispatchEvent(new Event("scroll"));
    await flushPromises();
    expect(document.activeElement).toBe(wrapper.element);
    const anchor = wrapper.vm.getReadingAnchor();
    expect(anchor).toBeDefined();
    await wrapper.setProps({ logs: [...logs.slice(50), ...Array.from({ length: 50 }, (_, index) => httpLog(2001 + index, `new-${index}`, "request"))] });
    wrapper.vm.restoreReadingAnchor(anchor!);
    await flushPromises();
    expect(wrapper.vm.getReadingAnchor()).toEqual(anchor);
    expect(viewport.scrollTop).toBe(38000);
    expect(wrapper.find(`[data-log-id="${anchor!.id}"]`).exists()).toBe(true);
  } finally {
    wrapper.unmount();
    viewport.remove();
  }
});

it("Tab 可以进入尚未挂载的下一条日志，关联线仍连接窗口外的同次请求", async () => {
  const viewport = document.createElement("div");
  document.body.append(viewport);
  Object.defineProperty(viewport, "clientHeight", { value: 320 });
  const logs = Array.from({ length: 2000 }, (_, index) => httpLog(index + 1, index === 0 || index === 1999 ? "shared" : `request-${index}`, index === 1999 ? "response" : "request"));
  const wrapper = mount(LogList, { attachTo: viewport, props: { logs, selectedId: 1, scrollElement: viewport } });
  try {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top: 0, bottom: 40, left: 20, right: 800, width: 780, height: 40, x: 20, y: 0, toJSON() {} });
    await flushPromises();
    const rows = wrapper.findAll(".log-row");
    const last = rows.at(-1)!;
    const nextId = Number(last.attributes("data-log-id")) + 1;
    await last.trigger("keydown", { key: "Tab" });
    await flushPromises();
    expect((document.activeElement as HTMLElement).dataset.logId).toBe(String(nextId));
    viewport.scrollTop = Number.parseFloat((wrapper.element as HTMLElement).style.height) - 320;
    viewport.dispatchEvent(new Event("scroll"));
    await flushPromises();
    expect(wrapper.get('[data-log-id="2000"]').classes()).toContain("related");
    expect(wrapper.find('[data-log-id="1"]').exists()).toBe(false);
    expect(wrapper.findAll(".log-links path")).toHaveLength(1);
  } finally {
    vi.restoreAllMocks();
    wrapper.unmount();
    viewport.remove();
  }
});

it("选中普通日志时不显示关联线", () => {
  const wrapper = mount(LogList, {
    props: {
      logs: [
        {
          ...httpLog(4, "request-c", "request"),
          source: "console",
          args: ["普通日志"],
        },
      ],
      selectedId: 4,
    },
  });

  expect(wrapper.findAll(".log-row.related")).toHaveLength(0);
  expect(wrapper.find(".log-links").exists()).toBe(false);
});
