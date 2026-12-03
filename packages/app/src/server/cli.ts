import { fileURLToPath } from "node:url";
import { createLogServer, LogStore } from "./index.js";

function positiveNumber(name: string, fallback: number): number {
  const value = process.env[name];
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0)
    throw new Error(`${name} 必须是正整数`);
  return parsed;
}

const port = positiveNumber("PORT", 3000);
if (port > 65535) throw new Error("PORT 超出端口范围");
const host = process.env.HOST ?? "127.0.0.1";
const { server, close } = createLogServer({
  // 页面由后续构建生成，目录在运行时相对服务端产物解析。
  webRoot: fileURLToPath(new URL(/* @vite-ignore */ "../web/", import.meta.url)),
  store: new LogStore({
    maxLogs: positiveNumber("MAX_LOGS", 8000),
    maxBytes: positiveNumber("MAX_MEMORY_MB", 16) * 1024 * 1024,
    retentionHours: positiveNumber("RETENTION_HOURS", 12),
  }),
  allowedOrigins: (process.env.ALLOWED_ORIGINS ?? "*")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
});
server.on("error", (error) => {
  console.error("[h5-log]", error);
  process.exitCode = 1;
});
server.listen(port, host, () => console.info(`H5 Log: http://${host}:${port}`));
let stopping = false;
function stop(): void {
  if (stopping) return;
  stopping = true;
  if (!server.listening) {
    process.exit(0);
    return;
  }
  void close().then(
    () => process.exit(0),
    (error) => {
      console.error("[h5-log] 关闭失败", error);
      process.exit(1);
    },
  );
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
