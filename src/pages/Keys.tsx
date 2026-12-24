import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isDesktop, isDemoMode, asError } from "@/lib/api";
import { Copy, KeyRound, Lock, Plus } from "lucide-react";
import { toast } from "sonner";

type Grant = {
  id: string;
  name: string;
  model: string;
  suffix: string;
  expires: number;
  paused: boolean;
  used: number;
  limit: number;
};
type Info = { port: number | null; keys: Grant[] };
const native = isDesktop() && !isDemoMode();
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("已复制");
  } catch {
    toast.error("无法访问剪贴板，请手动复制");
  }
}
export default function Keys() {
  const [state, setState] = useState<Info>({ port: null, keys: [] });
  const [port, setPort] = useState(9527);
  const [secret, show] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const url = "http://127.0.0.1:" + state.port + "/v1";
  useEffect(() => {
    if (!native) return;
    let active = true;
    const read = () =>
      invoke<Info>("gateway_status")
        .then((data) => {
          if (active) setState(data);
        })
        .catch((e) => {
          if (active) fail(asError(e));
        });
    void read();
    const timer = setInterval(read, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  async function run(op: string, args: Record<string, unknown> = {}) {
    if (busy || !native) return;
    setBusy(true);
    fail("");
    try {
      const output = await invoke<string | null>("gateway_" + op, args);
      show(output || "");
      setState(await invoke<Info>("gateway_status"));
    } catch (e) {
      fail(asError(e));
    } finally {
      setBusy(false);
    }
  }
  const [confirm, setConfirm] = useState("");
  function change(k: Grant, action: string) {
    if ((action === "rotate" || action === "revoke") && confirm !== action + k.id) {
      setConfirm(action + k.id);
      return;
    }
    setConfirm("");
    void run("change", { id: k.id, action });
  }
  return (
    <div className="wb-page">
      <header>
        <h1>API 密钥</h1>
        <p>本机模型服务 · 预览版</p>
      </header>
      <section className="wb-card wb-summary">
        <div className="wb-line">
          <h2>
            <Lock size={16} />
            {state.port ? "本机服务运行中" : "本机服务已关闭"}
          </h2>
          {state.port ? (
            <button
              className="wb-control"
              disabled={busy}
              onClick={() => {
                if (confirm !== "stop") return setConfirm("stop");
                setConfirm("");
                void run("stop");
              }}
            >
              {confirm === "stop" ? "确认停服并清除密钥" : "停止服务"}
            </button>
          ) : (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void run("start", { port });
              }}
            >
              <input
                type="number"
                className="wb-control w-24"
                aria-label="本机端口"
                min={1024}
                max={65535}
                required
                value={port || ""}
                onChange={(e) => setPort(Number(e.target.value))}
              />
              <button className="wb-primary" disabled={!native || busy}>
                开启服务
              </button>
            </form>
          )}
        </div>
        {state.port && (
          <button className="wb-row" onClick={() => void copy(url)}>
            {url}
            <Copy size={14} />
          </button>
        )}
        <p className="mt-4">
          仅限此电脑。请先自行运行
          Ollama（127.0.0.1:11434），使用已下载的本地模型。请核对模型来源，避免把内容发送给云端模型。
        </p>
        <p>
          支持 GET /v1/models 和 POST /v1/chat/completions，仅文本对话，请关闭流式响应和工具调用。未接入
          WorkBuddy 账号积分。
        </p>
        {!native && <p role="alert">请在桌面版管理服务，网页演示不会创建密钥。</p>}
      </section>
      {error && <p role="alert">{error}</p>}
      {secret && (
        <section className="wb-card">
          <h2>请立即保存，仅显示一次</h2>
          <div className="wb-line mt-3">
            <code className="break-all select-all">{secret}</code>
            <button className="wb-control" onClick={() => void copy(secret)}>
              复制密钥
            </button>
            <button className="wb-primary" onClick={() => show("")}>
              已保存
            </button>
          </div>
        </section>
      )}
      <section className="wb-card">
        <h2>
          <KeyRound size={16} />
          创建临时密钥
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            void run("issue", {
              name: d.get("name"),
              model: d.get("model"),
              limit: Number(d.get("limit")),
              hours: Number(d.get("hours")),
            });
          }}
        >
          <fieldset
            disabled={!state.port || busy || !!secret}
            className="mt-4 grid gap-3 grid-cols-2 disabled:opacity-60"
          >
            {["应用名称", "本地模型名", "每日请求上限", "有效期（小时）"].map((label, i) => (
              <label className="text-xs" key={label}>
                {label}
                <input
                  className="wb-control mt-2 w-full"
                  name={["name", "model", "limit", "hours"][i]}
                  required
                  min={1}
                  max={i === 2 ? 10000 : 168}
                  type={i < 2 ? "text" : "number"}
                  placeholder={["例如 Cherry Studio", "例如 qwen3:8b"][i]}
                  defaultValue={[undefined, undefined, 100, 24][i]}
                />
              </label>
            ))}
            <button className="wb-primary w-fit">
              <Plus size={15} />
              创建密钥
            </button>
          </fieldset>
        </form>
        <p className="mt-4">
          密钥只在本次服务运行期间有效，停服或退出即清除。每把密钥同时处理 1 个请求，每分钟最多 20
          次。按转发尝试计数，失败也计入，当日额度在北京时间零点重置。
        </p>
      </section>
      <section className="wb-card">
        <h2>应用授权 · {state.keys.length}</h2>
        {!state.keys.length && <p className="mt-3">尚无可用密钥</p>}
        {state.keys.map((k) => (
          <div key={k.id} className="wb-row flex-wrap">
            <div className="min-w-0 flex-1">
              <div className="truncate">
                {k.name} · •••{k.suffix}
              </div>
              <p className="break-all">
                {k.model} · 今日 {k.used}/{k.limit} ·{" "}
                {k.expires * 1000 < Date.now() ? "已过期" : k.paused ? "已暂停" : "有效"}
              </p>
              <p>{new Date(k.expires * 1000).toLocaleString()} 到期</p>
            </div>
            {[
              [k.paused ? "resume" : "pause", k.paused ? "恢复" : "暂停"],
              ["rotate", "轮换"],
              ["revoke", "撤销"],
            ].map(([action, label]) => (
              <button
                key={action}
                disabled={busy || !!secret}
                className="wb-control"
                onClick={() => change(k, action)}
              >
                {confirm === action + k.id ? "确认" : ""}
                {label}
              </button>
            ))}
          </div>
        ))}
      </section>
    </div>
  );
}
