import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";

import { cn } from "@/lib/utils";

/** 订阅主窗口最大化状态：拖到屏幕边缘、双击标题栏或点最大化都会触发 onResized。 */
export function useWindowMaximized(enabled: boolean): boolean {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const win = getCurrentWindow();
    const sync = () => {
      void win
        .isMaximized()
        .then((value) => {
          if (!disposed) setMaximized(value);
        })
        .catch(() => {});
    };
    sync();
    void win
      .onResized(sync)
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [enabled]);

  return maximized;
}

const CONTROL =
  "flex size-7 items-center justify-center rounded-full bg-foreground/[0.06] text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.12] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60 active:bg-foreground/[0.18]";

/**
 * 自绘窗口标题栏（Windows / Linux 无边框窗口）。
 *
 * 只放拖拽区与右上角的窗口控制按钮，不再重复显示应用名与 Logo——
 * 侧边栏顶部已经有品牌标识。双击空白处切换最大化。
 */
export function WindowTitlebar({ maximized }: { maximized: boolean }) {
  const win = getCurrentWindow();

  return (
    <div
      data-tauri-drag-region
      onDoubleClick={() => {
        void win.toggleMaximize().catch(() => {});
      }}
      aria-label="窗口标题栏"
      className={cn(
        "relative flex shrink-0 select-none items-center justify-end bg-sidebar",
        maximized ? "h-9 px-2.5" : "h-11 px-1",
      )}
    >
      <div className="flex items-center gap-1.5" onDoubleClick={(event) => event.stopPropagation()}>
        <button
          type="button"
          aria-label="最小化"
          title="最小化"
          className={CONTROL}
          onClick={() => {
            void win.minimize().catch(() => {});
          }}
        >
          <Minus className="size-3.5" strokeWidth={2} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={maximized ? "还原" : "最大化"}
          title={maximized ? "还原" : "最大化"}
          className={CONTROL}
          onClick={() => {
            void win.toggleMaximize().catch(() => {});
          }}
        >
          {maximized ? (
            <Copy className="size-3 -scale-x-100" strokeWidth={2} aria-hidden="true" />
          ) : (
            <Square className="size-3" strokeWidth={2} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          aria-label="关闭"
          title="关闭"
          className={cn(CONTROL, "hover:bg-[#e5484d] hover:text-white active:bg-[#c93c40] active:text-white")}
          onClick={() => {
            void win.close().catch(() => {});
          }}
        >
          <X className="size-3.5" strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
