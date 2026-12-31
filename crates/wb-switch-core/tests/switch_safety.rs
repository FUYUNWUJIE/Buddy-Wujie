//! 本文件单独运行于集成测试进程，隔离用户目录，不访问真实服务或启动客户端。
use serde_json::json;
use std::fs;
use wb_switch_core::modules::{account, auth_file, config, switch, variant::WbVariant};

#[tokio::test]
async fn rejected_switch_keeps_original_login_and_all_accounts() {
    let home = std::env::temp_dir().join(format!("buddy-switch-test-{}", uuid::Uuid::new_v4()));
    fs::create_dir(&home).unwrap();
    std::env::set_var(config::HOME_ENV_VAR, &home);
    let path = auth_file::auth_file_path(WbVariant::Cn);
    assert!(path.starts_with(&home));
    assert!(config::accounts_file().starts_with(&home));
    assert!(config::backup_dir().starts_with(&home));

    let a = json!({"id":"a","uid":"one","access_token":"synthetic-a","variant":"cn"});
    auth_file::write_account_to_auth_file(&a, WbVariant::Cn).unwrap();
    let before = fs::read(&path).unwrap();
    for b in [
        json!({"id":"b","uid":"two","access_token":"synthetic-b","needs_relogin":true}),
        json!({"id":"b","uid":"two","access_token":"synthetic-b","expiresAt":1000}),
        json!({"id":"b","uid":"two"}),
        json!({"id":"b","uid":"two","access_token":"synthetic-b","expiresAt":1000,"needs_relogin":true}),
        json!({"id":"b","uid":"two","access_token":{"$wbEncrypted":1,"envelope":{}}}),
    ] {
        let accounts = [a.clone(), b];
        account::save_accounts(&accounts).unwrap();
        let result = switch::switch_account(None, "b", false, false, vec![], vec![]).await;
        assert!(result.is_err());
        assert_eq!(fs::read(&path).unwrap(), before);
        assert_eq!(account::load_accounts(), accounts);
        assert!(!config::backup_dir().exists());
    }

    // 拒绝切换不能留下锁。仍允许本机加密账号原样写入，不发送空令牌。
    let encrypted = json!({"$wbEncrypted":1,"envelope":{"v":1,"wrapped":"fixture"}});
    let b = json!({"id":"b","uid":"two","access_token":encrypted,"variant":"cn"});
    account::save_accounts(&[a.clone(), b]).unwrap();
    let result = switch::switch_account(None, "b", false, false, vec![], vec![])
        .await
        .unwrap();
    assert_eq!(
        fs::read(result["backup"].as_str().unwrap()).unwrap(),
        before
    );
    let after = auth_file::read_auth_file(WbVariant::Cn).unwrap();
    assert_eq!(after["account"]["uid"], "two");
    assert_eq!(after["auth"]["accessToken"], encrypted);
    assert_eq!(account::find_account("a").unwrap(), a);
    // 扫码入库时，读取失败不能静默重置整个账号库。
    fs::write(config::accounts_file(), b"[{").unwrap();
    assert!(account::save_collected_account(a).is_err());
    assert_eq!(fs::read(config::accounts_file()).unwrap(), b"[{");
    fs::remove_dir_all(&home).unwrap();
}
