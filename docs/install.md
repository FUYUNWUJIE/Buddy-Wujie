## 下载安装

请在下方 Assets 中按电脑型号选择一个安装包。Mac 可从苹果菜单的「关于本机」查看芯片或处理器。

| 电脑 | 下载文件的结尾 | 安装方式 |
| --- | --- | --- |
| Windows x64 | `_x64-setup.exe` | 退出 BuddySwitch，双击安装 |
| Mac，Apple 芯片（M 系列） | `_arm64.dmg` | 打开磁盘映像，拖入 Applications |
| Mac，Intel 处理器 | `_x86_64.dmg` | 打开磁盘映像，拖入 Applications |

Mac 安装完成后，请从「应用程序」打开 BuddySwitch。应用采用 Ad-Hoc 签名，未经 Apple 公证。若系统无法验证开发者，请先确认下载来自本仓库并核对 SHA256SUMS.txt。信任该版本后，可在首次尝试打开后前往「系统设置 → 隐私与安全性」，使用「仍要打开」。若系统报告恶意软件或文件损坏，请停止安装。无需关闭系统安全保护。详见 [Apple 说明](https://support.apple.com/zh-cn/102445)。

Windows 安装包未使用 Authenticode 证书，可能显示未知发布者。首次使用或从 5.0.0 升级请手动安装。建议更新前备份本地账号数据。

应用会自动检查更新，确认后再安装。更新包使用独立的签名验证。首次安装不用下载 .app.tar.gz、.sig 或 latest.json。
