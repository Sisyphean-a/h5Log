import { expect, it, vi } from "vitest";
import { createReadingPreferences } from "../src/web/reading-preferences.js";

function storage() {
  return {
    loadDetailWidth: vi.fn<() => Promise<number | undefined>>().mockResolvedValue(undefined),
    saveDetailWidth: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    loadPageUrlParsing: vi.fn<() => Promise<boolean | undefined>>().mockResolvedValue(undefined),
    savePageUrlParsing: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
  };
}

it("迟到恢复不覆盖手动宽度或 URL 开关，保存失败保留本次设置并报告", async () => {
  const history = storage();
  let resolveWidth!: (value: number) => void;
  let resolveParsing!: (value: boolean) => void;
  history.loadDetailWidth.mockReturnValue(new Promise((resolve) => { resolveWidth = resolve; }));
  history.loadPageUrlParsing.mockReturnValue(new Promise((resolve) => { resolveParsing = resolve; }));
  history.saveDetailWidth.mockRejectedValue(new Error("偏好写入失败"));
  history.savePageUrlParsing.mockRejectedValue(new Error("开关写入失败"));
  const onNotice = vi.fn();
  const preferences = createReadingPreferences({ history, onNotice });
  const restoring = preferences.restore();
  preferences.setDetailWidth(640);
  await preferences.saveDetailWidth();
  await preferences.setPageUrlParsing(false);
  resolveWidth(800);
  resolveParsing(true);
  await restoring;
  expect(preferences.state).toEqual({ detailWidth: 640, parsePageUrl: false });
  expect(history.saveDetailWidth).toHaveBeenCalledWith(640);
  expect(history.savePageUrlParsing).toHaveBeenCalledWith(false);
  expect(onNotice).toHaveBeenCalledWith(expect.stringMatching(/保存详情宽度.*偏好写入失败/));
  expect(onNotice).toHaveBeenCalledWith(expect.stringMatching(/保存页面 URL 设置.*开关写入失败/));
});

it("拖动开始后尚未移动时，也不接受迟到宽度；恢复本身不写入偏好", async () => {
  const history = storage();
  let resolveWidth!: (value: number) => void;
  history.loadDetailWidth.mockReturnValue(new Promise((resolve) => { resolveWidth = resolve; }));
  history.loadPageUrlParsing.mockResolvedValue(true);
  const preferences = createReadingPreferences({ history, onNotice: vi.fn() });
  const restoring = preferences.restore();
  preferences.setResizing(true);
  resolveWidth(800);
  await restoring;
  expect(preferences.state).toEqual({ detailWidth: undefined, parsePageUrl: true });
  expect(history.saveDetailWidth).not.toHaveBeenCalled();
  expect(history.savePageUrlParsing).not.toHaveBeenCalled();
});

it("一项偏好读取失败时仍恢复另一项，并报告原始错误", async () => {
  const history = storage();
  history.loadDetailWidth.mockRejectedValue(new Error("存储读取被阻止"));
  history.loadPageUrlParsing.mockResolvedValue(false);
  const onNotice = vi.fn();
  const preferences = createReadingPreferences({ history, onNotice });
  await preferences.restore();
  expect(preferences.state).toEqual({ detailWidth: undefined, parsePageUrl: false });
  expect(onNotice).toHaveBeenCalledWith(expect.stringMatching(/读取详情宽度.*存储读取被阻止/));
});

it("销毁后丢弃迟到恢复及存储失败提示", async () => {
  const history = storage();
  let rejectWidth!: (error: Error) => void;
  let resolveParsing!: (value: boolean) => void;
  let rejectSave!: (error: Error) => void;
  history.loadDetailWidth.mockReturnValue(new Promise((_resolve, reject) => { rejectWidth = reject; }));
  history.loadPageUrlParsing.mockReturnValue(new Promise((resolve) => { resolveParsing = resolve; }));
  history.saveDetailWidth.mockReturnValue(new Promise((_resolve, reject) => { rejectSave = reject; }));
  const onNotice = vi.fn();
  const preferences = createReadingPreferences({ history, onNotice });
  const restoring = preferences.restore();
  preferences.setDetailWidth(640);
  const saving = preferences.saveDetailWidth();
  preferences.dispose();
  rejectWidth(new Error("读取已结束"));
  resolveParsing(true);
  rejectSave(new Error("事务已中止"));
  await Promise.all([restoring, saving]);
  expect(preferences.state).toEqual({ detailWidth: 640, parsePageUrl: undefined });
  expect(onNotice).not.toHaveBeenCalled();
});

it("存储不可用时保留本次阅读设置，并明确说明无法保存", async () => {
  const onNotice = vi.fn();
  const preferences = createReadingPreferences({ history: undefined, onNotice });
  await preferences.restore();
  expect(onNotice).toHaveBeenCalledWith(expect.stringMatching(/IndexedDB.*宽度/));
  onNotice.mockClear();
  preferences.setDetailWidth(640);
  await preferences.saveDetailWidth();
  expect(onNotice).toHaveBeenCalledWith(expect.stringMatching(/IndexedDB.*宽度/));
  await preferences.setPageUrlParsing(true);
  expect(preferences.state).toEqual({ detailWidth: 640, parsePageUrl: true });
  expect(onNotice).toHaveBeenLastCalledWith(expect.stringMatching(/IndexedDB.*URL/));
});
