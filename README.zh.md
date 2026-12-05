# dsh-auto-backup

[English](README.md) · [简体中文](README.zh.md)

一个把 DeepSeek Harness 用户数据（默认 `~/.dsh`）打包成 zip、可还原、并可定时自动备份的 DSH Web 界面插件。

全部运行在 DSH 内部：没有运行时依赖，没有构建步骤，产出的就是普通 `.zip` 文件，任何解压工具都能打开。

## 功能

- **立即备份** —— 左下角「备份」按钮弹出窗口，可指定保存位置和时间戳文件名，完成后显示压缩包的绝对路径。
- **还原** —— 设置 →「备份与还原」→「还原」：选择本插件生成的压缩包，先自动把当前数据另存一份，再写回压缩包内容。
- **自动备份** —— 在同一设置页开启，可设置间隔（1–43200 分钟）、保留份数和保存路径；每次运行后按上限清理旧的自动备份。
- **完成提示** —— 每次自动备份结束后，由 Host 通过事件流推送到所有打开的页面，在顶部弹出「自动备份成功」提示。
- 中英文双语界面，配色跟随主题 token。

## 备份包含什么

Harness 用户目录下的全部内容——会话记录、项目与投影、设置、凭据、附件、工作区注册表、各配置档的插件配置——以下除外：

| 排除项 | 原因 |
| --- | --- |
| `dsh-runtimes/` | 下载的语言运行时：体积大且可重装 |
| 备份目录本身 | 压缩包自身 |
| 任意 `node_modules` | 已安装插件属于代码而非数据 |
| `insider-browser/profile` 下可再生的浏览器缓存（HTTP / 代码 / GPU 缓存、Service Worker 缓存、下载的优化模型、崩溃报告） | 可再生；Cookie、登录态、偏好和 localStorage 仍会备份 |

工作区文件从不包含在内——它们位于 Harness 用户目录之外。

每个压缩包内含 `dsh-backup.json` 清单，记录格式版本、创建时间和来源目录。无法读取的文件（比如被运行中进程占用的日志）会被跳过并在结果中列出，而不会让整次备份失败。

## 安装

需要带 Web 应用包的 DSH（`dsh web`），以及 `dsh plugin` 使用的 `pnpm`。

从 GitHub 安装：

```sh
dsh plugin --profile web add github:qwunros/dsh-auto-backup
```

从本地目录安装：

```sh
dsh plugin --profile web add ./dsh-auto-backup
```

也可以走界面：设置 →「插件」→ 添加插件，填入 `https://github.com/qwunros/dsh-auto-backup`。

装好后重启 `dsh web`，新 bundle 会被组合进 Web 界面。

卸载：

```sh
dsh plugin --profile web remove @local/dsh-data-backup
```

## 使用

### 手动备份

点击左下角「备份」。窗口会预填 `~/.dsh/backups` 和时间戳文件名，两者都可修改，「选择位置」会打开系统目录选择器。点「开始备份」写入压缩包并显示完整路径。

### 还原

设置 →「备份与还原」→「还原」：

1. 选择本插件生成的 `.zip`。
2. 点「开始还原」：先把当前数据另存为 `<备份目录>/dsh-backup-before-restore-<时间>.zip`，再写回压缩包内容。
3. 页面显示写入了多少文件，以及还原前备份的位置。

还原是合并式的：压缩包里的每个文件都会写入，压缩包覆盖到的目录中多余的旧文件会被清理；已安装插件（`node_modules`）和压缩包未涉及的顶层数据保持原样，因此不会破坏正在运行的安装。还原完成后建议重启 DSH，让所有服务重新加载数据。

### 自动备份

设置 →「备份与还原」→「自动备份」：

- **启用自动备份** —— 开启定时任务。
- **备份间隔** —— 单位分钟，1 到 43200。启动时如果最新的自动备份已超过间隔，会在约一分钟后补跑一次。
- **保留份数** —— 每次运行后删除超出的旧自动备份；手动备份和还原前备份永不删除。
- **备份保存路径** —— 留空表示 `<用户目录>/backups`。

每次成功后页面顶部提示「自动备份成功」；失败会提示失败原因。

## 安全说明

压缩包内含 `.credentials.yaml`，也就是模型 API Key、会话密钥和浏览器 Cookie。请把备份当作机密：不要放在共享盘上，也不要提交到仓库——本仓库的 `.gitignore` 已排除 `*.zip` 和 `backups/`。

插件的路由挂在 DSH 自己的 Connection 服务下的 `/api/dsh-data-backup`，沿用 Web 界面的鉴权，不额外监听端口。

## 实现方式

| 半部 | 文件 | 职责 |
| --- | --- | --- |
| Host | `index.js`、`lib/` | 注册 `/api/dsh-data-backup/{state,config,run,restore,events}` 路由，管理设置文件、定时器、保留策略和 NDJSON 事件流 |
| Client | `client.js` | 渲染左下角按钮、备份窗口、设置页和 Toast；用 `fetch`/`XMLHttpRequest` 访问 Host，不导入 Host 代码 |

zip 格式在 `lib/zip.js` 中基于 `node:zlib` 自行实现（deflate、CRC-32、数据描述符、UTF-8 文件名），所以整个插件没有任何依赖树。

Host 半部只导入 `node:` 内置模块是刻意的：配置档插件的模块解析无法稳定拿到运行中安装的 `@deepseek-ai/*`，所需信息一律从 Cordis 上下文和文件系统获取。

设置保存在 `<用户目录>/dsh-data-backup.json`，安装过程不改动 DSH 自身。

## 仓库结构

```
.
├── index.js            Host 半部：路由、设置、调度、事件流
├── client.js           Web 半部：插槽、窗口、设置页、Toast、样式
├── lib/
│   ├── backup.js       收集、打包、还原、保留策略、配置校验
│   └── zip.js          零依赖 zip 读写
├── locale/             zh / en 词典与插件元信息
├── docs/DETAIL.md      插件详情页展示的行为与限制
├── cordis.patch.yml    插入插件行的 bundle patch
├── icon.svg            插件图标
└── test/               Host 与压缩包测试，直接用 Node 运行
```

## 开发

无需安装依赖，插件只用 Node 内置模块。

```sh
npm test
```

也可以直接运行：

```sh
node test/backup.test.mjs   # zip 往返、排除规则、还原、保留策略、配置
node test/host.test.mjs     # 路由、设置、手动备份、还原、事件流
```

在 `dsh web` 运行时试本地改动：重启它，或在设置 →「插件」里切换本插件的开关——后者会重新组合 bundle 并加载新的模块实例。

## 限制

- 压缩包须小于 4 GiB 且条目少于 65535：写入端未实现 ZIP64。
- 还原对运行中进程已缓存的数据不生效，需重启 DSH 才会完整重载；被进程占用的文件可能写入失败，会在结果中列出。
- 目录选择器需要浏览器支持系统选择器；也可以直接手动输入路径。
- 已在 DSH 0.2.2-rc.5 上验证。

## 许可

MIT © Cozylime
