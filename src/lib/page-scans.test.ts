import { expect, it, vi } from "vitest";
import { pageScan, sessionScan } from "./page-scans";

it("shares an unfinished scan and retains the result across route changes", async () => {
  const read = vi.fn(async () => 42);
  const scan = pageScan(read, 15000);
  const first = scan.load();
  expect(scan.load()).toBe(first);
  await first;
  await scan.load();
  expect(read).toHaveBeenCalledTimes(1);
  expect(scan.snapshot().data).toBe(42);
});

it("keeps the last result visible after expiry and on failed refresh", async () => {
  const read = vi.fn(async () => 5);
  const scan = pageScan(read, 0);
  await scan.load();
  read.mockRejectedValueOnce(new Error("offline"));
  const next = scan.load();
  expect(scan.snapshot()).toMatchObject({ data: 5, loading: true });
  await next;
  expect(scan.snapshot()).toMatchObject({ data: 5, loading: false, error: "offline" });
  await scan.load();
  expect(scan.snapshot().error).toBeUndefined();
});

it("forces a new scan after writes and ignores older responses", async () => {
  let revision = 0;
  let finish!: (n: number) => void;
  const read = vi.fn(async () => 2).mockImplementationOnce(() => new Promise<number>(resolve => { finish = resolve; }));
  const scan = pageScan(read, 15000, () => revision);
  const old = scan.load();
  revision++;
  await scan.load();
  finish(1);
  await old;
  expect(scan.snapshot().data).toBe(2);
  await scan.refresh();
  expect(read).toHaveBeenCalledTimes(3);
});

it("separates session clients and regions", () => {
  expect(sessionScan("codebuddyIde", "cn")).not.toBe(sessionScan("codebuddyIde", "ai"));
  expect(sessionScan("workbuddy")).not.toBe(sessionScan("vscodeExt"));
});
