import { expect, it, vi } from "vitest";
import * as api from "@/lib/api";
import { useAccountsStore } from "./accounts";
import type { AccountMeta, CreditExpiry } from "@/lib/types";

vi.mock("@/lib/api", () => ({ getAccounts: vi.fn(), getCreditExpiry: vi.fn() }));

it("重新授权仅重查目标账号，旧授权迟到的 401 不得覆盖新结果", async () => {
  const accounts = [{ id: "a" }, { id: "b" }] as AccountMeta[];
  const old = { ok: false, error: "401" };
  const good = { ok: true, totalRemaining: 10 };
  const other = { ok: true, totalRemaining: 77 };
  useAccountsStore.setState({ accounts, creditMap: { a: old, b: other } });
  vi.mocked(api.getAccounts).mockResolvedValue({ accounts });
  let release!: (v: CreditExpiry) => void;
  vi.mocked(api.getCreditExpiry)
    .mockReturnValueOnce(new Promise((done) => { release = done; }))
    .mockResolvedValueOnce(good);
  const pending = useAccountsStore.getState().refreshCredits(["a"]);
  await useAccountsStore.getState().reconcileAccounts("a");
  release(old);
  await pending;
  expect(vi.mocked(api.getCreditExpiry).mock.calls).toEqual([["a"], ["a"]]);
  expect(useAccountsStore.getState().creditMap).toEqual({ a: good, b: other });
  expect(useAccountsStore.getState().creditLoadingMap.a).toBe(false);
});
