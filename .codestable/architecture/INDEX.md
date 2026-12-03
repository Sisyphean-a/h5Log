# H5 Log 架构入口

## Workspace

npm workspaces，只有两个包：可独立分发的 SDK，以及同时包含日志服务与工作台的 app。Node.js 日志服务托管构建后的 Web 页面；手机以 HTTPS 批量上传，工作台以 SSE 接收更新。部署说明由根 README.md 维护。

| 范围                           | 职责与入口                                                                          | 领域                   |
| ------------------------------ | ----------------------------------------------------------------------------------- | ---------------------- |
| [package:sdk](packages/sdk.md) | H5 采集、独立上传与 Axios adapter；packages/sdk/src/index.ts、axios.ts、types.ts    | context:remote-logging |
| [package:app](packages/app.md) | HTTP、SSE、内存记录与工作台页面；packages/app/src/server/index.ts、src/web/main.ts | context:remote-logging |

构建依赖由根 package-lock.json 固定。根 package.json 对 js-beautify 的 editorconfig、glob 使用定向 overrides，因为上游依赖范围仍包含已知漏洞版本；升级测试工具时需重新核对这些覆盖是否必要。allowScripts 仅批准固定版本的 esbuild 安装脚本，升级 esbuild 时同步复核授权；Docker 构建读取根 .npmrc，不关闭依赖审计或构建检查。

Docker 内部构建参数 PUBLIC_ACCESS_CODE 由 Compose 从 VITE_ACCESS_KEY 映射，承载[应用](packages/app.md)既有的前端弱门禁访问码，而非服务端机密；宿主机需要安装 Docker Buildx。

稳定规则从 [requirements/CONTEXT.md](../requirements/CONTEXT.md) 按范围加载，设计取舍的来源见 [history/2026-11.md](../history/2026-11.md)。

代码锚点：根 package.json、packages/*/package.json、scripts/dev.mjs。
