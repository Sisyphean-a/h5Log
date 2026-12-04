import type { LogClient } from "@h5-log/sdk";
import type { LogFilter } from "./log-filter.js";

/** Rule: 原始型号是工作台目录的附加信息，不修改 SDK 上报身份，也不从显示名称截取编号。 */
export type DeviceClient = LogClient & { deviceModel?: string };
export type DeviceScope = Required<Pick<LogFilter, "appId" | "environment" | "clientKey" | "deviceModel">>;
export interface DeviceChoice {
  key: string;
  client: LogClient;
  memberKeys: string[];
  scope: DeviceScope;
}

export function deviceScopeKey(scope: Pick<LogFilter, "appId" | "environment" | "clientKey" | "deviceModel">): string {
  return scope.deviceModel ? JSON.stringify(["model", scope.appId, scope.environment, scope.deviceModel]) : scope.clientKey ?? "";
}

export function deviceChoices(clients: readonly DeviceClient[], merge: boolean): DeviceChoice[] {
  const groups = new Map<string, DeviceChoice>();
  for (const client of clients) {
    const model = merge && client.deviceModel?.trim() ? client.deviceModel : "";
    const scope: DeviceScope = model
      ? { appId: client.appId, environment: client.environment, clientKey: "", deviceModel: model }
      : { appId: "", environment: "", clientKey: client.key, deviceModel: "" };
    const key = deviceScopeKey(scope);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, {
        key, scope, memberKeys: [client.key],
        client: { ...client, deviceName: model || client.deviceName },
      });
    } else {
      group.memberKeys.push(client.key);
      group.client.lastSeen = Math.max(group.client.lastSeen, client.lastSeen);
      group.client.logCount += client.logCount;
      group.client.errorCount += client.errorCount;
    }
  }
  return [...groups.values()].sort((a, b) => b.client.lastSeen - a.client.lastSeen);
}
