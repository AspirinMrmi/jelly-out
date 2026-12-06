import { JellyColor } from '../core/types';

export interface JellyPaletteEntry {
  name: string;
  main: string;
  light: string;
  lip: string;
  glow: string;
  symbol: 'heart' | 'star' | 'dot' | 'diamond' | 'triangle' | 'moon' | 'plus';
}

export const JELLY_PALETTE: Record<JellyColor, JellyPaletteEntry> = {
  0: {
    name: '蜜桃粉',
    main: '#FF5C8D',
    light: '#FF94B4',
    lip: '#D63466',
    glow: 'rgba(255, 92, 141, 0.35)',
    symbol: 'heart',
  },
  1: {
    name: '柠檬黄',
    main: '#FFB82E',
    light: '#FFDA7B',
    lip: '#D68B00',
    glow: 'rgba(255, 184, 46, 0.35)',
    symbol: 'star',
  },
  2: {
    name: '薄荷绿',
    main: '#24D28D',
    light: '#6FF0BC',
    lip: '#129E66',
    glow: 'rgba(36, 210, 141, 0.35)',
    symbol: 'dot',
  },
  3: {
    name: '海盐蓝',
    main: '#369EFF',
    light: '#82C4FF',
    lip: '#1870CC',
    glow: 'rgba(54, 158, 255, 0.35)',
    symbol: 'diamond',
  },
  4: {
    name: '香芋紫',
    main: '#9B6BFF',
    light: '#C4A6FF',
    lip: '#6E3CD6',
    glow: 'rgba(155, 107, 255, 0.35)',
    symbol: 'moon',
  },
  5: {
    name: '元气橙',
    main: '#FF7838',
    light: '#FFAE82',
    lip: '#CC4E14',
    glow: 'rgba(255, 120, 56, 0.35)',
    symbol: 'triangle',
  },
  6: {
    name: '牛乳青',
    main: '#15C6D4',
    light: '#74EAF2',
    lip: '#0B919C',
    glow: 'rgba(21, 198, 212, 0.35)',
    symbol: 'plus',
  },
};

export const UI_COLORS = {
  bgTop: '#FFF9F2',
  bgBottom: '#FFEAD6',
  boardBg: '#F4E3D3',
  boardBorder: '#E5CCB5',
  cellEmpty: 'rgba(255, 255, 255, 0.42)',
  dockBg: '#FFFFFF',
  dockSlotEmpty: '#F3E8DE',
  dockDangerGlow: 'rgba(255, 68, 92, 0.28)',
  textPrimary: '#42291B',
  textSecondary: '#8A6A56',
  accentPrimary: '#FF5C8D',
  accentSecondary: '#369EFF',
  accentGold: '#FF9F1C',
};

/**
 * 全平台兼容的圆角矩形路径（不依赖旧机型可能缺失的 ctx.roundRect）
 */
export function pathRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function fillRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fillStyle: string | CanvasGradient
): void {
  pathRoundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fillStyle;
  ctx.fill();
}

export function strokeRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  strokeStyle: string,
  lineWidth: number
): void {
  pathRoundRect(ctx, x, y, w, h, r);
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function pointInRect(px: number, py: number, rect: Rect): boolean {
  return (
    px >= rect.x &&
    px <= rect.x + rect.w &&
    py >= rect.y &&
    py <= rect.y + rect.h
  );
}
