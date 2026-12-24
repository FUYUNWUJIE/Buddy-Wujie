import type {AccountMeta, CreditExpiry} from "./types";

const labels: Record<string, string> = {
  copy_sessions_cross: "正在关联会话", copy_sessions: "正在复制会话",
  copy_linked_sessions: "正在关联会话", add_session_group_member: "正在添加关联",
  session_sync_cross: "正在同步会话", checkin: "正在签到", checkin_all: "正在批量签到",
  import_accounts: "正在导入账号", export_accounts: "正在导出账号",
  get_credit_expiry: "正在查询积分",
};
const actions = new Map<symbol, string>();
const watchers = new Set<() => void>();
export const subscribe = (fn: () => void) => { watchers.add(fn); return () => { watchers.delete(fn); }; };
export const action = () => [...actions.values()].find(v => v !== labels.get_credit_expiry) || actions.values().next().value || "";
export function startAction(cmd: string) {
  const label = labels[cmd] || (cmd.startsWith("sync_session_group") ? "正在同步会话" :
    /^switch_.*account$/.test(cmd) ? "正在切换账号" : "");
  if (!label) return;
  const key = Symbol();
  actions.set(key,label);
  watchers.forEach(fn => fn());
  return () => { actions.delete(key); watchers.forEach(fn => fn()); };
}

export const points = (n: number) => n.toLocaleString("zh-CN", {maximumFractionDigits:2});
export function quota(accounts: Pick<AccountMeta,"id">[], map: Record<string,CreditExpiry>) {
  let remaining = 0, capacity = 0, available = 0, unlimited = 0, missingCapacity = false;
  const ids = new Set(accounts.map(a => a.id));
  for (const id of ids) {
    const credit = map[id];
    if (!credit?.ok) continue;
    if (credit.unlimited) { unlimited++; continue; }
    if (credit.totalRemaining == null || !Number.isFinite(credit.totalRemaining)) continue;
    remaining += credit.totalRemaining;
    available++;
    if (credit.totalCapacity == null || !Number.isFinite(credit.totalCapacity)) missingCapacity = true;
    else capacity += credit.totalCapacity;
  }
  const missing = ids.size - available - unlimited;
  const amount = available ? points(remaining) : unlimited ? "不限量" : "—";
  return { amount, missing, unlimited, available, count: ids.size,
    capacity: missingCapacity ? null : capacity, remaining,
    face: available && missing ? "≈" + amount : amount };
}

export type BuddyInfo = {
  quota: ReturnType<typeof quota>;
  current: string;
  balance: string;
  task: string;
  low: boolean;
  active: boolean;
  updating: boolean;
  time: string;
};
export const emptyInfo: BuddyInfo = {
  quota: quota([], {}), current: "", balance: "—", task: "正在读取状态",
  low: false, active: false, updating: false, time: "",
};
export const channelName = "buddyswitch-pet-v1";
export const enabledKey = "buddy.visible";
export const nameKey = "buddy.name";
export const positionKey = "buddy.position";
