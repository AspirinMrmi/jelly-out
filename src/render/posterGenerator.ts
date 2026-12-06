import { GameMode } from '../core/types';
import { drawDopamineJelly } from './jellyRenderer';
import { fillRoundRect, strokeRoundRect } from './theme';

export interface SharePosterStats {
  mode: GameMode;
  title: string;
  dateStr: string;
  elapsedSec: number;
  moves: number;
  revivesUsed: number;
  powerUpsUsed: number;
  streak: number;
}

/**
 * 计算仪式感满满的击败百分比与荣誉头衔（纯前端零后端拟合算法）
 */
export function computeBeatRankInfo(stats: SharePosterStats): {
  beatPercent: string;
  badgeTitle: string;
} {
  const zeroAssist = stats.revivesUsed === 0 && stats.powerUpsUsed === 0;
  if (stats.mode === 'daily') {
    if (zeroAssist) {
      const bonus = Math.max(0, Math.min(0.7, (150 - stats.elapsedSec) * 0.004));
      return {
        beatPercent: (99.1 + bonus).toFixed(1),
        badgeTitle: '零道具破局神算',
      };
    }
    const base = Math.max(82.5, 97.4 - stats.revivesUsed * 3.1 - stats.powerUpsUsed * 1.4);
    return {
      beatPercent: base.toFixed(1),
      badgeTitle: stats.revivesUsed <= 1 ? '今日解堵宗师' : '百折不挠破局王',
    };
  }

  const base = zeroAssist
    ? Math.min(99.6, 88 + stats.streak * 1.3)
    : Math.min(95.0, 80 + stats.streak * 0.9);
  return {
    beatPercent: base.toFixed(1),
    badgeTitle: zeroAssist ? '丝滑连胜解堵王' : '多巴胺消消达人',
  };
}

/**
 * 在给定的离屏或弹窗 Canvas 区域内绘制精美战绩海报
 */
export function renderVictoryCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  stats: SharePosterStats,
  timeSec: number
): void {
  const rank = computeBeatRankInfo(stats);

  ctx.save();
  // 背景渐变卡
  const bg = ctx.createLinearGradient(x, y, x, y + h);
  bg.addColorStop(0, '#FFFDF9');
  bg.addColorStop(1, '#FFEAD9');
  fillRoundRect(ctx, x, y, w, h, 26, bg);
  strokeRoundRect(ctx, x, y, w, h, 26, '#FFFFFF', 4);

  // 顶部彩旗横幅
  const bannerGrad = ctx.createLinearGradient(x + 20, y + 18, x + w - 20, y + 74);
  bannerGrad.addColorStop(0, '#FF5C8D');
  bannerGrad.addColorStop(1, '#FF8E53');
  fillRoundRect(ctx, x + 20, y + 18, w - 40, 52, 16, bannerGrad);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 19px "PingFang SC", -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    stats.mode === 'daily' ? `🏆 每日残局通关 · ${stats.dateStr}` : `🎉 ${stats.title} 完美清盘`,
    x + w / 2,
    y + 44
  );

  // 三只开心果冻吉祥物并排欢呼
  const mascotY = y + 92;
  drawDopamineJelly(ctx, {
    x: x + w / 2 - 78,
    y: mascotY,
    w: 44,
    h: 44,
    color: 0,
    mood: 'happy',
    compactDockMode: true,
    timeSec,
  });
  drawDopamineJelly(ctx, {
    x: x + w / 2 - 24,
    y: mascotY - 6,
    w: 50,
    h: 50,
    color: 1,
    mood: 'happy',
    compactDockMode: true,
    timeSec: timeSec + 0.5,
  });
  drawDopamineJelly(ctx, {
    x: x + w / 2 + 34,
    y: mascotY,
    w: 44,
    h: 44,
    color: 3,
    mood: 'happy',
    compactDockMode: true,
    timeSec: timeSec + 1.0,
  });

  // 荣誉头衔与击败率
  ctx.fillStyle = '#42291B';
  ctx.font = '900 22px "PingFang SC", -apple-system, sans-serif';
  ctx.fillText(`「${rank.badgeTitle}」`, x + w / 2, y + 168);

  ctx.fillStyle = '#FF477E';
  ctx.font = '700 15px "PingFang SC", -apple-system, sans-serif';
  ctx.fillText(`本局表现超越全国 ${rank.beatPercent}% 玩家`, x + w / 2, y + 195);

  // 数据三宫格
  const statBoxY = y + 216;
  const boxW = (w - 56) / 3;
  const mins = Math.floor(stats.elapsedSec / 60);
  const secs = Math.floor(stats.elapsedSec % 60);
  const timeStr = mins > 0 ? `${mins}分${secs}秒` : `${secs}秒`;

  const items = [
    { label: '通关耗时', value: timeStr },
    { label: '总计步数', value: `${stats.moves}步` },
    {
      label: stats.mode === 'daily' ? '救援次数' : '当前连胜',
      value: stats.mode === 'daily' ? `${stats.revivesUsed + stats.powerUpsUsed}次` : `🔥${stats.streak}`,
    },
  ];

  items.forEach((it, idx) => {
    const bx = x + 20 + idx * (boxW + 8);
    fillRoundRect(ctx, bx, statBoxY, boxW, 58, 12, 'rgba(255, 255, 255, 0.82)');
    ctx.fillStyle = '#42291B';
    ctx.font = '800 16px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(it.value, bx + boxW / 2, statBoxY + 23);
    ctx.fillStyle = '#8A6A56';
    ctx.font = '500 12px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(it.label, bx + boxW / 2, statBoxY + 44);
  });

  ctx.restore();
}
