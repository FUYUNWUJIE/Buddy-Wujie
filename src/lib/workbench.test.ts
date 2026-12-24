import { describe, expect, it } from "vitest";
import { forecast, localDate, matchesGroup, rankAccounts, taskRunning, week } from "./workbench";
import type { AccountMeta, CreditStatistics, SessionGroupSummary } from "./types";

describe("工作台", () => {
  const accounts = [
    { id: "a" },
    { id: "b" },
    { id: "expired", expiresAt: 1 },
    { id: "ai", variant: "ai" },
    { id: "bad", needsRelogin: true },
    { id: "empty" },
    { id: "unknown" },
  ].map(
    (a) =>
      ({
        uid: null,
        email: null,
        nickname: null,
        enterpriseName: null,
        expiresAt: null,
        refreshExpiresAt: null,
        refreshedAt: null,
        createdAt: null,
        needsRelogin: false,
        needsReloginReason: null,
        ...a,
        variant: a.variant === "ai" ? "ai" : "cn",
      }) satisfies AccountMeta,
  );
  const credits = Object.fromEntries(
    accounts.map(({ id }) => [
      id,
      {
        ok: id !== "unknown",
        totalRemaining: id === "empty" ? 0 : id === "a" ? 100 : 80,
        totalCapacity: id === "b" ? 80 : 200,
        soonestExpireAt: id === "b" ? 300 : 400,
      },
    ]),
  );
  it("排除不同地区、余额缺失、耗尽、过期或需登录的账号", () => {
    expect(
      rankAccounts(accounts, credits, "cn", undefined, "balance", [], 100).map((a) => a.id),
    ).toEqual(["a", "b"]);
    expect(rankAccounts(accounts, credits, "cn", "a", "balance", [], 100).map((a) => a.id)).toEqual([
      "b",
    ]);
  });
  for (const strategy of ["manual", "spread", "expiry"] as const)
    it("推荐策略 " + strategy, () => {
      expect(rankAccounts(accounts, credits, "cn", undefined, strategy, ["b"], 100)[0]?.id).toBe("b");
    });
  it("预测只覆盖七个完整自然日，样本不完整或零消耗时不推算", () => {
    const today = new Date(2026, 0, 4, 15);
    const input = week(undefined, today).map(({ date }) => ({ date, usage: 10 }));
    const samples = week({ coverageStartAt: 1, daily: input } as CreditStatistics, today);
    expect(samples[0].date).toBe("2025-12-28");
    expect(samples[6].date).toBe("2026-01-03");
    expect(forecast(samples, 100)).toBe(10);
    expect(forecast(samples.slice(1), 100)).toBeNull();
    expect(
      forecast(
        samples.map((p) => ({ ...p, usage: 0 })),
        100,
      ),
    ).toBeNull();
  });
  it("组合检索支持账号、项目、标题和日期边界", () => {
    const stamp = Date.now();
    const group = {
      latestActivityAt: stamp,
      title: "设计",
      projectLabel: "Web",
      accountNames: ["账户二"],
    } as SessionGroupSummary;
    expect(matchesGroup(group, "web 账户二 设计", localDate(stamp), localDate(stamp))).toBe(true);
    expect(matchesGroup(group, "web", "2099-01-01", "")).toBe(false);
  });
  it("仅明确执行中的状态触发暂缓", () => {
    expect(["running", "processing", "in_progress"].every(taskRunning)).toBe(true);
    expect(taskRunning("completed")).toBe(false);
    expect(taskRunning("active")).toBe(false);
  });
});
