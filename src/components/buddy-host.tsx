import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Bot } from "lucide-react";
import { toast } from "sonner";
import { useAccountsStore } from "@/stores/accounts";
import { displayName } from "@/lib/account-display";
import { accountVariant } from "@/lib/variant";
import { isDesktop, isDemoMode, asError } from "@/lib/api";
import { action, subscribe, channelName, enabledKey, points, quota, type BuddyInfo } from "@/lib/buddy";
import { BuddyPet } from "./buddy-pet";

type Activity = { uid: string; title: string; status: string };
const desktop = isDesktop();
const demo = isDemoMode();

export function useActivity(enabled: boolean, uid: string | undefined, variant: string) {
  const [activity, setActivity] = useState<Activity | null>(null);
  useEffect(() => {
    setActivity(null);
    if (!uid || !enabled || !desktop || demo) return;
    let live = true;
    let timer = 0;
    async function read() {
      const value = await invoke<Activity | null>("current_activity", {variant}).catch(() => null);
      if (!live) return;
      setActivity(value?.uid === uid ? value : null);
      timer = window.setTimeout(read, 5000);
    }
    void read();
    return () => { live = false; clearTimeout(timer); };
  }, [enabled, uid, variant]);
  return enabled && uid && demo ? {uid, status:"running", title:"整理今天的会话记录"} :
    enabled && activity?.uid === uid ? activity : null;
}

export function BuddyHost() {
  const [privacy,setPrivacy]=useState(()=>localStorage.getItem("wb.private")==="1");
  useEffect(()=>{
    const read=()=>setPrivacy(localStorage.getItem("wb.private")==="1");
    window.addEventListener("wb-privacy",read);
    return ()=>window.removeEventListener("wb-privacy",read);
  },[]);
  const [enabled, setEnabled] = useState(() => localStorage.getItem(enabledKey) !== "off");
  const [ready, setReady] = useState(!desktop);
  const store = useAccountsStore();
  const {accounts, status, variant, creditMap, creditUpdatedAtMap, refreshingCredits} = store;
  const current = (status?.variant ?? "cn") === variant ? status?.current : null;
  const matching = accounts.filter(a => accountVariant(a) === variant);
  const account = matching.find(a => current?.uid && (a.uid === current.uid || a.id === current.uid))
    ?? matching.find(a => current?.email && current.email === a.email);
  const credit = account && creditMap[account.id];
  const remain = credit?.ok && !credit.unlimited ? credit.totalRemaining : null;
  const low = remain != null && !!credit?.totalCapacity && remain <= credit.totalCapacity * .2;
  const operation = useSyncExternalStore(subscribe, action);
  const session = useActivity(enabled && !!status?.running, current?.uid ?? undefined, variant);
  const working = !!session && ["running","processing","in_progress"].includes(session.status);
  const phase = working ? "执行中" : session?.status === "completed" ? "已完成" : session?.status === "error" ? "出错" : "近期活动";
  const task = operation || (session ? privacy ? phase : phase + " · " + session.title :
    !status ? "正在读取状态" : !status.running ? "WorkBuddy 未运行" : !current ? "未登录" : "任务状态未知");
  const last = Math.max(0,...accounts.map(a => creditUpdatedAtMap[a.id] ?? 0));
  const info: BuddyInfo = {
    quota:quota(accounts,creditMap), current:privacy ? "当前账号" : account ? displayName(account) : "未匹配当前账号",
    balance:credit?.unlimited ? "不限量" : remain == null ? "—" : points(remain),
    low, task, active:working || !!operation, updating:refreshingCredits || Object.values(store.creditLoadingMap).some(Boolean),
    time:last ? new Date(last).toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit"}) : "",
  };
  const latest = useRef(info);
  latest.current = info;
  const channel = useRef<BroadcastChannel | null>(null);
  function toggle(next: boolean) {
    localStorage.setItem(enabledKey, next ? "on" : "off");
    setEnabled(next);
  }
  function refresh() {
    const s = useAccountsStore.getState();
    if (!s.refreshingCredits && !demo) void s.refreshCredits(s.accounts.map(a => a.id));
  }
  useEffect(() => {
    if (!desktop) return;
    let live = true;
    const win = getCurrentWindow();
    void win.isVisible().then(v => { if (v && live) setReady(true); });
    const unlisten = win.onFocusChanged(({payload}) => { if (live && payload) setReady(true); });
    return () => { live = false; void unlisten.then(f => f()); };
  }, []);
  useEffect(() => {
    if (!enabled || !ready || !accounts.length) return;
    void store.ensureCredits(accounts.map(a => a.id));
  }, [enabled, ready, accounts, store.ensureCredits]);
  useEffect(() => {
    if (!desktop || !ready) return;
    const bc = new BroadcastChannel(channelName);
    channel.current = bc;
    bc.onmessage = ({data}) => {
      if (data === "ready") bc.postMessage(latest.current);
      if (data === "hide") toggle(false);
      if (data === "refresh") refresh();
    };
    const timer = window.setTimeout(() => {
      void invoke("set_buddy_visible",{visible:enabled}).catch(e => {
        toast.error("桌面助手启动失败", {description:asError(e)});
        if (enabled) setEnabled(false);
      });
    }, 60);
    return () => { clearTimeout(timer); bc.close(); channel.current = null; };
  }, [enabled, ready]);
  const serialized = JSON.stringify(info);
  useEffect(() => { channel.current?.postMessage(latest.current); }, [serialized]);
  if (!desktop && !demo) return null;
  const hint = enabled ? "隐藏桌面助手" : "显示桌面助手";
  return <>
    <button type="button" title={hint} aria-label={hint} aria-pressed={enabled} onClick={() => toggle(!enabled)}
      className="flex size-6 shrink-0 items-center justify-center rounded-md hover:bg-muted aria-pressed:text-brand"><Bot className="size-4"/></button>
    {enabled && !desktop && <BuddyPet info={info} hide={() => toggle(false)} refresh={refresh} demo />}
  </>;
}
