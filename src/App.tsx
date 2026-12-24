import Workspace from "@/pages/Workspace";
import Keys from "@/pages/Keys";
import {DataTabs, WorkspaceSearch} from "@/components/workspace-search";
import {LayoutDashboard,KeyRound} from "lucide-react";
import { sessionScan, tokenScan } from "@/lib/page-scans";
import { useEffect, useState } from "react";
import { useLocation, BrowserRouter, HashRouter, Navigate, NavLink, Outlet, Route, Routes } from "react-router-dom";
import { ArrowUp, Link2, Loader2, MessagesSquare, Settings, User } from "lucide-react";

import { cn } from "@/lib/utils";
import * as api from "@/lib/api";
import AccountsPage from "@/pages/AccountsPage";
import SessionsPage from "@/pages/SessionsPage";
import CreditStatsPage from "@/pages/CreditStatsPage";
import TokenStatsPage from "@/pages/TokenStatsPage";
import SettingsPage from "@/pages/SettingsPage";
import { StatusDot, AppIconMark } from "@/components/product-marks";
import { BuddyHost } from "@/components/buddy-host";
import { UpdateInstallDialog } from "@/components/update-install-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { WindowTitlebar, useWindowMaximized } from "@/components/window-titlebar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { demoModeEnabled, pagesDemoHostingEnabled } from "@/lib/demo-mode";
import { useSessionsNavEnabled } from "@/lib/nav-prefs";
import { useCreditAutoRefresh } from "@/lib/use-credit-auto-refresh";
import { useAutoLink } from "@/lib/auto-link";
import { useRotateDeferredNotice } from "@/lib/use-rotate-deferred-notice";
import { useUpdateState } from "@/lib/use-update-state";
import { useWorkbuddyStatusRefresh } from "@/lib/use-workbuddy-status-refresh";
import { useAccountsStore } from "@/stores/accounts";

function UpdateCenter({ running }: { running: boolean | undefined }) {
  const version = useAccountsStore((s) => s.status?.version);
  const snapshot = useUpdateState();
  const [dialogOpen, setDialogOpen] = useState(false);

  // 阶段由 Rust 更新服务经 `update-state` 推送（托盘同源），前端不再轮询检查。
  // 已知目标版本时，检查中 / 失败也要保留入口，与托盘「升级到 vX / 点击重试」对齐。
  const hasKnownTarget = Boolean(snapshot.latest);
  const hasUpdate = !demoModeEnabled && (
    snapshot.phase === "available" ||
    snapshot.phase === "downloading" ||
    snapshot.phase === "readyToRestart" ||
    (hasKnownTarget && (snapshot.phase === "error" || snapshot.phase === "checking")));
  const updateHint =
    snapshot.phase === "downloading"
      ? snapshot.percent === null
        ? "正在下载更新…"
        : `正在下载更新 ${snapshot.percent}%`
      : snapshot.phase === "readyToRestart"
        ? "重启以完成升级"
        : snapshot.phase === "error"
          ? "更新失败，点击重试"
          : snapshot.phase === "checking"
            ? "正在检查…"
            : "更新";

  return (
    <>
      <section className="mt-auto border-t border-sidebar-border px-2 pt-3 text-xs">
        <div className="flex items-center gap-2 text-[13px] text-sidebar-foreground">
          <StatusDot on={Boolean(running)} />
          <span className="min-w-0 flex-1 truncate">WorkBuddy</span>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <BuddyHost />
            <span className="text-sidebar-foreground/50">v{version || "?"}</span>
            {hasUpdate && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    className="size-5 rounded-full p-0"
                    aria-label={updateHint}
                    onClick={() => setDialogOpen(true)}
                  >
                    {snapshot.phase === "downloading" || snapshot.phase === "checking" ? (
                      <Loader2 className="size-3 animate-spin" strokeWidth={2.5} aria-hidden="true" />
                    ) : (
                      <ArrowUp className="size-3" strokeWidth={2.5} aria-hidden="true" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">{updateHint}</TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>
      </section>
      <UpdateInstallDialog open={dialogOpen} onOpenChange={setDialogOpen} />
    </>
  );
}

function Layout() {
  const location=useLocation();
  const running = useAccountsStore((s) => s.status?.running);
  const desktop = api.isDesktop();
  const isMac = typeof navigator !== "undefined" && navigator.userAgent.includes("Macintosh");
  const hasUnifiedTitleBar = desktop && isMac;
  /** Windows / Linux 桌面端：无边框透明窗口，自绘圆角外壳与窗口控制按钮。 */
  const hasCustomChrome = desktop && !isMac;
  const maximized = useWindowMaximized(hasCustomChrome);
  const sessionsNavEnabled = useSessionsNavEnabled();
  useEffect(() => {
    if (!desktop && !demoModeEnabled) return;
    const groups = window.setTimeout(() => {
      if (sessionsNavEnabled) void sessionScan("workbuddy").load();
    }, 450);
    const stats = window.setTimeout(() => void tokenScan.load(), 950);
    return () => {
      clearTimeout(groups);
      clearTimeout(stats);
    };
  }, [desktop, sessionsNavEnabled]);
  useCreditAutoRefresh();
  useAutoLink();
  useWorkbuddyStatusRefresh();
  useRotateDeferredNotice();

  // 透明窗口：圆角之外的区域要真正透出桌面，所以 body 不能铺底色。
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("app-frameless", hasCustomChrome);
    return () => root.classList.remove("app-frameless");
  }, [hasCustomChrome]);

  const sidebar = (
    <aside
      className={cn(
        "flex min-h-0 w-[220px] shrink-0 flex-col bg-sidebar px-3 pb-4",
        hasCustomChrome ? "pt-4" : "border-r border-sidebar-border pt-4",
        hasUnifiedTitleBar && "border-r border-sidebar-border pt-20",
      )}
    >
      <div className="flex items-center gap-2.5 px-1 pb-5">
          <AppIconMark size={36} className="drop-shadow-sm" />
          <div className="min-w-0">
            <div
              className="truncate text-[15px] leading-5 tracking-[-0.02em] text-sidebar-foreground/90"
              style={{
                fontFamily: '"Bricolage Grotesque Variable", "SF Pro Display", ui-sans-serif, sans-serif',
                fontWeight: 640,
              }}
            >
              BuddySwitch <span className="text-[10px] text-brand">5.0 预览</span>
            </div>
            {demoModeEnabled && (
              <Badge variant="secondary" className="mt-1 h-5 border-0 px-1.5 text-[10px] text-sidebar-foreground/60 shadow-none">
                演示模式
              </Badge>
            )}
          </div>
        </div>
        <WorkspaceSearch/>
        <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto" aria-label="主导航">
          <NavLink
            to="/"
            end
            className={({ isActive }) =>
              cn(
                "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring/50",
                isActive
                  ? "bg-foreground/[0.06] font-medium text-foreground"
                  : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
              )
            }
          >
            <LayoutDashboard className="size-4" />
            工作台
          </NavLink>
          <NavLink
            to="/accounts"
            end
            className={({ isActive }) =>
              cn(
                "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring/50",
                isActive
                  ? "bg-foreground/[0.06] font-medium text-foreground"
                  : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
              )
            }
          >
            <User className="size-4" />
            账号管理
          </NavLink>
          {sessionsNavEnabled && (
            <NavLink
              to="/sessions"
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring/50",
                  isActive
                    ? "bg-foreground/[0.06] font-medium text-foreground"
                    : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
                )
              }
            >
              <Link2 className="size-4" />
              关联会话
            </NavLink>
          )}
          <NavLink to="/token-stats" className={({isActive})=>cn("flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm hover:bg-foreground/[0.04]",isActive || location.pathname.endsWith("/credit-stats") ? "bg-foreground/[0.06] font-medium":"text-muted-foreground")}><MessagesSquare className="size-4"/>数据中心</NavLink>
          <NavLink to="/keys" className={({isActive})=>cn("flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm hover:bg-foreground/[0.04]",isActive?"bg-foreground/[0.06] font-medium":"text-muted-foreground")}><KeyRound className="size-4"/>API 密钥</NavLink>
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              cn(
                "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring/50",
                isActive
                  ? "bg-foreground/[0.06] font-medium text-foreground"
                  : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
              )
            }
          >
            <Settings className="size-4" />
            设置
          </NavLink>
        </nav>
        {api.isWebui() && !demoModeEnabled ? null : <UpdateCenter running={running} />}
    </aside>
  );

  const scrollArea = (
    <main
      className={cn(
        "min-w-0 flex-1 overflow-y-auto bg-background overscroll-contain",
        hasUnifiedTitleBar && "pt-16 [&>div]:pt-4",
      )}
    >
      <Outlet />
    </main>
  );

  if (hasCustomChrome) {
    return (
      <div className="flex h-screen min-h-0 overflow-hidden bg-transparent">
        <div
          className={cn(
            "flex h-full min-h-0 w-full overflow-hidden bg-sidebar",
            maximized ? "rounded-none" : "rounded-[18px] border border-border",
          )}
        >
          {sidebar}
          <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !maximized && "pb-2 pr-2")}>
            <WindowTitlebar maximized={maximized} />
            <div
              className={cn(
                "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background",
                !maximized && "rounded-[14px] border border-border",
              )}
            >
              {scrollArea}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen min-h-0 overflow-hidden bg-background">
      {hasUnifiedTitleBar ? (
        <div
          data-tauri-drag-region
          className="fixed inset-x-0 top-0 z-50 h-8"
          aria-hidden="true"
        />
      ) : null}
      {sidebar}
      {scrollArea}
    </div>
  );
}

export default function App() {
  const Router = pagesDemoHostingEnabled ? HashRouter : BrowserRouter;

  return (
    <TooltipProvider delayDuration={250}>
      <Router>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Workspace />} />
            <Route path="/accounts" element={<AccountsPage />} />
            <Route path="/sessions" element={<SessionsPage />} />
            <Route path="/credit-stats" element={<><DataTabs/><CreditStatsPage /></>} />
            <Route path="/token-stats" element={<><DataTabs/><TokenStatsPage /></>} />
            <Route path="/keys" element={<Keys />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        <Toaster />
      </Router>
    </TooltipProvider>
  );
}
