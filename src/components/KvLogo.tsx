import React from "react";
import { KV_LOGO_LIGHT, KV_LOGO_DARK, KV_LOGO_RATIO } from "../config/logo";

/** Логотип «КиївВлада»: варіант перемикається за темою (світла / темна / тема компонента). */
export function KvLogo({ height = 18, className = "" }: { height?: number; className?: string }) {
  const w = Math.round(height * KV_LOGO_RATIO);
  return (
    <span className={"kv-logo " + className}>
      <img className="kv-logo-l" src={KV_LOGO_LIGHT} width={w} height={height} alt="КиївВлада" />
      <img className="kv-logo-d" src={KV_LOGO_DARK} width={w} height={height} alt="КиївВлада" />
    </span>
  );
}
