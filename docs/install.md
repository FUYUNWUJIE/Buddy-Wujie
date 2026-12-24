## 安装 Buddy-Wujie

请认准 [FUYUNWUJIE/Buddy-Wujie](https://github.com/FUYUNWUJIE/Buddy-Wujie)。首次安装只需下载一个文件，不需要下载源码或签名文件。

| 电脑 | 选择的文件 | 怎么安装 |
| --- | --- | --- |
| Windows 10 / 11 x64 | 以 `_x64-setup.exe` 结尾 | 双击运行安装程序 |
| Mac，Apple 芯片（M 系列） | 以 `_arm64.dmg` 结尾 | 打开镜像，将 Buddy-Wujie 拖入 Applications |
| Mac，Intel 处理器 | 以 `_x86_64.dmg` 结尾 | 打开镜像，将 Buddy-Wujie 拖入 Applications |

在 Mac 的苹果菜单中选择「关于本机」查看芯片类型。请从「应用程序」启动安装后的应用。

### 旧版用户

5.0.3 起使用新名称和应用标识。升级前请备份 `~/.wb-switch`，完全退出旧版（包括托盘进程），再安装并启动 Buddy-Wujie。账号和会话仍使用原数据目录，界面偏好、自动关联、系统权限与开机自启可能需要重新设置。请勿同时运行两个版本。如果旧版入口仍在，请确认新版本运行正常后再自行清理旧版，保留账号数据。

### 签名和更新

Mac 应用采用 Ad-Hoc 签名，未经 Apple 公证。如果系统无法验证开发者，请确认安装包来自本仓库并核对 SHA256SUMS.txt。信任该版本后，可在首次尝试打开后前往「系统设置 → 隐私与安全性」，使用「仍要打开」。若系统报告恶意软件或文件损坏，请停止安装。无需关闭系统安全保护。详见 [Apple 说明](https://support.apple.com/zh-cn/102445)。

Windows 安装包未使用 Authenticode 证书，可能显示未知发布者。应用会自动检查更新，确认后再安装。更新包由客户端使用内置公钥验证。
