//! Session-only inference listener. No client credentials or management routes.
use axum::{
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::{net::TcpListener, task::JoinHandle};
use uuid::Uuid;

#[derive(Default)]
pub struct Service(Mutex<Option<Running>>);
struct Running {
    state: Backend,
    handle: JoinHandle<()>,
    port: u16,
}
#[derive(Clone)]
struct Backend {
    keys: Arc<Mutex<Vec<Key>>>,
    url: String,
    http: reqwest::Client,
}
struct Key {
    id: String,
    name: String,
    hash: [u8; 32],
    suffix: String,
    model: String,
    expires: i64,
    paused: bool,
    day: i64,
    used: u32,
    limit: u32,
    recent: Vec<Instant>,
    busy: bool,
}
fn now() -> i64 {
    chrono::Utc::now().timestamp()
}
fn day() -> i64 {
    (now() + 8 * 3600) / 86400
}
fn digest(s: &str) -> [u8; 32] {
    Sha256::digest(s.as_bytes()).into()
}
impl Key {
    fn reset(&mut self) {
        if self.day != day() {
            self.day = day();
            self.used = 0;
        }
    }
    fn rotate(&mut self) -> String {
        let token = format!(
            "sk-buddy-{}{}",
            Uuid::new_v4().simple(),
            Uuid::new_v4().simple()
        );
        self.hash = digest(&token);
        self.suffix = token[token.len() - 6..].into();
        token
    }
}
fn authorize(headers: &HeaderMap, keys: &[Key]) -> Result<usize, StatusCode> {
    if headers.contains_key("origin") {
        return Err(StatusCode::FORBIDDEN);
    }
    let secret = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .ok_or(StatusCode::UNAUTHORIZED)?;
    let hash = digest(secret);
    keys.iter()
        .position(|k| k.hash == hash && !k.paused && k.expires > now())
        .ok_or(StatusCode::UNAUTHORIZED)
}
async fn models(State(s): State<Backend>, headers: HeaderMap) -> Result<Json<Value>, StatusCode> {
    let keys = s.keys.lock().unwrap();
    let k = &keys[authorize(&headers, &keys)?];
    Ok(Json(
        json!({"object":"list","data":[{"object":"model","id":k.model,"owned_by":"local"}]}),
    ))
}
#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct Message {
    role: String,
    content: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Chat {
    model: String,
    messages: Vec<Message>,
    stream: Option<bool>,
    max_tokens: Option<u32>,
    temperature: Option<f32>,
}
struct Lease(Backend, String);
impl Drop for Lease {
    fn drop(&mut self) {
        if let Some(k) = self
            .0
            .keys
            .lock()
            .unwrap()
            .iter_mut()
            .find(|k| k.id == self.1)
        {
            k.busy = false;
        }
    }
}
async fn chat(
    State(s): State<Backend>,
    headers: HeaderMap,
    Json(body): Json<Chat>,
) -> Result<Json<Value>, StatusCode> {
    if body.stream.unwrap_or(false)
        || body.messages.is_empty()
        || body
            .messages
            .iter()
            .any(|m| !matches!(m.role.as_str(), "user" | "assistant" | "system"))
    {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    let _lease = {
        let mut keys = s.keys.lock().unwrap();
        let i = authorize(&headers, &keys)?;
        let k = &mut keys[i];
        if k.model != body.model {
            return Err(StatusCode::FORBIDDEN);
        }
        k.reset();
        k.recent.retain(|t| t.elapsed() < Duration::from_secs(60));
        if k.busy || k.used >= k.limit || k.recent.len() >= 20 {
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        k.busy = true;
        k.used += 1;
        k.recent.push(Instant::now());
        Lease(s.clone(), k.id.clone())
    };
    let mut payload = json!({"model":body.model,"messages":body.messages,"max_tokens":body.max_tokens.unwrap_or(1024).clamp(1,4096),"stream":false});
    if let Some(t) = body.temperature {
        payload["temperature"] = json!(t);
    }
    let mut response = s
        .http
        .post(&s.url)
        .json(&payload)
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                StatusCode::GATEWAY_TIMEOUT
            } else {
                StatusCode::SERVICE_UNAVAILABLE
            }
        })?;
    if !response.status().is_success() {
        return Err(StatusCode::BAD_GATEWAY);
    }
    let mut buf = Vec::new();
    while let Some(bytes) = response
        .chunk()
        .await
        .map_err(|_| StatusCode::BAD_GATEWAY)?
    {
        if buf.len() + bytes.len() > 2_000_000 {
            return Err(StatusCode::BAD_GATEWAY);
        }
        buf.extend_from_slice(&bytes);
    }
    let data: Value = serde_json::from_slice(&buf).map_err(|_| StatusCode::BAD_GATEWAY)?;
    let text = data
        .pointer("/choices/0/message/content")
        .and_then(Value::as_str)
        .ok_or(StatusCode::BAD_GATEWAY)?;
    authorize(&headers, &s.keys.lock().unwrap())?;
    Ok(Json(
        json!({"id":format!("chatcmpl-{}",Uuid::new_v4()),"object":"chat.completion","created":now(),"model":body.model,"choices":[{"index":0,"message":{"role":"assistant","content":text},"finish_reason":data.pointer("/choices/0/finish_reason").and_then(Value::as_str).unwrap_or("stop")}],"usage":data.get("usage")}),
    ))
}
fn router(state: Backend) -> Router {
    Router::new()
        .route("/v1/models", get(models))
        .route("/v1/chat/completions", post(chat))
        .layer(DefaultBodyLimit::max(256 * 1024))
        .with_state(state)
}
fn main_only(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" || crate::is_screenshot_demo() {
        return Err("仅主窗口可管理本机服务".into());
    }
    Ok(())
}
#[tauri::command]
pub fn gateway_status(
    window: tauri::WebviewWindow,
    service: tauri::State<Service>,
) -> Result<Value, String> {
    main_only(&window)?;
    let guard = service.0.lock().unwrap();
    let Some(r) = guard.as_ref() else {
        return Ok(json!({"port":null,"keys":[]}));
    };
    let keys:Vec<_>=r.state.keys.lock().unwrap().iter_mut().map(|k|{
 k.reset();json!({"id":k.id,"name":k.name,"model":k.model,"suffix":k.suffix,"expires":k.expires,"paused":k.paused,"used":k.used,"limit":k.limit})
 }).collect();
    Ok(json!({"port":r.port,"keys":keys}))
}
#[tauri::command]
pub async fn gateway_start(
    window: tauri::WebviewWindow,
    service: tauri::State<'_, Service>,
    port: u16,
) -> Result<(), String> {
    main_only(&window)?;
    if port < 1024 || port == 11434 {
        return Err("请选择其他非保留端口".into());
    }
    let listener = TcpListener::bind(("127.0.0.1", port))
        .await
        .map_err(|_| "监听失败，请更换端口")?;
    let mut guard = service.0.lock().unwrap();
    if guard.is_some() {
        return Err("服务已开启".into());
    }
    let state = Backend {
        keys: Default::default(),
        url: "http://127.0.0.1:11434/v1/chat/completions".into(),
        http: reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(90))
            .build()
            .map_err(|_| "本地模型客户端启动失败")?,
    };
    let routes = router(state.clone());
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, routes).await;
    });
    *guard = Some(Running {
        state,
        handle,
        port,
    });
    Ok(())
}
#[tauri::command]
pub fn gateway_stop(
    window: tauri::WebviewWindow,
    service: tauri::State<Service>,
) -> Result<(), String> {
    main_only(&window)?;
    if let Some(r) = service.0.lock().unwrap().take() {
        r.state.keys.lock().unwrap().clear();
        r.handle.abort();
    }
    Ok(())
}
fn issue(
    keys: &mut Vec<Key>,
    name: String,
    model: String,
    limit: u32,
    hours: u32,
) -> Result<String, String> {
    if name.trim().is_empty()
        || name.len() > 120
        || model.is_empty()
        || model.len() > 128
        || !model
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.:/".contains(&b))
        || model.contains("cloud")
        || !(1..=10000).contains(&limit)
        || !(1..=168).contains(&hours)
        || keys.len() >= 64
    {
        return Err("请检查名称、本地模型、限额和有效期，最多 64 把密钥".into());
    }
    let mut k = Key {
        id: Uuid::new_v4().to_string(),
        name,
        model,
        hash: [0; 32],
        suffix: String::new(),
        expires: now() + hours as i64 * 3600,
        paused: false,
        day: day(),
        used: 0,
        limit,
        recent: vec![],
        busy: false,
    };
    let secret = k.rotate();
    keys.push(k);
    Ok(secret)
}
#[tauri::command]
pub fn gateway_issue(
    window: tauri::WebviewWindow,
    service: tauri::State<Service>,
    name: String,
    model: String,
    limit: u32,
    hours: u32,
) -> Result<String, String> {
    main_only(&window)?;
    let guard = service.0.lock().unwrap();
    let mut keys = guard
        .as_ref()
        .ok_or("请先开启服务")?
        .state
        .keys
        .lock()
        .unwrap();
    issue(&mut keys, name, model, limit, hours)
}
#[tauri::command]
pub fn gateway_change(
    window: tauri::WebviewWindow,
    service: tauri::State<Service>,
    id: String,
    action: String,
) -> Result<Option<String>, String> {
    main_only(&window)?;
    let guard = service.0.lock().unwrap();
    let mut keys = guard
        .as_ref()
        .ok_or("服务未开启")?
        .state
        .keys
        .lock()
        .unwrap();
    let i = keys.iter().position(|k| k.id == id).ok_or("密钥不存在")?;
    match action.as_str() {
        "pause" => keys[i].paused = true,
        "resume" => keys[i].paused = false,
        "revoke" => {
            keys.remove(i);
        }
        "rotate" => return Ok(Some(keys[i].rotate())),
        _ => return Err("无效操作".into()),
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn isolated_model_round_trip() {
        let upstream = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}/mock", upstream.local_addr().unwrap());
        let mock = Router::new().route(
            "/mock",
            post(|headers: HeaderMap, Json(body): Json<Value>| async move {
                assert!(headers.get("authorization").is_none());
                assert_eq!(body["messages"][0]["content"], "hello");
                Json(json!({"choices":[{"message":{"content":"mock reply"}}]}))
            }),
        );
        tokio::spawn(async move { axum::serve(upstream, mock).await.unwrap() });
        let http = reqwest::Client::builder().no_proxy().build().unwrap();
        let state = Backend {
            keys: Default::default(),
            http: http.clone(),
            url: endpoint,
        };
        let key = issue(
            &mut state.keys.lock().unwrap(),
            "app".into(),
            "sample".into(),
            1,
            1,
        )
        .unwrap();
        let socket = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", socket.local_addr().unwrap());
        let app = router(state.clone());
        tokio::spawn(async move { axum::serve(socket, app).await.unwrap() });
        let list = format!("{base}/v1/models");
        assert_eq!(http.get(&list).send().await.unwrap().status(), 401);
        assert_eq!(
            http.get(&list)
                .header("Origin", "http://localhost")
                .bearer_auth(&key)
                .send()
                .await
                .unwrap()
                .status(),
            403
        );
        assert_eq!(
            http.get(format!("{base}/api/accounts"))
                .bearer_auth(&key)
                .send()
                .await
                .unwrap()
                .status(),
            404
        );
        let request = |model: &str| {
            http.post(format!("{base}/v1/chat/completions"))
                .bearer_auth(&key)
                .json(&json!({"model":model,"messages":[{"role":"user","content":"hello"}]}))
        };
        assert_eq!(request("other").send().await.unwrap().status(), 403);
        let response = request("sample")
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap();
        assert_eq!(response["choices"][0]["message"]["content"], "mock reply");
        assert_eq!(request("sample").send().await.unwrap().status(), 429);
        state.keys.lock().unwrap()[0].paused = true;
        assert_eq!(
            http.get(&list)
                .bearer_auth(&key)
                .send()
                .await
                .unwrap()
                .status(),
            401
        );
        let fresh = {
            let mut keys = state.keys.lock().unwrap();
            keys[0].paused = false;
            keys[0].rotate()
        };
        assert_eq!(
            http.get(&list)
                .bearer_auth(&key)
                .send()
                .await
                .unwrap()
                .status(),
            401
        );
        assert_eq!(
            http.get(&list)
                .bearer_auth(&fresh)
                .send()
                .await
                .unwrap()
                .status(),
            200
        );
        state.keys.lock().unwrap().clear();
        assert_eq!(
            http.get(&list)
                .bearer_auth(&fresh)
                .send()
                .await
                .unwrap()
                .status(),
            401
        );
    }
}
