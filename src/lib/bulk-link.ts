import type { SessionCopyReport } from "./types";

export type Job = { target: string; ids: string[] };
export type Result = Job & {
  copied: number;
  linked: number;
  duplicates: number;
  failed: string[];
  message: string;
  recovery: boolean;
};

export function jobsFor(source: string, targets: string[], ids: string[]): Job[] {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!source || !unique.length) return [];
  return [...new Set(targets)].filter(t => t && t !== source).map(target => ({ target, ids: unique }));
}

export function summarize(job: Job, report: SessionCopyReport): Result {
  const pending = new Set(job.ids);
  const count = (ids: string[]) => ids.filter(id => pending.delete(id)).length;
  const copied = count((report.copied ?? []).map(item => item.id));
  const linked = count((report.alreadyLinked ?? []).map(item => item.id));
  const duplicates = count(report.duplicates ?? []);
  const message = report.needsRecovery ? "有未完成的写入，请先恢复会话操作"
    : report.error || report.errors?.[0]?.error || (pending.size ? "未收到完整结果" : "");
  return { ...job, copied, linked, duplicates, failed: [...pending], message, recovery: !!report.needsRecovery };
}

// 后端在复制过程中持有档位锁，目标逐个执行。恢复未完成时停止后续写入。
let running = false;
export async function runBatch(
  jobs: Job[],
  copy: (job: Job) => Promise<SessionCopyReport>,
  progress?: (job: Job, index: number) => void,
  cancelled?: () => boolean,
) {
  if (running) throw new Error("正在关联其他会话，请稍后重试");
  running = true;
  const results: Result[] = [];
  try {
    for (const job of jobs) {
      if (cancelled?.()) break;
      progress?.(job, results.length);
      let report: SessionCopyReport;
      try {
        report = await copy(job);
      } catch (error) {
        report = { error: error instanceof Error ? error.message : String(error) };
      }
      results.push(summarize(job, report));
      if (report.needsRecovery) break;
    }
    return results;
  } finally {
    running = false;
  }
}

export type Rule = { source: string; targets: string[]; seen: string[]; pending: Job[] };

// 每个目标单独记录待重试项。已完成的会话即使手动解除关联也不会被自动补回。
export function nextJobs(rule: Rule, available: string[]) {
  const seen = new Set(rule.seen);
  const current = new Set(available);
  const fresh = available.filter(id => !seen.has(id));
  return rule.targets.flatMap(target => {
    const retry = rule.pending.find(job => job.target === target)?.ids ?? [];
    return jobsFor(rule.source, [target], [...retry.filter(id => current.has(id)), ...fresh]);
  });
}

export function advanceRule(rule: Rule, jobs: Job[], results: Result[]): Rule {
  const pending = rule.targets.flatMap(target => {
    const old = rule.pending.find(job => job.target === target)?.ids ?? [];
    const job = jobs.find(item => item.target === target);
    const result = results.find(item => item.target === target);
    const ids = new Set([...old, ...(job?.ids ?? [])]);
    result?.ids.forEach(id => ids.delete(id));
    result?.failed.forEach(id => ids.add(id));
    return ids.size ? [{ target, ids: [...ids] }] : [];
  });
  return { ...rule, seen: [...new Set([...rule.seen, ...jobs.flatMap(job => job.ids)])], pending };
}
