import { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Search } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useAccountsStore } from "@/stores/accounts";
import { displayName } from "@/lib/account-display";
import { accountVariant } from "@/lib/variant";
import { sessionScan } from "@/lib/page-scans";
import { matchesGroup } from "@/lib/workbench";
import type { SessionGroupSummary } from "@/lib/types";
import { useSessionsNavEnabled } from "@/lib/nav-prefs";

export function WorkspaceSearch() {
  const [open, toggle] = useState(false);
  const [query, setQuery] = useState("");
  const [groups, setGroups] = useState<SessionGroupSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const accounts = useAccountsStore((s) => s.accounts);
  const fetchAll = useAccountsStore((s) => s.fetchAll);
  const sessions = useSessionsNavEnabled();
  const navigate = useNavigate();
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        toggle((v) => !v);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!open) {
      setQuery("");
      setGroups([]);
      setLoading(false);
      return;
    }
    if (!accounts.length) void fetchAll();
    if (!sessions) return;
    let live = true;
    setLoading(true);
    const scans = [
      sessionScan("workbuddy"),
      sessionScan("codebuddyIde", "cn"),
      sessionScan("codebuddyIde", "ai"),
      sessionScan("vscodeExt"),
    ];
    void Promise.all(scans.map((scan) => scan.load())).then(() => {
      if (live) {
        setGroups(scans.flatMap((scan) => scan.snapshot().data?.groups ?? []));
        setLoading(false);
      }
    });
    return () => {
      live = false;
    };
  }, [open, sessions, fetchAll, accounts.length]);
  const results = groups
    .filter((g) => matchesGroup(g, query, "", ""))
    .slice(0, 60)
    .map((g) => [
      g.title + " · " + g.projectLabel + " · " + g.client,
      "/sessions?" +
        new URLSearchParams({
          client: g.client,
          scope: g.variantScope ?? g.groupVariant,
          group: g.groupId,
        }),
    ]);
  const routes = [
    ["工作台", "/"],
    ["账号管理", "/accounts"],
    ["Token 统计", "/token-stats"],
    ["积分统计", "/credit-stats"],
    ["API 密钥", "/keys"],
    ["设置", "/settings"],
  ];
  if (sessions) routes.push(["关联会话", "/sessions"]);
  const items = [
    ...routes,
    ...accounts.map((a) => [
      displayName(a) + " · " + (accountVariant(a) === "cn" ? "国内版" : "国际版"),
      "/accounts?focus=" + encodeURIComponent(a.id),
    ]),
  ].filter(([title]) => title.toLowerCase().includes(query.toLowerCase()));
  return (
    <>
      <button
        className="wb-control mb-3 w-full justify-between text-muted-foreground"
        onClick={() => toggle(true)}
      >
        <Search size={14} />
        快速查找 <span>Ctrl K</span>
      </button>
      <Dialog open={open} onOpenChange={toggle}>
        <DialogContent>
          <DialogTitle>查找页面、账号和会话</DialogTitle>
          <input
            autoFocus
            value={query}
            className="wb-control"
            placeholder="输入名称或项目…"
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="max-h-[45vh] overflow-y-auto">
            {[...items, ...results].slice(0, 60).map(([label, path]) => (
              <button
                className="block w-full truncate rounded-lg p-2 text-left text-sm hover:bg-muted"
                key={path}
                onClick={() => {
                  toggle(false);
                  navigate(path);
                }}
              >
                {label}
              </button>
            ))}
            {loading ? "读取会话中…" : !items.length && !results.length ? "没有匹配项" : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
export function DataTabs() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <div className="flex gap-2 px-8 pt-6">
      {[
        ["/token-stats", "Token 统计"],
        ["/credit-stats", "积分统计"],
      ].map(([path, label]) => (
        <button
          key={path}
          className="wb-control"
          aria-pressed={pathname === path}
          onClick={() => navigate(path)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
