//! OAuth 扫码登录采集（复刻 cockpit 流程）。
//!
//! 对照 server.py `oauth_start` / `oauth_poll`。

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

use crate::modules::config::{http_request, now_ms, now_secs, OAUTH_TIMEOUT_SECONDS};
use crate::modules::variant::WbVariant;
use crate::modules::{account, credits, refresh::expiry};

struct OAuthInfo {
    /// 发起登录时的档位：轮询必须沿用该档位拼域名与 `platform`，否则会拿着
    /// 国内版的 state 去国际版取 token（或反之）。
    variant: WbVariant,
    state: String,
    expires_at: i64,
    done: bool,
    result: Option<Value>,
    error: Option<String>,
}

static OAUTH_STATES: OnceLock<Mutex<HashMap<String, OAuthInfo>>> = OnceLock::new();

fn oauth_states() -> &'static Mutex<HashMap<String, OAuthInfo>> {
    OAUTH_STATES.get_or_init(|| Mutex::new(HashMap::new()))
}

/// 申请 state 的 URL（域名、前缀、platform 全部取自档位）。
fn oauth_state_url(variant: WbVariant) -> String {
    format!(
        "{}{}/auth/state?platform={}",
        variant.api_endpoint(),
        variant.api_prefix(),
        variant.oauth_platform()
    )
}

/// 换取 token 的 URL。必须用**发起档位**，不能跟随当前列表档位。
fn oauth_token_url(variant: WbVariant, state: &str) -> String {
    format!(
        "{}{}/auth/token?state={state}",
        variant.api_endpoint(),
        variant.api_prefix()
    )
}

/// 拉取账号信息的 URL（同档位）。
fn oauth_account_url(variant: WbVariant, state: &str) -> String {
    format!(
        "{}{}/login/account?state={state}",
        variant.api_endpoint(),
        variant.api_prefix()
    )
}

/// 发起登录：向官方申请 state，返回 loginId / verificationUri / expiresIn。
pub async fn oauth_start(variant: WbVariant) -> Result<Value, String> {
    let login_id = format!("wb_{}", uuid::Uuid::new_v4().simple());
    let url = oauth_state_url(variant);
    let resp = http_request(&url, "POST", Some(json!({})), None).await;
    let data = resp.get("data").cloned().unwrap_or_else(|| json!({}));
    let state = data
        .get("state")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if state.is_empty() {
        return Err("未能发起登录，请检查网络后重试".into());
    }
    let auth_url = data
        .get("authUrl")
        .and_then(|v| v.as_str())
        .or_else(|| data.get("auth_url").and_then(|v| v.as_str()))
        .or_else(|| data.get("url").and_then(|v| v.as_str()))
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("{}/login?state={state}", variant.api_endpoint()));

    let mut map = oauth_states().lock().unwrap();
    map.insert(
        login_id.clone(),
        OAuthInfo {
            variant,
            state,
            expires_at: now_secs() + OAUTH_TIMEOUT_SECONDS,
            done: false,
            result: None,
            error: None,
        },
    );
    drop(map);

    Ok(json!({
        "loginId": login_id,
        "verificationUri": auth_url,
        "expiresIn": OAUTH_TIMEOUT_SECONDS,
    }))
}

/// 结束一次轮询并把错误写回 state（供重复轮询与前端读取）。
fn fail_oauth(login_id: &str, error: String) -> Value {
    let mut map = oauth_states().lock().unwrap();
    if let Some(info) = map.get_mut(login_id) {
        info.done = true;
        info.error = Some(error.clone());
    }
    json!({"done": true, "error": error})
}

/// 档位一致性校验：响应 `domain` 与发起档位不符时拒绝入库。
///
/// 为什么必须校验：国际版 state 换回国内版 token（或反之）时，
/// `domain` 会与后续请求的 Origin/X-Domain 不一致，网关按一致性直接拒绝；
/// 一旦把这种账号写进账号库，切换后客户端会一直处于登录失效状态。
fn domain_mismatch_error(variant: WbVariant, domain: &str) -> Option<String> {
    if variant.matches_domain(domain) {
        return None;
    }
    Some(format!(
        "登录响应的 domain（{domain}）与{}档位不符，已拒绝入库",
        match variant {
            WbVariant::Cn => "国内版",
            WbVariant::Ai => "国际版",
        }
    ))
}

fn checked_profile(response: &Value) -> Result<&Value, String> {
    let code = response
        .get("code")
        .and_then(|v| v.as_i64().or_else(|| v.as_str()?.parse().ok()));
    let data = &response["data"];
    if (response.get("code").is_some() && !matches!(code, Some(0 | 200)))
        || response["success"] == false
        || response["ok"] == false
        || account::get_str(data, "uid").is_none()
    {
        return Err("扫码后未能验证账号身份，未保存或覆盖任何账号，请重新授权".into());
    }
    Ok(data)
}

/// 轮询一次官方 token 接口。成功则拉取账号信息并入库。
pub async fn oauth_poll(login_id: &str) -> Value {
    let (state, variant) = {
        let mut map = oauth_states().lock().unwrap();
        let Some(info) = map.get_mut(login_id) else {
            return json!({"done": true, "error": "登录请求不存在"});
        };
        if info.done {
            return json!({"done": true, "result": info.result.clone(), "error": info.error.clone()});
        }
        if now_secs() > info.expires_at {
            info.done = true;
            info.error = Some("登录超时".to_string());
            return json!({"done": true, "error": "登录超时"});
        }
        // 用发起档位拼域名与 platform，不跟随当前列表档位。
        (info.state.clone(), info.variant)
    };

    let url = oauth_token_url(variant, &state);
    let resp = http_request(&url, "GET", None, None).await;
    let code = resp
        .get("code")
        .and_then(|v| v.as_i64().or_else(|| v.as_str()?.parse().ok()));
    if !matches!(code, Some(0 | 200)) || resp["success"] == false || resp["ok"] == false {
        return json!({"done": false});
    }
    let data = resp.get("data").cloned().unwrap_or_else(|| json!({}));
    let Some(access_token) =
        account::get_str(&data, "accessToken").or_else(|| account::get_str(&data, "access_token"))
    else {
        return json!({"done": false});
    };

    let domain = data.get("domain").and_then(|v| v.as_str()).unwrap_or("");
    if let Some(error) = domain_mismatch_error(variant, domain) {
        return fail_oauth(login_id, error);
    }

    // 拉取账号信息
    let account_url = oauth_account_url(variant, &state);
    let mut headers = HashMap::new();
    headers.insert(
        "Authorization".to_string(),
        format!("Bearer {access_token}"),
    );
    if !domain.is_empty() {
        headers.insert("X-Domain".to_string(), domain.to_string());
    }
    let acc_resp = http_request(&account_url, "GET", None, Some(&headers)).await;
    let acc_data = match checked_profile(&acc_resp) {
        Ok(profile) => profile,
        Err(error) => return fail_oauth(login_id, error),
    };

    if account::get_str(&data, "uid")
        .is_some_and(|uid| Some(uid) != account::get_str(acc_data, "uid"))
    {
        return fail_oauth(
            login_id,
            "扫码授权和账号身份不一致，未修改账号，请重新授权".into(),
        );
    }

    let profile_domain = acc_data
        .get("domain")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if let Some(error) = domain_mismatch_error(variant, profile_domain) {
        return fail_oauth(login_id, error);
    }

    let uid = acc_data
        .get("uid")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let nickname = acc_data
        .get("nickname")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let email = oauth_profile_email(acc_data);

    let now = now_ms();
    let expires_at = expiry(&data, "expiresAt", "expires_at", "expiresIn", now);
    let refresh_expires_at = expiry(
        &data,
        "refreshExpiresAt",
        "refresh_expires_at",
        "refreshExpiresIn",
        now,
    );
    let refresh_token = account::get_str(&data, "refreshToken")
        .or_else(|| account::get_str(&data, "refresh_token"));
    if expires_at.is_some_and(|e| e <= now)
        || refresh_expires_at.is_some_and(|e| e <= now)
        || refresh_token.is_none()
    {
        return fail_oauth(
            login_id,
            "扫码授权不完整或已过期，未修改账号，请重新授权".into(),
        );
    }
    let domain = if domain.trim().is_empty() {
        profile_domain
    } else {
        domain
    };

    let account = json!({
        "id": uuid::Uuid::new_v4().to_string(),
        "uid": uid,
        "nickname": nickname,
        "email": email,
        "enterpriseName": acc_data.get("enterpriseName"),
        "enterpriseId": acc_data.get("enterpriseId"),
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": data.get("tokenType").and_then(|v| v.as_str())
            .or_else(|| data.get("token_type").and_then(|v| v.as_str()))
            .unwrap_or("Bearer")
            .to_string(),
        "domain": domain.to_string(),
        // 档位随登录来源写入：后续切换/刷新/积分/签到都以它为准。
        "variant": variant.as_str(),
        "expiresAt": expires_at,
        "refreshExpiresAt": refresh_expires_at,
        "auth_raw": data,
        "profile_raw": acc_data,
        "createdAt": now,
        "authorizedAt": now,
    });

    if let Err(error) = credits::check_access(&account).await {
        return fail_oauth(login_id, error);
    }
    if expires_at.is_some_and(|exp| exp <= now_ms()) {
        return fail_oauth(login_id, "扫码授权已过期，请重新登录".into());
    }
    let account = match account::save_collected_account(account) {
        Ok(saved) => saved,
        Err(error) => {
            let error = format!("保存账号失败: {error}");
            let mut map = oauth_states().lock().unwrap();
            if let Some(info) = map.get_mut(login_id) {
                info.done = true;
                info.error = Some(error.clone());
            }
            return json!({"done": true, "error": error});
        }
    };

    let result = account::account_meta(&account);
    let mut map = oauth_states().lock().unwrap();
    if let Some(info) = map.get_mut(login_id) {
        info.done = true;
        info.result = Some(result.clone());
    }
    drop(map);

    json!({"done": true, "result": result})
}

fn oauth_profile_email(profile: &Value) -> Option<String> {
    profile
        .get("email")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn oauth_profile_without_email_does_not_use_nickname_or_uid() {
        let profile = json!({"uid": "u-1", "nickname": "同名用户"});
        assert_eq!(oauth_profile_email(&profile), None);
    }

    #[test]
    fn oauth_profile_keeps_factual_email() {
        let profile = json!({"email": " user@example.com "});
        assert_eq!(
            oauth_profile_email(&profile).as_deref(),
            Some("user@example.com")
        );
    }

    /// 国际版必须带 `platform=workbuddy-ai` 且走国际版端点；国内版保持原样。
    #[test]
    fn oauth_urls_follow_the_initiating_variant() {
        assert_eq!(
            oauth_state_url(WbVariant::Cn),
            format!(
                "{}/v2/plugin/auth/state?platform={}",
                WbVariant::Cn.api_endpoint(),
                WbVariant::Cn.oauth_platform()
            )
        );
        assert_eq!(
            oauth_state_url(WbVariant::Ai),
            format!(
                "{}/v2/plugin/auth/state?platform=workbuddy-ai",
                WbVariant::Ai.api_endpoint()
            )
        );
        assert!(oauth_state_url(WbVariant::Ai).contains("workbuddy-ai"));
        assert!(!oauth_state_url(WbVariant::Cn).contains("workbuddy-ai"));

        assert_eq!(
            oauth_token_url(WbVariant::Ai, "st-1"),
            format!(
                "{}/v2/plugin/auth/token?state=st-1",
                WbVariant::Ai.api_endpoint()
            )
        );
        assert_eq!(
            oauth_account_url(WbVariant::Ai, "st-1"),
            format!(
                "{}/v2/plugin/login/account?state=st-1",
                WbVariant::Ai.api_endpoint()
            )
        );
        assert_eq!(
            oauth_account_url(WbVariant::Cn, "st-1"),
            format!(
                "{}/v2/plugin/login/account?state=st-1",
                WbVariant::Cn.api_endpoint()
            )
        );
    }

    /// 每个 loginId 独立记录发起档位：轮询时不得被其它档位的登录影响。
    #[test]
    fn oauth_state_records_its_own_variant() {
        let cn_id = format!("test-cn-{}", uuid::Uuid::new_v4().simple());
        let ai_id = format!("test-ai-{}", uuid::Uuid::new_v4().simple());
        let mut map = oauth_states().lock().unwrap();
        for (id, variant) in [(&cn_id, WbVariant::Cn), (&ai_id, WbVariant::Ai)] {
            map.insert(
                id.clone(),
                OAuthInfo {
                    variant,
                    state: "state-1".to_string(),
                    expires_at: now_secs() + OAUTH_TIMEOUT_SECONDS,
                    done: false,
                    result: None,
                    error: None,
                },
            );
        }
        assert_eq!(map.get(&cn_id).unwrap().variant, WbVariant::Cn);
        assert_eq!(map.get(&ai_id).unwrap().variant, WbVariant::Ai);
        map.remove(&cn_id);
        map.remove(&ai_id);
    }

    #[test]
    fn domain_mismatch_is_rejected_per_variant() {
        // AI 发起：CN 域名的响应必须拒绝。
        assert!(domain_mismatch_error(WbVariant::Ai, "www.codebuddy.cn").is_some());
        assert!(domain_mismatch_error(WbVariant::Ai, "www.workbuddy.cn").is_some());
        assert!(domain_mismatch_error(WbVariant::Ai, "www.workbuddy.ai").is_none());
        assert!(domain_mismatch_error(WbVariant::Ai, "").is_none());

        // CN 发起：AI 域名的响应必须拒绝。
        assert!(domain_mismatch_error(WbVariant::Cn, "www.workbuddy.ai").is_some());
        assert!(domain_mismatch_error(WbVariant::Cn, "www.codebuddy.cn").is_none());
        assert!(domain_mismatch_error(WbVariant::Cn, "www.workbuddy.cn").is_none());
        assert!(domain_mismatch_error(WbVariant::Cn, "").is_none());
    }

    #[test]
    fn incomplete_profile_is_not_a_login() {
        for response in [
            json!({"code":401,"data":{"uid":"old"}}),
            json!({"code":0,"data":{"uid":" "}}),
            json!({"code":0}),
            json!({"success":false,"data":{"uid":"old"}}),
        ] {
            assert!(checked_profile(&response).is_err());
        }
        assert!(checked_profile(&json!({"code":0,"data":{"uid":"new"}})).is_ok());
    }
}
