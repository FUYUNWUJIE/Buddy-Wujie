import { describe, expect, it } from "vitest";
import { action, quota, startAction } from "./buddy";

describe("桌面助手", () => {
  const accounts = [{id:"cn"}, {id:"ai"}, {id:"team"}];
  it("跨档汇总，账号去重，企业不限量单独统计", () => {
    const q = quota([...accounts, accounts[0]], {
      cn:{ok:true,totalCapacity:500,totalRemaining:120.1},
      ai:{ok:true,totalCapacity:250,totalRemaining:40.2},
      team:{ok:true,unlimited:true,totalRemaining:null},
    });
    expect(q).toMatchObject({face:"160.3",capacity:750,unlimited:1,count:3,missing:0});
  });
  it("失败账号不作为零余额，待查总数带提示", () => {
    expect(quota(accounts,{cn:{ok:true,totalRemaining:0},ai:{ok:false}}))
      .toMatchObject({face:"≈0",missing:2,capacity:null});
    expect(quota(accounts,{}).face).toBe("—");
    expect(quota([{id:"team"}],{team:{ok:true,unlimited:true}}).face).toBe("不限量");
  });
  it("并发操作优先展示实际任务，结束后恢复其余任务", () => {
    const credit = startAction("get_credit_expiry");
    const link = startAction("copy_sessions_cross");
    expect(action()).toBe("正在关联会话");
    link?.();
    expect(action()).toBe("正在查询积分");
    credit?.();
    expect(action()).toBe("");
  });
});
