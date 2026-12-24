import type {
  AccountMeta,
  CreditExpiry,
  CreditStatistics,
  SessionGroupSummary,
  WbVariant,
} from "./types";
import { accountVariant } from "./variant";

export const strategies = {
  balance: "余额优先",
  expiry: "临期优先",
  spread: "使用比例最低",
  manual: "自定顺序",
};
export type Strategy = keyof typeof strategies;
export function rankAccounts(
  accounts: AccountMeta[],
  credits: Record<string, CreditExpiry>,
  variant: WbVariant,
  current: string | undefined,
  strategy: Strategy,
  order: string[] = [],
  now = Date.now(),
) {
  const eligible = accounts.filter((a) => {
    const c = credits[a.id];
    return (
      a.id !== current &&
      accountVariant(a) === variant &&
      !a.needsRelogin &&
      (a.refreshExpiresAt == null || a.refreshExpiresAt > now) &&
      (a.expiresAt == null || a.expiresAt > now) &&
      c?.ok &&
      (c.unlimited || (Number.isFinite(c.totalRemaining) && (c.totalRemaining ?? 0) > 0))
    );
  });
  function score(a: AccountMeta) {
    const c = credits[a.id];
    if (strategy === "manual") return order.includes(a.id) ? order.indexOf(a.id) : order.length;
    if (strategy === "expiry")
      return c.soonestExpireAt && c.soonestExpireAt > now ? c.soonestExpireAt : Number.MAX_VALUE;
    if (strategy === "spread")
      return c.unlimited ? -1 : c.totalCapacity ? -(c.totalRemaining ?? 0) / c.totalCapacity : 1;
    return c.unlimited ? -Number.MAX_VALUE : -(c.totalRemaining ?? 0);
  }
  return eligible.sort((a, b) => score(a) - score(b));
}

export function localDate(ms: number) {
  const d = new Date(ms);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
export function matchesGroup(group: SessionGroupSummary, query: string, from: string, to: string) {
  const date = localDate(group.latestActivityAt);
  const haystack = [group.title, group.projectLabel, ...group.accountNames].join(" ").toLowerCase();
  return (
    (!from || date >= from) &&
    (!to || date <= to) &&
    query
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .every((word) => haystack.includes(word))
  );
}
export function week(stats?: CreditStatistics, now = new Date()) {
  return Array.from({ length: 7 }, (_, i) => {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7 + i);
    const date = localDate(start.getTime());
    const point = stats?.daily.find((p) => p.date === date);
    const usage =
      stats?.coverageStartAt != null && stats.coverageStartAt <= start.getTime() && point
        ? point.usage
        : null;
    return { date, usage };
  });
}
export function forecast(days: ReturnType<typeof week>, balance: number) {
  const used = days.reduce((sum, d) => sum + (d.usage ?? 0), 0);
  return days.length === 7 && days.every((d) => d.usage != null) && used > 0
    ? Math.floor((balance * 7) / used)
    : null;
}
export function taskRunning(status?: string) {
  return ["running", "processing", "in_progress"].includes(status ?? "");
}
