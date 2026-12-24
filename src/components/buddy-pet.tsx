import {invoke} from "@tauri-apps/api/core";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { availableMonitors, getCurrentWindow, LogicalSize, PhysicalPosition } from "@tauri-apps/api/window";
import { ChevronDown, ChevronUp, Pencil, RefreshCw, X } from "lucide-react";
import { BuddyFace } from "./buddy-face";
import { channelName, emptyInfo, nameKey, points, positionKey, type BuddyInfo } from "@/lib/buddy";

type XY = {x:number; y:number};
function stored(key: string): XY | null {
  try {
    const p = JSON.parse(localStorage.getItem(key) || "null");
    return Number.isFinite(p?.x) && Number.isFinite(p?.y) ? p : null;
  } catch { return null; }
}
const clamp = (n:number,min:number,max:number) => Math.max(min, Math.min(max,n));
const size = (expanded:boolean) => expanded ? {w:274,h:336} : {w:128,h:138};
function contain(p: XY, width: number, height: number, left=0, top=0, w=innerWidth, h=innerHeight) {
  return {x:clamp(p.x,left,left+w-width),y:clamp(p.y,top,top+h-height)};
}

// 在物理屏幕坐标中保存紧凑位置，展开时尽量保持脑袋的中心不动。
async function place(expanded: boolean, anchor: XY) {
  const win = getCurrentWindow();
  const monitors = await availableMonitors();
  const monitor = monitors.find(m => anchor.x >= m.position.x && anchor.x < m.position.x + m.size.width &&
    anchor.y >= m.position.y && anchor.y < m.position.y + m.size.height) ?? monitors[0];
  if (!monitor) return;
  const {workArea,scaleFactor:s} = monitor;
  const {w,h} = size(expanded);
  const p = contain({x:anchor.x - (w-128)*s/2, y:anchor.y - (h-138)*s}, w*s,h*s,
    workArea.position.x,workArea.position.y,workArea.size.width,workArea.size.height);
  await win.setPosition(new PhysicalPosition(Math.round(p.x),Math.round(p.y)));
  await win.setSize(new LogicalSize(w,h));
}

export function BuddyWindow() {
  const [info,setInfo] = useState(emptyInfo);
  const channel = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    const bc = new BroadcastChannel(channelName);
    channel.current = bc;
    bc.onmessage = e => { if (e.data?.quota) setInfo(e.data); };
    bc.postMessage("ready");
    const win = getCurrentWindow();
    let live = true;
    async function init() {
      const p = stored(positionKey) ?? await win.outerPosition();
      if (live) await place(false,p);
    }
    void init().finally(() => { if(live) void win.show(); });
    return () => { live = false; bc.close(); };
  }, []);
  return <BuddyPet info={info} hide={() => channel.current?.postMessage("hide")} refresh={() => channel.current?.postMessage("refresh")} />;
}

type Props = {info:BuddyInfo; hide:()=>void; refresh:()=>void; demo?:boolean};
export function BuddyPet({info,hide,refresh,demo=false}:Props) {
  const [name,setName] = useState(() => localStorage.getItem(nameKey) || "小布");
  const [editing,setEditing] = useState(false);
  const [expanded,setExpanded] = useState(false);
  const [showTotal,setTotal] = useState(false);
  const timer = useRef(0);
  const pointer = useRef<XY | null>(null);
  const moved = useRef(false);
  const anchor = useRef<XY | null>(null);
  const [pos,setPos] = useState(() => contain(stored(positionKey+".demo") ?? {x:42,y:innerHeight-184},128,138));
  const {w,h} = size(expanded);
  useEffect(()=>{
    if(!demo)return;
    const resize=()=>setPos(p=>contain(p,w,h,0,0,innerWidth,Math.max(h,innerHeight-52)));
    window.addEventListener("resize",resize);
    return ()=>window.removeEventListener("resize",resize);
  },[demo,w,h]);
  const q = info.quota;
  const label = showTotal ? (q.missing ? "部分账号余额" : q.unlimited && q.available ? "积分合计" : "总剩余积分") : info.low ? "额度偏低" : name;
  const [notice,notify]=useState("");
  const done=info.task.startsWith("已完成")||info.task.startsWith("出错");
  useEffect(()=>{
    if(!done){notify("");return}
    notify(info.task.startsWith("已完成")?"任务已完成":"任务异常");
    const timer=window.setTimeout(()=>notify(""),4500);
    return ()=>clearTimeout(timer);
  },[done,info.task]);
  const totalText = q.available ? q.amount + " 积分" : q.amount;
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (demo) return;
    const win = getCurrentWindow();
    const stop = win.onMoved(async ({payload}) => {
      if (!moved.current) return;
      const scale = expanded ? await win.scaleFactor() : 0;
      const compact = {x:payload.x+73*scale,y:payload.y+198*scale};
      if (expanded) anchor.current=compact;
      localStorage.setItem(positionKey,JSON.stringify(compact));
    });
    return () => { void stop.then(fn => fn()); };
  },[expanded,demo]);
  useEffect(() => {
    if (!demo) return;
    const adjust = () => setPos(p => contain(p,w,h));
    window.addEventListener("resize",adjust);
    return () => window.removeEventListener("resize",adjust);
  },[demo,w,h]);
  async function panel(next:boolean) {
    if (expanded === next) return;
    moved.current = false;
    if (demo) {
      if (next) anchor.current = pos;
      setPos(contain(next ? {x:pos.x-73,y:pos.y-198} : anchor.current ?? pos,size(next).w,size(next).h));
    } else {
      const win = getCurrentWindow();
      if (next) anchor.current = await win.outerPosition();
      await place(next,anchor.current ?? await win.outerPosition());
    }
    if (!next) { anchor.current = null; setEditing(false); }
    setExpanded(next);
  }
  function press(event:PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    pointer.current = {x:event.clientX,y:event.clientY};
    moved.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function drag(event:PointerEvent<HTMLButtonElement>) {
    if (!pointer.current || !(event.buttons & 1)) return;
    const dx = event.clientX - pointer.current.x, dy = event.clientY - pointer.current.y;
    if (!moved.current && Math.hypot(dx,dy)<4) return;
    moved.current = true;
    if (demo) {
      const p=contain({x:pos.x+dx,y:pos.y+dy},w,h);
      setPos(p);
      pointer.current = {x:event.clientX,y:event.clientY};
      const compact=expanded ? contain({x:p.x+73,y:p.y+198},128,138) : p;
      if(expanded) anchor.current=compact;
      localStorage.setItem(positionKey+".demo",JSON.stringify(compact));
    } else {
      pointer.current = null;
      event.currentTarget.releasePointerCapture(event.pointerId);
      void getCurrentWindow().startDragging();
    }
  }
  function reveal() {
    setTotal(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setTotal(false),2000);
  }
  const body = <div className="buddy-pet" style={{width:w,height:h,...(demo ? {position:"fixed",left:pos.x,top:pos.y,zIndex:42} : {})}}
      onKeyDown={e => {if (e.key === "Escape") void panel(false);}}>
    {expanded && <section className="buddy-panel">
      <div className="flex items-center gap-2">
        {editing ? <form className="flex min-w-0 flex-1 gap-2" onSubmit={e=>{
          e.preventDefault();
          const next=String(new FormData(e.currentTarget).get("name") || "").trim();
          if (next) {localStorage.setItem(nameKey,next);setName(next);}
          setEditing(false);
        }}>
          <input autoFocus defaultValue={name} name="name" aria-label="助手名字" maxLength={12} className="min-w-0 flex-1 rounded bg-white/10 px-2 py-1" />
          <button className="text-violet-300">保存</button>
        </form> : <button className="flex min-w-0 items-center gap-1.5 text-sm font-semibold" title="给助手改名" onClick={()=>setEditing(true)}>
          <span className="truncate">{name}</span><Pencil size={12}/></button>}
        {!demo&&<button className="ml-auto" title="返回主窗口" onClick={()=>void invoke("buddy_open_workspace")}>主窗口</button>}
        <button title="刷新所有账号积分" className={demo?"ml-auto":""} disabled={info.updating || demo} onClick={refresh}><RefreshCw size={14} className={info.updating?"animate-spin":""}/></button>
        <button title="隐藏助手，可从侧栏重新打开" onClick={hide}><X size={16}/></button>
      </div>
      <div className="mt-2 flex justify-between text-white/65"><span>{q.missing ? "已查账号剩余" : "全部账号剩余"} · {q.count} 个账号</span><span>{info.time && info.time+" 更新"}</span></div>
      <div className="flex items-baseline gap-2"><strong className="text-xl tabular-nums">{totalText}</strong>
        {!!q.capacity && <span className="text-white/65">已用 {points(Math.max(0,q.capacity-q.remaining))}</span>}
      </div>
      <div className="my-1 h-1 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-gradient-to-r from-brand to-violet-300" style={{width:q.capacity ? clamp(q.remaining/q.capacity*100,0,100)+"%" : 0}}/></div>
      <p className="truncate text-white/70">{q.missing ? q.missing+" 个待查询 · " : ""}{q.unlimited ? q.unlimited+" 个不限量 · " : ""}{info.current} · 剩余 {info.balance}</p>
      <p className="mt-2 line-clamp-2 break-all border-t border-white/10 pt-2" title={info.task}>{info.task}</p>
    </section>}
    <button className="buddy-head" aria-label={showTotal ? label+" "+q.face : "点击查看总剩余积分，拖动调整位置"}
      onPointerDown={press} onPointerMove={drag} onLostPointerCapture={()=>{pointer.current=null}}
      onClick={e => {if (!moved.current || !e.detail) reveal();}}
      onContextMenu={e=>{e.preventDefault();void panel(!expanded);}}>
      <BuddyFace active={info.active} low={info.low} amount={showTotal ? q.face : undefined}/>
    </button>
    <button className="buddy-tag" title={info.task+" · 点击查看详情和改名"} aria-expanded={expanded} onClick={()=>void panel(!expanded)}>
      <span className="flex items-center justify-center gap-1">
        <span className={"size-1.5 shrink-0 rounded-full "+(info.low?"bg-amber-400":info.active?"bg-violet-300":"bg-indigo-300")}/>
        <span className="truncate">{showTotal?label:notice||label}</span>{expanded?<ChevronDown size={12}/>:<ChevronUp size={12}/>}
      </span>
      {!showTotal && info.active && <span className="block truncate text-[10px] leading-[13px] text-white/70">{info.task.replace(/^执行中 · /,"")}</span>}
    </button>
  </div>;
  return demo ? createPortal(body,document.body) : body;
}
