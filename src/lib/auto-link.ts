import { useEffect, useSyncExternalStore } from "react";
import { toast } from "sonner";
import * as api from "./api";
import { advanceRule, nextJobs, runBatch, type Rule } from "./bulk-link";
import type { AccountMeta } from "./types";

const key = "buddyswitch.auto-link.v1";
export const linkedEvent = "buddyswitch:linked";
type Saved = Rule & { identities: string[]; error?: string };
const listeners = new Set<() => void>();
const desktop = typeof window !== "undefined" && api.isDesktop() && !api.isDemoMode();
const identity = (a: AccountMeta) => JSON.stringify([a.id, a.uid, a.variant ?? "cn"]);

function read(): Saved | null {
  if (!desktop) return null;
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    if (value?.source && [value.targets, value.seen, value.pending, value.identities].every(Array.isArray)) return value;
  } catch { /* 没有可用配置时保持关闭 */ }
  return null;
}
let current = read();
function save(rule: Saved | null) {
  if (!desktop) throw new Error("自动关联仅在桌面版可用");
  if (rule) localStorage.setItem(key, JSON.stringify(rule));
  else localStorage.removeItem(key);
  current = rule;
  listeners.forEach(fn => fn());
}
export function useRule() {
  return useSyncExternalStore(fn => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }, () => current);
}
export function enableRule(source: AccountMeta, targets: AccountMeta[], seen: string[]) {
  if (current) throw new Error("请先关闭已有的自动关联规则");
  save({ source: source.id, targets: targets.map(a => a.id), seen, pending: [],
    identities: [source, ...targets].map(identity) });
}
export function disableRule() {
  try { save(null); } catch (error) { toast.error(api.asError(error)); }
}

let checking = false;
async function scan() {
  const rule = current;
  if (!rule || checking) return;
  checking = true;
  try {
    const { accounts } = await api.getAccounts();
    const ids = [rule.source, ...rule.targets];
    if (!rule.targets.length || ids.some((id, i) => {
      const account = accounts.find(a => a.id === id);
      return !account || !account.uid || identity(account) !== rule.identities[i];
    })) throw new Error("账号已变更，自动关联暂停。请关闭规则并重新选择账号。");
    const data = await api.listAccountSessions(rule.source, "workbuddy");
    if (current !== rule) return;
    if (!data.linkedIds) throw new Error("无法确认关联状态，稍后重试");
    const linked = new Set(data.linkedIds);
    const available = data.sessions.filter(s => s.hasHistory).map(s => s.id);
    const baseline = { ...rule, seen: [...new Set([...rule.seen, ...available.filter(id => linked.has(id))])] };
    const jobs = nextJobs(baseline, available);
    if (!jobs.length) {
      if (baseline.seen.length !== rule.seen.length || rule.error) save({ ...baseline, error: undefined });
      return;
    }
    const results = await runBatch(jobs, job => api.copySessionsCross(rule.source, job.target, job.ids, true),
      undefined, () => current !== rule);
    if (current !== rule) return;
    const next = advanceRule(baseline, jobs, results);
    const issue = results.find(r => r.message)?.message;
    save({ ...next, identities: rule.identities, error: issue });
    const count = results.reduce((sum, result) => sum + result.copied, 0);
    if (count) {
      toast.success(`已自动关联 ${count} 份会话副本`);
      window.dispatchEvent(new Event(linkedEvent));
    }
  } catch (error) {
    if (current === rule) {
      try { save({ ...rule, error: api.asError(error) }); }
      catch { toast.error("自动关联状态无法保存，请检查本地存储"); }
    }
  } finally { checking = false; }
}

export function useAutoLink() {
  useEffect(() => {
    if (!desktop) return;
    const initial = window.setTimeout(scan, 5000);
    const timer = window.setInterval(scan, 60000);
    return () => { clearTimeout(initial); clearInterval(timer); };
  }, []);
}
