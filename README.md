# Buddy-Wujie 5.0.3

[下载 Windows / macOS 安装包](https://github.com/FUYUNWUJIE/Buddy-Wujie/releases/latest) · [自动构建记录](https://github.com/FUYUNWUJIE/Buddy-Wujie/actions/workflows/windows.yml)

[安装教程与首次打开说明](docs/install.md) · Windows x64、Apple 芯片和 Intel Mac 分别提供独立安装包。

Buddy-Wujie 是基于 Tauri 2、Rust、React 和 TypeScript 的本地多账号工作台。支持账号管理、关联会话、积分和 Token 统计、账号推荐及悬浮助手。功能范围与使用限制见 [预览版说明](docs/5.0-preview.md)。

## 让 AI 助手安装

> 请仅从 https://github.com/FUYUNWUJIE/Buddy-Wujie/releases/latest 下载 Buddy-Wujie。识别当前系统和芯片，选择对应的 Windows x64 EXE 或 macOS DMG，核对 SHA256SUMS.txt 后再安装。不要安装其他同名项目，不要关闭系统安全保护。找不到匹配的安装包就停止。

## 本地开发

安装 Node.js、Rust 以及 Tauri 2 的平台依赖。Windows 需要 WebView2 Runtime 和对应的 C++ 构建工具链。

~~~sh
npm ci
npm run dev:demo
~~~

演示模式使用虚构数据。在项目根目录执行 npm run tauri dev 可启动真实客户端。请先备份自己的数据，避免用真实账号进行破坏性测试。

## 检查与构建

~~~sh
npx tsc --noEmit
npx vitest run
cargo test -p wb-switch-core
npm run tauri build -- --bundles nsis
~~~

源码只含更新公钥。普通本地构建不签名，不应作为正式更新包分发。请勿提交个人凭据、账号数据或本地运行记录。

## 桌面助手

左下角的机器人按钮用于显示或隐藏助手，默认名为「小布」。拖动脑袋可调整位置。点击脑袋会显示全部账号的剩余积分合计，2 秒后恢复表情，再次点击会重新计时。点击名字或右键点击脑袋展开面板，点击铅笔可改名。

助手汇总国内版和国际版的有限积分，不限量账号单独计数。查询不全时仅显示已查小计，面板内可刷新。当前账号的剩余积分不高于总量的 20% 时，助手会亮起暖色光圈。

助手可显示 Buddy-Wujie 的复制、同步、切号等操作。WorkBuddy 运行时，助手只读当前账号近期会话的标题、状态和活动时间，不读取对话正文。仅有 active 标记的会话显示为近期活动。退出 Buddy-Wujie 或进入轻量模式时助手会一起关闭。

## 一键关联 WorkBuddy 会话

打开「关联会话 → WorkBuddy → 一键关联」，选择来源账号。默认勾选有本地正文的全部会话，可以展开任务、空间或文件夹调整范围。选择目标账号或勾选「全选账号」，点击「下一步」核对名单和副本数量，再点击「确认关联」。

- 目标账号可以查看完整会话，请先核对访问权限，特别是跨国内版和国际版复制时。
- 已有有效关联的副本直接复用。正文相同但未关联的会话会跳过，不强行合并。不会覆盖已有内容。
- 目标账号正在客户端中使用时，写入可能被阻止。处理提示后点「重试待处理项」，已成功的副本不会重复创建。
- 桌面版可选择「自动关联后续新增会话」。初次批量操作成功后生效，同一时间支持一条规则。在主窗口运行时约每分钟检查一次，轻量模式销毁窗口后暂停，重新打开后检查新增会话。可在同一弹窗内关闭。已有副本的后续变更仍需手动同步。

## 许可

项目沿用 MIT 许可，详见 [LICENSE](LICENSE)。保留 vendor-patched/indexmap 下的第三方声明和构建补丁。

## 桌面端自动构建与发布

- 向 main 推送代码时运行前端、Rust 核心测试并构建 Windows x64 和两种架构的 macOS 安装包，临时构建保留 7 天。拉取请求仅运行测试。
- 发布前同步修改 package.json、package-lock.json、三个 Rust 包的版本、Cargo.lock 和 src-tauri/tauri.conf.json。确认主分支测试通过，再为对应提交推送 v主版本.次版本.修订号 格式的标签。
- 仅本仓库的版本标签推送触发发布。测试与构建通过后，发布任务使用 GitHub Actions Secret TAURI_SIGNING_PRIVATE_KEY 签名，校验通过后上传安装包、Mac 更新归档、签名、SHA256SUMS.txt 和 latest.json。加密私钥还需要 TAURI_SIGNING_PRIVATE_KEY_PASSWORD。
- 分叉项目需要替换更新源和公钥，并调整发布任务中的仓库限制。请勿提交签名私钥。
