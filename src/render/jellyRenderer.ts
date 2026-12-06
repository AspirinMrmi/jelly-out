import { Direction, JellyColor, SpecialType } from '../core/types';
import { fillRoundRect, JELLY_PALETTE, pathRoundRect, strokeRoundRect } from './theme';

export type JellyMood = 'idle' | 'blocked' | 'happy' | 'danger' | 'frozen';

export interface JellyVisualOpts {
  x: number;
  y: number;
  w: number;
  h: number;
  color: JellyColor;
  dir?: Direction;
  /** 方向箭头的平滑角度覆盖（弧度，0=向上，顺时针增加） */
  arrowAngleRad?: number;
  special?: SpecialType;
  iceLayers?: number;
  revealed?: boolean;
  mood: JellyMood;
  scaleX?: number;
  scaleY?: number;
  timeSec: number;
  seedOffset?: number;
  showColorblindBadge?: boolean;
  compactDockMode?: boolean;
}

export function directionToAngleRad(dir: Direction): number {
  switch (dir) {
    case 'up':
      return 0;
    case 'right':
      return Math.PI / 2;
    case 'down':
      return Math.PI;
    case 'left':
      return (Math.PI * 3) / 2;
  }
}

/**
 * 绘制单个多巴胺 Q 弹果冻（支持 1x1、2x1、1x2、缓冲槽迷你态、4态小眼睛及 3 大特殊机关）
 */
export function drawDopamineJelly(ctx: CanvasRenderingContext2D, opts: JellyVisualOpts): void {
  const {
    x,
    y,
    w,
    h,
    color,
    dir,
    arrowAngleRad,
    special = 'none',
    iceLayers = 0,
    revealed = true,
    mood,
    scaleX = 1,
    scaleY = 1,
    timeSec,
    seedOffset = 0,
    showColorblindBadge = false,
    compactDockMode = false,
  } = opts;

  const isHiddenMystery = special === 'mystery' && !revealed;
  const pal = JELLY_PALETTE[color];

  const cx = x + w / 2;
  const cy = y + h / 2;

  // 危险态高频轻微发抖
  let jitterX = 0;
  let jitterY = 0;
  if (mood === 'danger') {
    jitterX = Math.sin(timeSec * 38 + seedOffset * 3.1) * 1.3;
    jitterY = Math.cos(timeSec * 42 + seedOffset * 2.7) * 0.9;
  } else if (mood === 'idle') {
    // 常态轻微果冻呼吸
    const breath = Math.sin(timeSec * 2.6 + seedOffset) * 0.014;
    opts.scaleX = scaleX * (1 + breath);
    opts.scaleY = scaleY * (1 - breath);
  }

  const finalSX = opts.scaleX ?? scaleX;
  const finalSY = opts.scaleY ?? scaleY;

  ctx.save();
  ctx.translate(cx + jitterX, cy + jitterY);
  ctx.scale(finalSX, finalSY);

  const rx = -w / 2;
  const ry = -h / 2;
  const radius = Math.min(w, h) * (compactDockMode ? 0.32 : 0.28);
  const lipHeight = Math.max(3, Math.min(5.5, Math.min(w, h) * 0.1));

  // 1. 柔和投影
  fillRoundRect(
    ctx,
    rx + 1,
    ry + 3,
    w - 2,
    h - 1,
    radius,
    'rgba(82, 42, 18, 0.14)'
  );

  // 2. 2.5D 立体底座唇边
  const lipColor = isHiddenMystery ? '#B9A8E8' : pal.lip;
  fillRoundRect(ctx, rx, ry + lipHeight, w, h - lipHeight, radius, lipColor);

  // 3. 果冻主体渐变
  const bodyH = h - lipHeight;
  const grad = ctx.createLinearGradient(rx, ry, rx, ry + bodyH);
  if (isHiddenMystery) {
    grad.addColorStop(0, '#FFFDF9');
    grad.addColorStop(1, '#EDE4FF');
  } else {
    grad.addColorStop(0, pal.light);
    grad.addColorStop(0.32, pal.main);
    grad.addColorStop(1, pal.main);
  }
  fillRoundRect(ctx, rx, ry, w, bodyH, radius, grad);

  // 4. 左上角果冻水润高光月牙
  ctx.save();
  fillRoundRect(
    ctx,
    rx + w * 0.12,
    ry + Math.max(2.5, bodyH * 0.08),
    w * 0.44,
    Math.max(3.5, bodyH * 0.13),
    4,
    'rgba(255, 255, 255, 0.52)'
  );
  ctx.restore();

  // 5. 色弱辅助小纹样（可选开启，绘制在左下角柔和半透明）
  if (showColorblindBadge && !isHiddenMystery) {
    drawColorblindSymbol(ctx, rx + 9, ry + bodyH - 8, pal.symbol);
  }

  const minDim = Math.min(w, bodyH);

  // 6. 绘制灵动小眼睛 + 方向箭头
  if (compactDockMode) {
    // 缓冲槽内果冻：居中绘制放大版萌眼
    drawCuteEyes(ctx, 0, -1, minDim * 0.26, mood, timeSec, seedOffset, isHiddenMystery);
  } else if (dir) {
    // 棋盘果冻：上半区绘制灵动小眼睛，中下半区绘制超高对比度方向箭头
    const eyeY = -bodyH * 0.22;
    const arrowY = bodyH * 0.16;
    drawCuteEyes(
      ctx,
      0,
      eyeY,
      Math.min(13, minDim * 0.22),
      iceLayers > 0 ? 'frozen' : mood,
      timeSec,
      seedOffset,
      isHiddenMystery
    );

    const ang = arrowAngleRad !== undefined ? arrowAngleRad : directionToAngleRad(dir);
    drawCrispArrow(
      ctx,
      0,
      arrowY,
      Math.min(15, minDim * 0.27),
      ang,
      isHiddenMystery ? '#7C5CE6' : '#FFFFFF',
      isHiddenMystery ? 'rgba(124,92,230,0.18)' : 'rgba(0,0,0,0.18)'
    );
  }

  // 7. 盲盒果冻专属问号角标
  if (isHiddenMystery && !compactDockMode) {
    drawBadgePill(ctx, rx + w - 11, ry + 10, '?', '#7C5CE6', '#FFFFFF');
  }

  // 8. 调皮转向果冻专属小风车角标
  if (special === 'spinner' && !compactDockMode) {
    drawSpinnerBadge(ctx, rx + w - 10, ry + 10, timeSec);
  }

  // 9. 冰封果冻半透明冰晶外罩与层数角标
  if (iceLayers > 0) {
    pathRoundRect(ctx, rx - 1, ry - 1, w + 2, h + 2, radius + 1);
    const iceGrad = ctx.createLinearGradient(rx, ry, rx + w, ry + h);
    iceGrad.addColorStop(0, 'rgba(218, 248, 255, 0.72)');
    iceGrad.addColorStop(0.5, 'rgba(155, 228, 255, 0.48)');
    iceGrad.addColorStop(1, 'rgba(235, 252, 255, 0.76)');
    ctx.fillStyle = iceGrad;
    ctx.fill();

    strokeRoundRect(ctx, rx - 0.5, ry - 0.5, w + 1, h + 1, radius + 1, '#FFFFFF', 2);

    // 冰裂纹理（当只剩 1 层冰时画出裂纹提示即将破冰）
    if (iceLayers === 1) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(rx + w * 0.22, ry + h * 0.2);
      ctx.lineTo(rx + w * 0.42, ry + h * 0.42);
      ctx.lineTo(rx + w * 0.34, ry + h * 0.65);
      ctx.stroke();
    }

    drawBadgePill(ctx, rx + w - 11, ry + 11, `${iceLayers}`, '#0088CC', '#E8FAFF');
  }

  // 10. 危险态额头冷汗水滴 💦
  if (mood === 'danger' && iceLayers === 0) {
    drawSweatDrop(ctx, rx + w * 0.8, ry + bodyH * 0.24, timeSec);
  }

  ctx.restore();
}

function drawCuteEyes(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  spacing: number,
  mood: JellyMood,
  timeSec: number,
  seedOffset: number,
  isMystery: boolean
): void {
  const lx = cx - spacing * 0.68;
  const rx = cx + spacing * 0.68;
  const eyeR = Math.max(2.3, spacing * 0.34);
  const strokeColor = isMystery ? '#4D368C' : '#3A1F18';

  ctx.save();
  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = strokeColor;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (mood === 'blocked') {
    // 委屈挤压眼 > <
    const s = eyeR * 1.15;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(lx - s, cy - s * 0.7);
    ctx.lineTo(lx + s * 0.6, cy);
    ctx.lineTo(lx - s, cy + s * 0.7);
    ctx.moveTo(rx + s, cy - s * 0.7);
    ctx.lineTo(rx - s * 0.6, cy);
    ctx.lineTo(rx + s, cy + s * 0.7);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (mood === 'happy') {
    // 眯眼开心笑 ^ ^
    const s = eyeR * 1.2;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.arc(lx, cy + s * 0.3, s, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(rx, cy + s * 0.3, s, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // 自然周期眨眼
  const blinkCycle = (timeSec * 0.9 + seedOffset * 1.37) % 4.2;
  const isBlinking = mood === 'idle' && blinkCycle > 4.04;

  if (isBlinking) {
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(lx - eyeR, cy);
    ctx.lineTo(lx + eyeR, cy);
    ctx.moveTo(rx - eyeR, cy);
    ctx.lineTo(rx + eyeR, cy);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // 圆润大眼睛 + 白色高光点
  const actualR = mood === 'danger' ? eyeR * 1.22 : eyeR;
  [lx, rx].forEach((ex) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ex, cy, actualR * 1.28, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = strokeColor;
    ctx.beginPath();
    const pupilR = mood === 'danger' ? actualR * 0.65 : actualR * 0.85;
    ctx.arc(ex, cy, pupilR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ex - pupilR * 0.3, cy - pupilR * 0.3, pupilR * 0.34, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.restore();
}

function drawCrispArrow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  angleRad: number,
  color: string,
  shadowColor: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);

  const drawShape = (offsetY: number, strokeStyle: string) => {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = Math.max(2.6, size * 0.28);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const halfLen = size * 0.52;
    const wing = size * 0.44;
    ctx.beginPath();
    ctx.moveTo(0, halfLen + offsetY);
    ctx.lineTo(0, -halfLen + offsetY);
    ctx.moveTo(-wing, -halfLen + wing * 0.88 + offsetY);
    ctx.lineTo(0, -halfLen + offsetY);
    ctx.lineTo(wing, -halfLen + wing * 0.88 + offsetY);
    ctx.stroke();
  };

  drawShape(1.5, shadowColor);
  drawShape(0, color);
  ctx.restore();
}

function drawBadgePill(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  label: string,
  bg: string,
  fg: string
): void {
  ctx.save();
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(cx, cy, 8.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.font = '800 10px "PingFang SC", -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, cy + 0.5);
  ctx.restore();
}

function drawSpinnerBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  timeSec: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(timeSec * 2.2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.beginPath();
  ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#FF8A00';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 4.3, 0, Math.PI * 1.45);
  ctx.stroke();

  // 小箭头尖
  ctx.fillStyle = '#FF8A00';
  ctx.beginPath();
  ctx.moveTo(-2, -4.3);
  ctx.lineTo(-5.2, -2.5);
  ctx.lineTo(-2.5, -1);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSweatDrop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  timeSec: number
): void {
  const dropOffset = (timeSec * 12) % 4;
  ctx.save();
  ctx.translate(x, y + dropOffset);
  ctx.fillStyle = '#5CE1FF';
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, -4.5);
  ctx.quadraticCurveTo(4, 1, 0, 4.5);
  ctx.quadraticCurveTo(-4, 1, 0, -4.5);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawColorblindSymbol(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  symbol: string
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.translate(x, y);
  const r = 3.2;
  ctx.beginPath();
  switch (symbol) {
    case 'dot':
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      break;
    case 'diamond':
      ctx.moveTo(0, -r * 1.2);
      ctx.lineTo(r * 1.2, 0);
      ctx.lineTo(0, r * 1.2);
      ctx.lineTo(-r * 1.2, 0);
      ctx.closePath();
      break;
    case 'triangle':
      ctx.moveTo(0, -r * 1.2);
      ctx.lineTo(r * 1.2, r);
      ctx.lineTo(-r * 1.2, r);
      ctx.closePath();
      break;
    case 'plus':
      ctx.fillRect(-r, -1.1, r * 2, 2.2);
      ctx.fillRect(-1.1, -r, 2.2, r * 2);
      break;
    default:
      ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
      break;
  }
  ctx.fill();
  ctx.restore();
}
