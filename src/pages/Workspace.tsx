import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  ChevronDown,
  Activity,
  Folder,
  RefreshCw,
  ArrowRight,
  ShieldCheck,
} from "lucide-react";
import { useAccountsStore } from "@/stores/accounts";
import { useActivity } from "@/components/buddy-host";
import { SwitchAccountDialog } from "@/components/switch-account-dialog";
import { displayName } from "@/lib/account-display";
import { accountVariant } from "@/lib/variant";
import { points, quota } from "@/lib/buddy";
import {
  forecast,
  rankAccounts,
  strategies,
  week,
  taskRunning,
  localDate,
  type Strategy,
} from "@/lib/workbench";
import { usePageScan, sessionScan, pageScan } from "@/lib/page-scans";
import * as api from "@/lib/api";
import { useSessionsNavEnabled } from "@/lib/nav-prefs";
import type { AccountMeta } from "@/lib/types";
import "./workspace.css";

const historyScan = pageScan(() => api.getCreditStatistics(false), 60000);
function Recent() {
  const { data, loading, error } = usePageScan(sessionScan("workbuddy"));
  const recent = [...(data?.groups ?? [])]
    .sort((a, b) => b.latestActivityAt - a.latestActivityAt)
    .slice(0, 4);
  return (
    <section className="wb-card">
      <div className="wb-line">
        <h2>最近关联会话</h2>
        <Link to="/sessions">全部会话 ↗</Link>
      </div>
      {recent.map((g) => (
        <Link key={g.key} className="wb-row" to={"/sessions?group=" + encodeURIComponent(g.groupId)}>
          <Folder size={15} />
          <span className="truncate flex-1">{g.title || "未命名"}</span>
          <small className="truncate max-w-48">{g.projectLabel}</small>
          <ArrowUpRight size={14} />
        </Link>
      ))}
      {!recent.length && <p>{error || (loading ? "正在读取会话…" : "还没有关联会话")}</p>}
    </section>
  );
}

export default function Workspace() {
  const store = useAccountsStore();
  const { accounts, variant, creditMap: credits, fetchAll, ensureCredits, status } = store;
  const sessions = useSessionsNavEnabled();
  const [target, setTarget] = useState<AccountMeta | null>(null);
  const [strategy, choose] = useState<Strategy>(
    () =>
      (Object.keys(strategies).find((k) => k === localStorage.getItem("wb.strategy")) as Strategy) ||
      "balance",
  );
  const [order, reorder] = useState<string[]>(() =>
    (localStorage.getItem("wb.order") || "").split(",").filter(Boolean),
  );
  const [privacy, setPrivacy] = useState(() => localStorage.getItem("wb.private") === "1");
  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);
  useEffect(() => {
    void ensureCredits(accounts.map((a) => a.id));
  }, [accounts, ensureCredits]);
  const stats = usePageScan(historyScan);
  const days = week(stats.data);
  const max = Math.max(1, ...days.map((d) => d.usage ?? 0));
  const q = quota(accounts, credits);
  const estimate = q.missing || q.unlimited ? null : forecast(days, q.remaining);
  const login = (status?.variant ?? "cn") === variant ? status?.current : null;
  const same = accounts.filter((a) => accountVariant(a) === variant);
  const current =
    same.find((a) => login?.uid && (a.uid === login.uid || a.id === login.uid)) ??
    same.find((a) => login?.email && a.email === login.email);
  const activity = useActivity(!!status?.running, login?.uid ?? undefined, variant);
  const busy = taskRunning(activity?.status);
  const candidates = rankAccounts(accounts, credits, variant, current?.id, strategy, order);
  const next = candidates[0];
  const expiring = accounts.filter(
    (a) => credits[a.id]?.ok && (credits[a.id]?.expiringSoonRemaining ?? 0) > 0,
  );
  const remaining = current ? credits[current.id] : undefined;
  const last = Math.max(0, ...accounts.map((a) => store.creditUpdatedAtMap[a.id] ?? 0));
  const pct =
    remaining?.ok && !remaining.unlimited && remaining.totalCapacity && remaining.totalRemaining != null
      ? (remaining.totalRemaining * 100) / remaining.totalCapacity
      : null;
  function refresh() {
    void fetchAll();
    void historyScan.refresh();
    void store.refreshCredits(accounts.map((a) => a.id));
  }
  return (
    <div className="wb-page">
      <header className="wb-line">
        <div>
          <h1>工作台</h1>
          <p>
            {last ? new Date(last).toLocaleTimeString("zh-CN") + " 更新" : "额度概览"} ·{" "}
            {accounts.length} 个账号
          </p>
        </div>
        <div className="flex gap-2 items-center">
          <button
            className="wb-control"
            aria-pressed={privacy}
            onClick={() => {
              localStorage.setItem("wb.private", privacy ? "0" : "1");
              setPrivacy(!privacy);
              window.dispatchEvent(new Event("wb-privacy"));
            }}
          >
            助手隐私 {privacy ? "开" : "关"}
          </button>
          <button
            className="wb-control"
            title="刷新概览"
            disabled={store.refreshingCredits || api.isDemoMode()}
            onClick={refresh}
          >
            <RefreshCw size={15} className={store.refreshingCredits ? "animate-spin" : ""} />
          </button>
        </div>
      </header>
      {store.error && <p role="alert">{store.error}</p>}
      <section className="wb-card wb-summary">
        <div className="wb-line">
          <Link to="/credit-stats" className="wb-total">
            <span>{q.missing ? "已查账号" : "全部账号"}剩余积分 ↗</span>
            <strong>{q.amount}</strong>
            <small>
              {q.available} 个可计量 · {q.unlimited} 个不限量 · {q.missing} 个待查
            </small>
          </Link>
          <div className="wb-chart">
            <small>近七天消耗 · 完整自然日</small>
            <div className="wb-bars">
              {days.map((d) => (
                <div
                  key={d.date}
                  title={d.date + " · " + (d.usage == null ? "暂无记录" : points(d.usage) + " 积分")}
                >
                  <i
                    style={{
                      height: Math.max(4, ((d.usage ?? 0) * 100) / max) + "%",
                      opacity: d.usage == null ? 0.2 : 1,
                    }}
                  />
                  <small>{d.date.slice(-2)}</small>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="wb-metrics">
          {[
            ["今日消耗", stats.data ? points(stats.data.summary.usageToday) : "—"],
            [
              "即将过期",
              q.available
                ? points(
                    expiring.reduce((sum, a) => sum + (credits[a.id].expiringSoonRemaining ?? 0), 0),
                  )
                : "—",
            ],
            [
              "预计可用",
              q.unlimited
                ? "含不限量"
                : q.missing
                  ? "待查"
                  : estimate == null
                    ? "样本不足"
                    : estimate + " 天",
            ],
          ].map(([label, value]) => (
            <Link to="/credit-stats" key={label}>
              <small>{label}</small>
              <b>{value}</b>
            </Link>
          ))}
        </div>
        {stats.error && <p role="alert">历史统计暂时不可用</p>}
      </section>
      <div className="wb-grid">
        <section className="wb-card">
          <div className="wb-line">
            <h2>
              <Activity size={17} />
              当前任务
            </h2>
            <div className="wb-select">
              <select
                className="wb-control"
                aria-label="工作台地区"
                value={variant}
                onChange={(e) => store.setVariant(e.target.value === "ai" ? "ai" : "cn")}
              >
                <option value="cn">国内版</option>
                <option value="ai">国际版</option>
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </div>
          </div>
          <h3>
            {!status
              ? "正在读取状态"
              : !status.running
                ? "WorkBuddy 未运行"
                : !login
                  ? "未登录"
                  : busy
                    ? "执行中"
                    : activity?.status === "completed"
                      ? "最近已完成"
                      : activity?.status === "error"
                        ? "最近任务异常"
                        : activity
                          ? "最近活动"
                          : "状态未知"}
          </h3>
          <p className="truncate">{activity?.title || "暂无可确认的任务记录"}</p>
          <Link className="wb-row" to="/accounts">
            <span className="truncate flex-1">{current ? displayName(current) : "账号管理"}</span>
            {remaining?.ok &&
              (remaining.unlimited
                ? "不限量"
                : remaining.totalRemaining != null
                  ? points(remaining.totalRemaining)
                  : "—")}
            <ArrowUpRight size={14} />
          </Link>
          {pct != null && pct <= 20 && (
            <p className="text-amber-500">
              {pct <= 5 ? "建议尽快切换" : pct <= 10 ? "建议准备备用账号" : "额度偏低"} · 剩余{" "}
              {Math.ceil(pct)}%
            </p>
          )}
        </section>
        <section className="wb-card">
          <div className="wb-line">
            <h2>
              <ShieldCheck size={17} />
              推荐账号
            </h2>
            <div className="wb-select">
              <select
                className="wb-control"
                aria-label="推荐策略"
                value={strategy}
                onChange={(e) => {
                  choose(e.target.value as Strategy);
                  localStorage.setItem("wb.strategy", e.target.value);
                }}
              >
                {Object.entries(strategies).map(([v, k]) => (
                  <option key={v} value={v}>
                    {k}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </div>
          </div>
          <h3 className="truncate">{next ? displayName(next) : "暂无合适账号"}</h3>
          <p>
            {next
              ? "剩余 " +
                (credits[next.id].unlimited ? "不限量" : points(credits[next.id].totalRemaining!)) +
                " · " +
                candidates.length +
                " 个候选"
              : "请先添加账号或刷新积分"}
          </p>
          {strategy === "manual" &&
            candidates.map((a) => (
              <button
                key={a.id}
                className="wb-row w-full"
                onClick={() => {
                  const ids = [a.id, ...order.filter((x) => x !== a.id)];
                  reorder(ids);
                  localStorage.setItem("wb.order", ids.join(","));
                }}
              >
                <span className="truncate flex-1 text-left">{displayName(a)}</span>置顶
              </button>
            ))}
          <button
            className="wb-primary mt-4"
            disabled={!next || busy || !status || (!!login && !current) || api.isDemoMode()}
            onClick={() => setTarget(next)}
          >
            {busy ? "任务执行中，暂缓切换" : login && !current ? "请先匹配当前账号" : "预览切换"}
            <ArrowRight size={14} />
          </button>
        </section>
      </div>
      {sessions && <Recent />}
      {!!expiring.length && (
        <section className="wb-card">
          <h2>临期提醒</h2>
          {expiring.map((a) => (
            <Link className="wb-row" key={a.id} to="/credit-stats">
              <span className="flex-1 truncate">{displayName(a)}</span>
              <small>
                {credits[a.id].soonestExpireAt ? localDate(credits[a.id].soonestExpireAt!) : "日期待查"}
              </small>
              {points(credits[a.id].expiringSoonRemaining!)} 积分
            </Link>
          ))}
        </section>
      )}
      {target && (
        <SwitchAccountDialog
          open={!!target}
          account={target}
          onOpenChange={(open) => {
            if (!open) setTarget(null);
          }}
          onDone={refresh}
        />
      )}
    </div>
  );
}
