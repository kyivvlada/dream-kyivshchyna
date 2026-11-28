import React, { createContext, useCallback, useContext, useRef, useState } from "react";

type Content = React.ReactNode;
interface Api {
  show: (c: Content, e: { clientX: number; clientY: number } | DOMRect) => void;
  hide: () => void;
}
const Ctx = createContext<Api>({ show: () => {}, hide: () => {} });
export const useTooltip = () => useContext(Ctx);

export function TooltipProvider({ children, disabled }: { children: React.ReactNode; disabled?: boolean }) {
  const [state, setState] = useState<{ c: Content; x: number; y: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const show = useCallback<Api["show"]>((c, e) => {
    let x: number, y: number;
    if ("clientX" in e) {
      x = e.clientX;
      y = e.clientY;
    } else {
      x = e.left + Math.min(e.width, 240) / 2;
      y = e.top;
    }
    setState({ c, x, y });
  }, []);
  const hide = useCallback(() => setState(null), []);
  if (disabled) return <Ctx.Provider value={{ show: () => {}, hide: () => {} }}>{children}</Ctx.Provider>;
  let style: React.CSSProperties = { display: "none" };
  if (state) {
    const vw = window.innerWidth;
    const w = Math.min(320, vw - 24);
    let left = state.x + 14;
    if (left + w > vw - 12) left = Math.max(12, state.x - w - 14);
    const top = state.y + 16;
    const flip = top > window.innerHeight - 180;
    style = { left, top: flip ? undefined : top, bottom: flip ? window.innerHeight - state.y + 12 : undefined, width: w };
  }
  return (
    <Ctx.Provider value={{ show, hide }}>
      {children}
      <div ref={ref} className="tip" role="status" aria-live="polite" style={style}>
        {state?.c}
      </div>
    </Ctx.Provider>
  );
}

/** Пропси для елемента з підказкою: миша, дотик і клавіатурний фокус. */
export function useTipProps(content: () => Content) {
  const { show, hide } = useTooltip();
  return {
    onMouseMove: (e: React.MouseEvent) => show(content(), e),
    onMouseLeave: hide,
    onFocus: (e: React.FocusEvent) => show(content(), (e.currentTarget as Element).getBoundingClientRect()),
    onBlur: hide,
  };
}
