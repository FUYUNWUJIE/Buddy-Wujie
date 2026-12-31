//! Token 刷新与保活。
//!
//! 对照 server.py `refresh_account_token` / `ensure_fresh_token` /
//! `run_keepalive_cycle`。

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;

use crate::modules::account::{self, build_auth_headers};
use crate::modules::config::{http_request, load_checkin_config, norm_ts, now_ms, RunFlagGuard};
use std::sync::{Arc, Mutex, OnceLock, Weak};
use tokio::sync::{Mutex as AsyncMutex, OwnedMutexGuard};

static KEEPALIVE_RUNNING: AtomicBool = AtomicBool::new(false);

/// 刷新接口 URL：域名与路径前缀都按账号自身档位选（缺档位字段 → 国内版，零回归）。
fn refresh_url(account: &Value) -> String {
    let variant = crate::modules::account::variant_of(account);
    format!(
        "{}{}/auth/token/refresh",
        variant.api_endpoint(),
        variant.api_prefix()
    )
}

/// 构造刷新请求头：鉴权头 + 刷新会话头。
///
/// `X-Auth-Refresh-Source: plugin` 必须保留：两个档位的官方客户端刷新时都发送该头，
/// 缺失时网关会把这次刷新判定成另一个 client 来源，国际版实测返回
/// `invalid_grant: Invalid refresh token`（code 12153）。抽成纯函数是为了让单测
/// 能把这个头固定住，避免将来被顺手删掉。
fn refresh_headers(account: &Value, refresh_token: &str) -> HashMap<String, String> {
    let mut headers = build_auth_headers(account);
    headers.insert("X-Refresh-Token".to_string(), refresh_token.to_string());
    headers.insert("X-Auth-Refresh-Source".to_string(), "plugin".to_string());
    headers
}

/// 只串行同一条账号的刷新和切换。锁表不保存凭据，空闲条目在下次访问清理。
pub(crate) async fn login_guard(id: &str) -> OwnedMutexGuard<()> {
    type Locks = HashMap<String, Weak<AsyncMutex<()>>>;
    static LOCKS: OnceLock<Mutex<Locks>> = OnceLock::new();
    let lock = {
        let mut locks = LOCKS
            .get_or_init(Default::default)
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        locks.retain(|_, v| v.strong_count() > 0);
        if let Some(lock) = locks.get(id).and_then(Weak::upgrade) {
            lock
        } else {
            let lock = Arc::new(AsyncMutex::new(()));
            locks.insert(id.to_owned(), Arc::downgrade(&lock));
            lock
        }
    };
    lock.lock_owned().await
}

pub(crate) fn expiry(
    data: &Value,
    absolute: &str,
    snake: &str,
    relative: &str,
    now: i64,
) -> Option<i64> {
    norm_ts(data.get(absolute))
        .or_else(|| norm_ts(data.get(snake)))
        .or_else(|| {
            let v = data.get(relative)?;
            let secs = v.as_i64().or_else(|| v.as_str()?.trim().parse().ok())?;
            now.checked_add(secs.checked_mul(1000)?)
        })
}

fn apply_refresh(account: &mut Value, resp: &Value, now: i64) -> Result<(), String> {
    let code = resp
        .get("code")
        .and_then(|v| v.as_i64().or_else(|| v.as_str()?.parse().ok()))
        .unwrap_or(-1);
    if !matches!(code, 0 | 200) {
        // 不持久化网络故障、HTML 网关错误或服务端原始消息。
        let invalid = ["error", "message", "msg"].iter().any(|k| {
            resp.get(*k)
                .and_then(Value::as_str)
                .is_some_and(|s| s.to_ascii_lowercase().contains("invalid_grant"))
        });
        if invalid || code == 12153 {
            account["needs_relogin"] = json!(true);
            account["needs_relogin_reason"] = json!("刷新授权已失效，请重新登录");
            return Ok(());
        }
        return Err(format!("暂时无法刷新授权（code={code}），已保留原登录状态"));
    }
    let data = &resp["data"];
    if resp["success"] == false || resp["ok"] == false || data["success"] == false {
        return Err("刷新未成功，已保留原登录状态".into());
    }
    let at = account::get_str(data, "accessToken")
        .or_else(|| account::get_str(data, "access_token"))
        .ok_or("刷新响应缺少有效凭据，已保留原登录状态")?;
    let exp = expiry(data, "expiresAt", "expires_at", "expiresIn", now);
    let rt_exp = expiry(
        data,
        "refreshExpiresAt",
        "refresh_expires_at",
        "refreshExpiresIn",
        now,
    );
    if exp.is_some_and(|e| e <= now) || rt_exp.is_some_and(|e| e <= now) {
        return Err("刷新响应已过期，已保留原登录状态".into());
    }
    account["access_token"] = json!(at);
    if let Some(rt) =
        account::get_str(data, "refreshToken").or_else(|| account::get_str(data, "refresh_token"))
    {
        account["refresh_token"] = json!(rt);
    }
    if let Some(e) = exp {
        account["expiresAt"] = json!(e);
    }
    if let Some(e) = rt_exp {
        account["refreshExpiresAt"] = json!(e);
    }
    account["refreshedAt"] = json!(now);
    let map = account.as_object_mut().ok_or("账号格式不正确")?;
    map.remove("needs_relogin");
    map.remove("needs_relogin_reason");
    Ok(())
}

pub async fn try_refresh(account: &Value) -> Result<Value, String> {
    let id = account::get_str(account, "id").ok_or("账号缺少本地标识")?;
    let _guard = login_guard(&id).await;
    let current = account::find_account(&id).ok_or("账号已移除")?;
    if current.get("id") != account.get("id")
        || current.get("uid") != account.get("uid")
        || account::variant_of(&current) != account::variant_of(account)
    {
        return Err("账号身份已变更，请重新加载".into());
    }
    if account::is_envelope(&current, "access_token") {
        return Err("本机加密登录信息需由官方客户端更新".into());
    }
    if !account::same_login(&current, account) {
        return Ok(current);
    }
    let rt =
        account::get_str(&current, "refresh_token").ok_or("当前账号无可用刷新凭据，请重新授权")?;
    let headers = refresh_headers(&current, &rt);
    let resp = http_request(
        &refresh_url(&current),
        "POST",
        Some(json!({})),
        Some(&headers),
    )
    .await;
    let mut updated = current.clone();
    apply_refresh(&mut updated, &resp, now_ms())?;
    let saved = account::commit_refresh(&current, &updated)?;
    if cfg!(windows) && saved["needs_relogin"] != true {
        let _ = crate::modules::codebuddy_cli::sync_windows_env_for_account(
            &saved,
            current["access_token"].as_str(),
        );
    }
    Ok(saved)
}

/// 后台读取失败时继续使用原快照，手动刷新则由 try_refresh 明确返回错误。
pub async fn refresh_account_token(account: Value) -> Value {
    try_refresh(&account).await.unwrap_or(account)
}

/// 惰性刷新：expiresAt 缺失或剩余 < lazy_refresh_hours 则刷新。返回最新账号。
pub async fn ensure_fresh_token(mut account: Value, cfg: &Value) -> Value {
    let lazy_h = cfg
        .get("lazy_refresh_hours")
        .and_then(|v| v.as_i64())
        .unwrap_or(24);
    let exp = norm_ts(account.get("expiresAt"));
    let stale = match exp {
        Some(e) => now_ms() >= e || e - now_ms() < lazy_h * 3600 * 1000,
        None => true,
    };
    let has_rt = !account
        .get("refresh_token")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .is_empty();
    // 新扫码和刚刷新成功的账号先用现有授权，避免立即轮换新签发的短期凭据。
    let recent = ["authorizedAt", "refreshedAt"]
        .iter()
        .filter_map(|k| account.get(*k)?.as_i64())
        .max()
        .is_some_and(|ts| (0..300_000).contains(&now_ms().saturating_sub(ts)));
    let expired = exp.is_some_and(|e| e <= now_ms());
    if stale && has_rt && (!recent || expired) {
        account = refresh_account_token(account).await;
    }
    account
}

/// 保活检查：每天由后台循环调用一次，默认（keepalive_days <= 0）无条件刷新
/// 全部带 refresh token 的账号；keepalive_days > 0 时仅刷新剩余不足该天数的账号。
///
/// 高频保活是为了避免官方服务端清理闲置的 refresh 会话——曾出现闲置数天后
/// 刷新返回 12153 invalid_grant（Session doesn't have required client）导致
/// 账号被迫重新登录。
pub async fn run_keepalive_cycle() -> Value {
    let Some(_guard) = RunFlagGuard::try_acquire(&KEEPALIVE_RUNNING) else {
        return json!({"skipped": "already_running"});
    };
    let cfg = load_checkin_config();
    let keep_days = cfg
        .get("keepalive_days")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let accounts = crate::modules::account::load_accounts();
    let total = accounts.len();
    let mut results: Vec<Value> = Vec::new();
    for acc in accounts {
        let exp = acc.get("expiresAt").and_then(|v| v.as_i64());
        let stale = keep_days <= 0
            || match exp {
                Some(e) => now_ms() >= e || e - now_ms() < keep_days * 24 * 3600 * 1000,
                None => true,
            };
        if !stale {
            continue;
        }
        if acc
            .get("refresh_token")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .is_empty()
        {
            results.push(json!({
                "email": crate::modules::account::account_display_name(&acc),
                "status": "missing_rt",
            }));
            continue;
        }
        let fresh = match try_refresh(&acc).await {
            Ok(fresh) => fresh,
            Err(error) => {
                results.push(json!({"email": account::account_display_name(&acc),"status":"failed","error":error}));
                continue;
            }
        };
        let failed = fresh.get("needs_relogin").and_then(|v| v.as_bool()) == Some(true);
        results.push(json!({
            "email": crate::modules::account::account_display_name(&fresh),
            "status": if failed { "failed" } else { "ok" },
            "error": if failed {
                fresh.get("needs_relogin_reason").and_then(|v| v.as_str()).map(|s| s.to_string())
            } else {
                None
            },
        }));
    }
    json!({"checked": total, "refreshed": results})
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refresh_url_follows_account_variant() {
        // 旧账号（无档位字段）→ 国内版，与改造前逐字一致。
        assert_eq!(
            refresh_url(&json!({"uid": "u-1"})),
            format!(
                "{}/v2/plugin/auth/token/refresh",
                crate::modules::variant::WbVariant::Cn.api_endpoint()
            )
        );
        assert_eq!(
            refresh_url(&json!({"uid": "u-1", "access_token": "t"})),
            "https://www.codebuddy.cn/v2/plugin/auth/token/refresh"
        );
        // 国际版账号 → 国际版域名。
        assert_eq!(
            refresh_url(&json!({"uid": "u-2", "variant": "ai"})),
            format!(
                "{}/v2/plugin/auth/token/refresh",
                crate::modules::variant::WbVariant::Ai.api_endpoint()
            )
        );
        assert_ne!(
            refresh_url(&json!({"variant": "ai"})),
            refresh_url(&json!({"variant": "cn"}))
        );
    }

    /// AC11：刷新请求头必须带 `X-Auth-Refresh-Source: plugin`，两个档位都覆盖。
    ///
    /// 断言为 `Some("plugin")`：头被删掉时为 `None`，用例立即失败，不会被写成恒真。
    #[test]
    fn refresh_headers_always_declare_plugin_refresh_source() {
        let cases = [
            // 国内版：旧账号（无档位字段）与显式档位各一例。
            json!({"uid": "u-cn", "access_token": "at", "refresh_token": "rt"}),
            json!({"uid": "u-cn", "access_token": "at", "variant": "cn"}),
            // 国际版：D1 的失败现场。
            json!({"uid": "u-ai", "access_token": "at", "variant": "ai"}),
        ];
        for account in cases {
            let headers = refresh_headers(&account, "rt-value");
            assert_eq!(
                headers.get("X-Auth-Refresh-Source").map(String::as_str),
                Some("plugin"),
                "刷新请求头缺少 X-Auth-Refresh-Source: plugin（{account}）"
            );
            // 刷新会话头不能被这次改动挤掉。
            assert_eq!(
                headers.get("X-Refresh-Token").map(String::as_str),
                Some("rt-value")
            );
            // 刷新不带 platform 查询参数/头：官方刷新同样不带（research §2 已推翻旧假设）。
            assert!(!headers.contains_key("platform"));
        }
    }

    #[test]
    fn only_definitive_refresh_failures_require_login() {
        let before = json!({"id":"a","access_token":"old"});
        let mut acc = before.clone();
        for resp in [
            json!({"code":-1}),
            json!({"code":503}),
            json!({"code":401,"message":"401 Authorization Required"}),
            json!({"code":0,"data":{"accessToken":" "}}),
            json!({"code":0,"success":false,"data":{"accessToken":"bad"}}),
        ] {
            assert!(apply_refresh(&mut acc, &resp, now_ms()).is_err());
            assert_eq!(acc, before);
        }
        apply_refresh(&mut acc, &json!({"code":12153}), now_ms()).unwrap();
        assert_eq!(acc["needs_relogin"], true);
        let now = now_ms();
        acc["auth_raw"] = json!({"refreshExpiresAt": now-500});
        apply_refresh(&mut acc,&json!({"code":0,"data":{"accessToken":"new","expiresIn":300,"refreshExpiresIn":"3900"}}),now).unwrap();
        assert_eq!(acc["expiresAt"], now + 300_000);
        assert_eq!(acc["refreshExpiresAt"], now + 3_900_000);
        assert!(acc.get("needs_relogin").is_none());
    }

    #[tokio::test]
    async fn only_the_same_account_waits() {
        let first = login_guard("one").await;
        let other = login_guard("two").await;
        let pending = login_guard("one");
        tokio::pin!(pending);
        assert!(
            tokio::time::timeout(std::time::Duration::from_millis(10), &mut pending)
                .await
                .is_err()
        );
        drop(first);
        let _next = pending.await;
        drop(other);
    }
}
