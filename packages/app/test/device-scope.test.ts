import { expect, it } from "vitest";
import { deviceChoices, type DeviceClient } from "../src/device-scope.js";

function client(key: string, model: string, name: string): DeviceClient {
  return {
    key, deviceId: key, deviceModel: model, deviceName: name,
    appId: "18", environment: "test", sessionId: "session", userAgent: "",
    lastSeen: 100, logCount: 1, errorCount: 0,
  };
}

it("只合并原始型号相同的身份，不猜编号后缀，不合并无型号客户端或改写目录", () => {
  const clients = [
    client("a", "MODEL-1", "MODEL-1-1"),
    client("b", "MODEL-1", "MODEL-1-2"),
    client("c", "MODEL-1-1", "MODEL-1-1"),
    client("d", "", ""), client("e", "", ""),
  ];
  const merged = deviceChoices(clients, true);
  expect(merged.map(group => group.memberKeys)).toEqual([["a", "b"], ["c"], ["d"], ["e"]]);
  expect(merged[0]!.client).toMatchObject({ deviceName: "MODEL-1", logCount: 2 });
  expect(clients[0]).toMatchObject({ deviceName: "MODEL-1-1", logCount: 1 });
  expect(deviceChoices(clients, false).map(group => group.memberKeys)).toEqual([["a"], ["b"], ["c"], ["d"], ["e"]]);
});
