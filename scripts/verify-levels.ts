import { generateLevelBoard, verifySolutionOnEngine } from '../src/core/generator';
import { getCampaignLevelSpec, getDailyLevelSpec } from '../src/core/levels';

console.log('🧪 开始验证《果冻溜溜 (Jelly Out!)》逆向剥离关卡生成器...');

const startMs = performance.now();

// 1. 验证主线 Lv.1 ~ Lv.50
for (let lv = 1; lv <= 50; lv++) {
  const spec = getCampaignLevelSpec(lv);
  const board = generateLevelBoard(spec);
  const ok = verifySolutionOnEngine(spec.cols, spec.rows, board.blocks, board.solutionOrder);
  if (!ok) {
    throw new Error(`❌ 主线第 ${lv} 关未通过零道具通关验证！`);
  }
  if (board.blocks.length % 3 !== 0) {
    throw new Error(`❌ 主线第 ${lv} 关块数 (${board.blocks.length}) 不是 3 的倍数！`);
  }
  if (lv === 1 || lv === 5 || lv === 10 || lv === 18 || lv === 25 || lv === 50) {
    const longCnt = board.blocks.filter((b) => b.w * b.h > 1).length;
    const iceCnt = board.blocks.filter((b) => b.special === 'ice').length;
    const mysCnt = board.blocks.filter((b) => b.special === 'mystery').length;
    const spinCnt = board.blocks.filter((b) => b.special === 'spinner').length;
    console.log(
      `  ✓ Lv.${String(lv).padStart(2, ' ')} [${spec.cols}x${spec.rows}] 块数=${board.blocks.length} (长块=${longCnt}, 冰=${iceCnt}, 盲=${mysCnt}, 转=${spinCnt}) 贪心暴毙率=${(board.estimatedFailRate * 100).toFixed(0)}%`
    );
  }
}

// 2. 验证连续 7 天每日全国挑战（含 Stage 1 & Stage 2）
for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
  const fakeDate = new Date(Date.UTC(2026, 11, 1 + dayOffset, 4, 0, 0));
  for (const stage of [1, 2] as const) {
    const spec = getDailyLevelSpec(stage, {
      dateStr: `2026-12-0${1 + dayOffset}`,
      dateSeed: 20261201 + dayOffset,
      hourBeijing: 12,
    });
    void fakeDate;
    const board = generateLevelBoard(spec);
    const ok = verifySolutionOnEngine(spec.cols, spec.rows, board.blocks, board.solutionOrder);
    if (!ok) {
      throw new Error(`❌ 每日挑战 Day+${dayOffset} Stage ${stage} 未通过验证！`);
    }
    if (dayOffset < 3 && stage === 2) {
      console.log(
        `  ✓ 每日残局 2026-12-0${1 + dayOffset} [${spec.cols}x${spec.rows}] 块数=${board.blocks.length} 贪心暴毙率=${(board.estimatedFailRate * 100).toFixed(0)}% (100% 存在零道具解)`
      );
    }
  }
}

const elapsed = (performance.now() - startMs).toFixed(1);
console.log(`🎉 全部 64 张测试棋盘 100% 零道具通关校验通过！总耗时 ${elapsed} ms`);
