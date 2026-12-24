import { useEffect, useRef, useState } from "react";
import { Layers3, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import * as api from "@/lib/api";
import { displayName } from "@/lib/account-display";
import { disableRule, enableRule, linkedEvent, useRule } from "@/lib/auto-link";
import { jobsFor, runBatch, type Job, type Result } from "@/lib/bulk-link";
import type { AccountMeta, Session } from "@/lib/types";
import { accountVariant, variantLabel } from "@/lib/variant";
import { useAccountsStore } from "@/stores/accounts";
import { SessionTreeList, TreeCheckbox } from "./session-tree";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Switch } from "./ui/switch";

function toggle(set: Set<string>, ids: string[]) {
  const next = new Set(set);
  const clear = ids.every(id => set.has(id));
  ids.forEach(id => clear ? next.delete(id) : next.add(id));
  return next;
}
const label = (a: AccountMeta) => displayName(a) + " · " + variantLabel(accountVariant(a));

export function BulkLinkDialog({ disabled, refresh }: { disabled: boolean; refresh: () => void }) {
  const accounts = useAccountsStore(s => s.accounts);
  const rule = useRule();
  const [open, setOpen] = useState(false);
  const [sourceId, setSource] = useState("");
  const [sessions, setSessions] = useState<Session[]>([]);
  const [selected, setSelected] = useState(new Set<string>());
  const [expanded, setExpanded] = useState(new Set<string>());
  const [targets, setTargets] = useState(new Set<string>());
  const [auto, setAuto] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [step, setStep] = useState<"select" | "confirm" | "results">("select");
  const [progress, setProgress] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [retry, setRetry] = useState<Job[]>([]);
  const serial = useRef(0);
  const guard = useRef(false);
  const busy = !!progress;
  const source = accounts.find(a => a.id === sourceId);
  const options = accounts.filter(a => a.id !== sourceId && a.uid && !(source?.uid === a.uid && accountVariant(source) === accountVariant(a)));
  const chosen = options.filter(a => targets.has(a.id));
  const eligible = sessions.filter(s => s.hasHistory);
  const jobs = jobsFor(sourceId, chosen.map(a => a.id), [...selected]);
  const name = (id: string) => {
    const a = accounts.find(item => item.id === id);
    return a ? label(a) : "账号已移除";
  };
  useEffect(() => {
    window.addEventListener(linkedEvent, refresh);
    return () => window.removeEventListener(linkedEvent, refresh);
  }, [refresh]);

  async function choose(id: string) {
    const request = ++serial.current;
    setSource(id);
    setSelected(new Set());
    setExpanded(new Set());
    setTargets(new Set());
    setAuto(false);
    setSessions([]);
    setError("");
    setLoading(!!id);
    if (!id) return;
    try {
      const data = await api.listAccountSessions(id, "workbuddy");
      if (serial.current !== request) return;
      const rows = data.sessions.map(s => ({ ...s, cwd: s.cwd ?? "" }));
      setSessions(rows);
      setSelected(new Set(rows.filter(s => s.hasHistory).map(s => s.id)));
    } catch (e) {
      if (serial.current === request) setError(api.asError(e));
    } finally {
      if (serial.current === request) setLoading(false);
    }
  }
  function changeOpen(next: boolean) {
    if (guard.current) return;
    setOpen(next);
    setStep("select");
    setResults([]);
    setRetry([]);
    void choose("");
  }

  async function submit(batch: Job[]) {
    if (!source || !batch.length || guard.current || api.isDemoMode()) return;
    if (chosen.length !== targets.size || batch.some(job => !chosen.some(a => a.id === job.target))) {
      toast.error("账号列表已变更，请重新选择目标账号");
      return;
    }
    guard.current = true;
    try {
      const rows = await runBatch(batch,
        job => api.copySessionsCross(source.id, job.target, job.ids, true),
        (job, i) => setProgress(`正在关联 ${i + 1} / ${batch.length} · ${name(job.target)}`));
      const failed = rows.filter(row => row.failed.length).map(row => ({ target: row.target, ids: row.failed }));
      setRetry([...failed, ...batch.slice(rows.length)]);
      setResults(rows);
      setStep("results");
      refresh();
      if (auto && !failed.length && rows.length === batch.length && rows.every(r => !r.message)) {
        enableRule(source, chosen, sessions.map(s => s.id));
        toast.success("已开启新增会话自动关联");
      }
    } catch (e) { toast.error(api.asError(e)); }
    finally { setProgress(""); guard.current = false; }
  }

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <Button size="sm" disabled={disabled} className="bg-brand text-brand-foreground hover:bg-brand/90">
        <Layers3 />一键关联{rule && <span className="text-xs">· {rule.error ? "需检查" : "自动"}</span>}
      </Button>
    </DialogTrigger>
    <DialogContent showCloseButton={!busy} className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-xl">
      <DialogHeader>
        <DialogTitle>{step === "results" ? "关联结果" : step === "confirm" ? "确认关联范围" : "一键关联会话"}</DialogTitle>
        <DialogDescription>WorkBuddy · 复制会话到所选账号，保留目标已有内容。</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 space-y-4 overflow-y-auto px-1 py-1 text-sm">
        {busy ? <p role="status" className="flex items-center justify-center gap-2 py-10"><Loader2 className="size-4 animate-spin" />{progress}</p>
        : step === "select" ? <>
          {rule && <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-xs">
            <div className="flex items-center justify-between gap-3"><strong>新增会话自动关联已开启</strong>
              <Button variant="outline" size="sm" onClick={disableRule}>关闭自动关联</Button></div>
            <p>{name(rule.source)} → {rule.targets.map(name).join("、")}</p>
            {rule.error && <p className="text-amber-600">{rule.error}</p>}
          </div>}
          <div className="space-y-2">
            <p className="font-medium">来源账号</p>
            <Select value={sourceId} onValueChange={id => void choose(id)}>
              <SelectTrigger className="w-full" aria-label="来源账号"><SelectValue placeholder="选择要复制会话的账号" /></SelectTrigger>
              <SelectContent>{accounts.map(a => <SelectItem key={a.id} value={a.id} disabled={!a.uid}>{label(a)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {source && (loading ? <p role="status">正在读取会话…</p> : error ?
            <div role="alert">{error} <Button size="sm" variant="outline" onClick={() => void choose(sourceId)}>重试</Button></div> : <>
            <div className="space-y-2">
              <div className="flex items-center justify-between"><strong className="font-medium">来源会话</strong>
                <button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setSelected(toggle(selected, eligible.map(s => s.id)))}>
                  {selected.size && selected.size === eligible.length ? "取消全选" : "全选会话"} · {selected.size}/{eligible.length}
                </button>
              </div>
              {eligible.length ? <SessionTreeList sessions={eligible} selected={selected} expanded={expanded}
                onToggleExpanded={id => setExpanded(toggle(expanded, [id]))}
                onToggleSession={id => setSelected(toggle(selected, [id]))}
                onToggleGroup={ids => setSelected(toggle(selected, ids))}
                className="max-h-44 overflow-y-auto rounded-lg border p-2" /> : <p className="text-muted-foreground">没有可复制的会话</p>}
              {sessions.length > eligible.length && <p className="text-xs text-muted-foreground">{sessions.length - eligible.length} 个会话缺少正文，已排除。</p>}
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <strong className="font-medium">目标账号</strong>
                {!!options.length && <label className="flex cursor-pointer items-center gap-2 text-xs">
                  <TreeCheckbox allOn={chosen.length === options.length} someOn={chosen.length > 0 && chosen.length < options.length}
                    onChange={() => setTargets(toggle(targets, options.map(a => a.id)))} ariaLabel="全选目标账号" />
                  全选账号 · {chosen.length}/{options.length}
                </label>}
              </div>
              {options.length ? <div className="grid max-h-44 gap-1 overflow-auto rounded-lg border p-1 sm:grid-cols-2">
                {options.map(a => <label key={a.id} className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-2 hover:bg-muted">
                  <input type="checkbox" className="size-3.5 shrink-0 accent-primary" checked={targets.has(a.id)} onChange={() => setTargets(toggle(targets,[a.id]))} />
                  <span className="truncate" title={label(a)}>{displayName(a)}</span>
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground">{variantLabel(accountVariant(a))}</span>
                </label>)}
              </div> : <p className="text-muted-foreground">没有其他可用账号</p>}
            </div>
            {!rule && (api.isDesktop() || api.isDemoMode()) && <label className="flex items-center justify-between gap-4">
              <span>自动关联后续新增会话<span className="mt-1 block text-xs text-muted-foreground">桌面主窗口运行时每分钟检查。仅复制新增会话，已有副本请用同步功能。</span></span>
              <Switch checked={auto} onCheckedChange={setAuto} aria-label="自动关联后续新增会话" />
            </label>}
          </>)}
        </> : step === "confirm" ? <>
          <div className="rounded-lg border bg-muted/30 p-4">
            <p className="font-medium">{name(sourceId)} · {selected.size} 个会话</p>
            <p className="my-2 text-xs text-muted-foreground">复制到以下 {chosen.length} 个账号，最多创建 {chosen.length * selected.size} 份副本</p>
            {chosen.map(a => <p className="py-1" key={a.id}>{label(a)}</p>)}
          </div>
          <p>目标账号将能查看完整会话内容。请确认这些账号都有权访问。</p>
          <p className="text-xs text-muted-foreground">跳过已有的关联副本和正文相同的会话，不覆盖、不合并。{auto && "全部成功后将自动关联来源账号今后新增的会话，可在此关闭。"}</p>
          {chosen.some(a => source && accountVariant(a) !== accountVariant(source)) && <p className="text-xs text-amber-600">已选择跨国内版与国际版复制，请核对目标账号。</p>}
          {api.isDemoMode() && <p>演示模式仅预览，不会复制会话。</p>}
        </> : <>
          {results.map(r => <div className="space-y-1 rounded-lg border p-3" key={r.target}>
            <p className="font-medium">{name(r.target)}</p>
            <p className="text-xs text-muted-foreground">新建 {r.copied} · 已关联 {r.linked} · 重复跳过 {r.duplicates} · 失败 {r.failed.length}</p>
            {r.message && <p className="break-words text-xs text-destructive">{r.message}</p>}
          </div>)}
          {results.some(r => r.recovery) && <p role="alert">已暂停后续账号的写入。请先恢复未完成的操作。</p>}
          {auto && !rule && <p>尚未启用自动关联，请处理失败项后重试。</p>}
        </>}
      </div>
      {!busy && <DialogFooter className="items-center sm:justify-between">
        <span className="text-xs text-muted-foreground">{step === "results" ? `待处理 ${retry.reduce((n, j) => n + j.ids.length, 0)} 项` : `${selected.size} 个会话 × ${chosen.length} 个账号`}</span>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => step === "confirm" ? setStep("select") : changeOpen(false)}>{step === "confirm" ? "返回" : step === "results" ? "完成" : "取消"}</Button>
          {step === "select" && <Button disabled={!source || !jobs.length} onClick={() => setStep("confirm")}>下一步</Button>}
          {step === "confirm" && <Button disabled={api.isDemoMode() || !jobs.length || !source || chosen.length !== targets.size} onClick={() => void submit(jobs)}>确认关联</Button>}
          {step === "results" && retry.length > 0 && <Button onClick={() => void submit(retry)}><RefreshCw />重试待处理项</Button>}
        </div>
      </DialogFooter>}
    </DialogContent>
  </Dialog>;
}
