import { shallowReactive, shallowReadonly } from "vue";
import type { LocalHistory } from "./history.js";

interface ReadingPreferences {
  detailWidth: number | undefined;
  parsePageUrl: boolean | undefined;
}

type PreferenceStorage = Pick<LocalHistory,
  "loadDetailWidth" | "saveDetailWidth" | "loadPageUrlParsing" | "savePageUrlParsing"
>;

export function createReadingPreferences(options: {
  history: PreferenceStorage | undefined;
  onNotice: (message: string) => void;
}) {
  const state = shallowReactive<ReadingPreferences>({ detailWidth: undefined, parsePageUrl: undefined });
  const history = options.history;
  let resizing = false;
  let restored = false;
  let disposed = false;

  function report(message: string): void {
    if (!disposed) options.onNotice(message);
  }

  async function restoreValue<K extends keyof ReadingPreferences>(
    key: K,
    read: () => Promise<ReadingPreferences[K]>,
    label: string,
  ): Promise<void> {
    try {
      const value = await read();
      // Rule: 迟到的读取不能覆盖手动设置，拖拽进行中也不采用旧宽度。
      if (!disposed && state[key] === undefined && !(key === "detailWidth" && resizing)) state[key] = value;
    } catch (error) {
      report(`读取${label}失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async function save(write: () => Promise<void>, label: string): Promise<void> {
    try {
      await write();
    } catch (error) {
      report(`保存${label}失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return {
    state: shallowReadonly(state),
    async restore(): Promise<void> {
      if (restored || disposed) return;
      restored = true;
      if (!history) {
        report("浏览器不支持 IndexedDB，详情宽度无法保存");
        return;
      }
      await Promise.all([
        restoreValue("detailWidth", () => history.loadDetailWidth(), "详情宽度"),
        restoreValue("parsePageUrl", () => history.loadPageUrlParsing(), "页面 URL 设置"),
      ]);
    },
    setResizing(value: boolean): void {
      resizing = value;
    },
    setDetailWidth(width: number): void {
      state.detailWidth = width;
    },
    async saveDetailWidth(): Promise<void> {
      const width = state.detailWidth;
      if (width === undefined) return;
      if (!history) {
        report("浏览器不支持 IndexedDB，详情宽度无法保存");
        return;
      }
      await save(() => history.saveDetailWidth(width), "详情宽度");
    },
    async setPageUrlParsing(enabled: boolean): Promise<void> {
      state.parsePageUrl = enabled;
      if (!history) {
        report("浏览器不支持 IndexedDB，URL 解析设置仅在本次打开期间生效");
        return;
      }
      await save(() => history.savePageUrlParsing(enabled), "页面 URL 设置");
    },
    dispose(): void {
      disposed = true;
    },
  };
}
