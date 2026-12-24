// GNU 工具链（x86_64-pc-windows-gnu）打包前适配，供 tauri build 的
// `beforeBundleCommand` 调用（在 cargo build 之后、bundling 之前执行）。
//
// 本机没有 MSVC，Rust 走 rustup GNU 工具链，产物有两个与 Tauri CLI 默认
// 假设（Windows = msvc）不兼容的地方，若不处理则 NSIS 打包失败或产物跑不起来：
//
//   1. 主程序导入表：GNU 链接的 exe 会直接导入
//      `api-ms-win-core-winrt(-error)-l1-1-0.dll`，而这两个 API set 在目标 Windows
//      上没有实体 DLL 文件，GNU 的加载器无法像 MSVC 那样虚拟解析，启动即报缺失。
//      → 把导入名等长替换为 `combase.dll`（这些 WinRT 函数实际由 combase 导出）。
//
//   2. WebView2Loader.dll：MSVC 构建时由 tauri-build 自动带进安装包，GNU 产物
//      不会，启动会报「找不到 WebView2Loader.dll」。→ 从 webview2-com-sys 的
//      out 目录复制到固定位置 src-tauri/resources/，再由 bundle.resources 打包
//      到安装目录根（与主 exe 同目录）。
//
// 脚本幂等：已修补过的 exe / 已就位的 DLL 不会重复改动，
// 因此重复执行 `tauri build` 安全。非 Windows 平台直接跳过。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 仅本机 GNU 工具链构建需要修补。GitHub Actions 用 MSVC/官方工具链，
// 产物位于 target/<triple>/release/，不在这里，直接整体跳过（否则 CI 会挂）。
const gnuMainExe = path.join(root, "target", "release", "Buddy-Wujie.exe");
if (process.platform !== "win32" || !fs.existsSync(gnuMainExe)) {
  console.log("[patch-gnu-bundle] not a local GNU build, skip all patches");
  process.exit(0);
}

// 1) 主程序导入表修补（等长替换，保留字符串表其余部分）
const exe = path.join(root, "target", "release", "Buddy-Wujie.exe");
if (!fs.existsSync(exe)) {
  console.error("[patch-gnu-bundle] error: main exe not found:", exe);
  process.exit(1);
}
const b = fs.readFileSync(exe);
let total = 0;
for (const [from, to] of [
  ["api-ms-win-core-winrt-error-l1-1-0.dll", "combase.dll"],
  ["api-ms-win-core-winrt-l1-1-0.dll", "combase.dll"],
]) {
  const pat = Buffer.from(from + "\0", "ascii");
  const rep = Buffer.concat([
    Buffer.from(to + "\0", "ascii"),
    Buffer.alloc(pat.length - to.length - 1, 0),
  ]);
  let i = 0;
  while ((i = b.indexOf(pat, i)) !== -1) {
    rep.copy(b, i);
    total++;
    i += pat.length;
  }
}
if (total > 0) {
  fs.writeFileSync(exe, b);
  console.log(`[patch-gnu-bundle] patched ${total} winrt import name(s) -> combase.dll`);
} else {
  console.log("[patch-gnu-bundle] main exe imports already patched (or no winrt api-set)");
}

// 2) WebView2Loader.dll：放到稳定路径供 bundle.resources 打包
const resDir = path.join(root, "src-tauri", "resources");
const resDll = path.join(resDir, "WebView2Loader.dll");
const searchRoots = [
  path.join(root, "target", "release", "build", "webview2-com-sys"),
  path.join(root, "target", "debug", "build", "webview2-com-sys"),
];
let loader = null;
for (const r of searchRoots) {
  if (!fs.existsSync(r)) continue;
  for (const hash of fs.readdirSync(r)) {
    const c = path.join(r, hash, "out", "x64", "WebView2Loader.dll");
    if (fs.existsSync(c)) { loader = c; break; }
  }
  if (loader) break;
}
if (loader) {
  const src = fs.readFileSync(loader);
  if (!fs.existsSync(resDll) || !fs.readFileSync(resDll).equals(src)) {
    fs.mkdirSync(resDir, { recursive: true });
    fs.copyFileSync(loader, resDll);
    console.log("[patch-gnu-bundle] WebView2Loader.dll -> src-tauri/resources/");
  } else {
    console.log("[patch-gnu-bundle] WebView2Loader.dll already up to date");
  }
} else {
  console.warn("[patch-gnu-bundle] warn: WebView2Loader.dll source not found; is webview2-com-sys built?");
}
