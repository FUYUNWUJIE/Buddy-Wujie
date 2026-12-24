use std::{env, fs, path::PathBuf};

fn main() {
    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
        && env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("gnu")
    {
        // MinGW 自动导出依赖中的符号会超出 PE 的序号上限。仅保留显式导出。
        println!("cargo:rustc-cdylib-link-arg=-Wl,--exclude-all-symbols");

        // 新版 Cargo 使用 build/<包名>/<哈希>/out。tauri-build 2.6.3
        // 按旧布局上溯三层，会在 build/build 中查找 WebView2。
        let out = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo OUT_DIR"));
        if let Some(build) = out.ancestors().nth(3).filter(|p| p.ends_with("build")) {
            fs::create_dir_all(build.join("build")).expect("prepare Tauri GNU build directory");
            if env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("x86_64") {
                let loader = "resources/WebView2Loader.dll";
                let dest = build.parent().unwrap().join("WebView2Loader.dll");
                if !dest.exists() || fs::read(&dest).ok() != fs::read(loader).ok() {
                    fs::copy(loader, dest).expect("copy WebView2Loader.dll beside Buddy-Wujie");
                }
            }
        }
    }
    tauri_build::build()
}
