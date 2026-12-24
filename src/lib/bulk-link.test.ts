import { describe, expect, it } from "vitest";
import { advanceRule, jobsFor, nextJobs, runBatch, summarize, type Rule } from "./bulk-link";

const rule: Rule = {source: "a", targets: ["b","c"], seen: ["old"], pending: []};
const jobs = jobsFor("a", rule.targets, ["new"]);

describe("批量关联", () => {
  it("排除来源和空值，按账号及会话去重", () => {
    expect(jobsFor("a", ["b","a","b","","c"], ["","new","new"])).toEqual(jobs);
    expect(jobsFor("a", ["b"], [])).toEqual([]);
  });
  it("同时显示成功、已有、重复与缺失结果", () => {
    const result = summarize({target:"b", ids:["1","2","3","4"]}, {
      copied:[{id:"1",newId:"x",groupId:"g",backup:null}],
      alreadyLinked:[{id:"2",sessionId:"y",groupId:"h"}], duplicates:["3"],
    });
    expect(result).toMatchObject({copied:1,linked:1,duplicates:1,failed:["4"]});
  });
  it("按目标顺序写入，单一账号失败不影响其他账号", async () => {
    const calls: string[] = [];
    const results = await runBatch(jobs, async job => {
      calls.push(job.target);
      if (job.target === "b") throw new Error("客户端运行中");
      return { duplicates:job.ids };
    });
    expect(calls).toEqual(["b","c"]);
    expect(results.map(r => r.failed)).toEqual([["new"],[]]);
    const next = advanceRule(rule, jobs, results);
    expect(nextJobs(next, ["old","new"])).toEqual([jobs[0]]);
    expect(nextJobs(next, [])).toEqual([]);
  });
  it("需要恢复时停止并保留未处理账号", async () => {
    const results = await runBatch(jobs, async () => ({needsRecovery:true}));
    expect(results).toHaveLength(1);
    expect(nextJobs(advanceRule(rule,jobs,results),["new"])).toEqual(jobs);
  });
  it("已处理的会话不自动重新关联，新增会话按目标分发", async () => {
    const results = await runBatch(jobs, async job => ({duplicates:job.ids}));
    const updated = advanceRule(rule,jobs,results);
    expect(nextJobs(updated,["new","old","later"])).toEqual(jobsFor("a",["b","c"],["later"]));
  });
  it("规则关闭后不再开始下一个目标", async () => {
    let cancelled = false;
    const results = await runBatch(jobs, async () => { cancelled = true; return {}; }, undefined, () => cancelled);
    expect(results).toHaveLength(1);
  });
});
