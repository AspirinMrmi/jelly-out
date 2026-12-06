import {
  BoardEngine,
  buildOccupancyGrid,
  checkBlockExitRay,
} from './boardState';
import {
  ALL_DIRECTIONS,
  createPRNG,
  randInt,
  rotateDirection,
  shuffleInPlace,
} from './prng';
import {
  Direction,
  GeneratedBoard,
  JellyBlock,
  JellyColor,
  LevelSpec,
} from './types';

interface SkeletonBlock {
  id: number;
  col: number;
  row: number;
  w: 1 | 2;
  h: 1 | 2;
}

/**
 * 在网格中布置 1x2 / 2x1 长果冻与 1x1 单格果冻，严格保证总果冻块数 = triplets * 3
 */
function buildTiledSkeleton(spec: LevelSpec, rng: () => number): SkeletonBlock[] {
  const { cols, rows } = spec;
  const maxCells = cols * rows;
  const safeTriplets = Math.min(spec.triplets, Math.floor(maxCells / 3));
  const totalBlocks = safeTriplets * 3;
  const maxLongBlocks = Math.max(
    0,
    Math.min(Math.floor(totalBlocks * spec.longRatio), maxCells - totalBlocks)
  );

  const used: boolean[][] = Array.from({ length: rows }, () =>
    Array(cols).fill(false)
  );
  const skeleton: SkeletonBlock[] = [];
  let nextId = 1;

  // 构造所有候选 2x1 与 1x2 多米诺位置，优先靠近棋盘中轴区域以增强阻挡戏剧性
  const centerC = (cols - 1) / 2;
  const centerR = (rows - 1) / 2;
  const dominoCandidates: Array<{
    col: number;
    row: number;
    w: 1 | 2;
    h: 1 | 2;
    score: number;
  }> = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (c + 1 < cols) {
        const dist = Math.hypot(c + 0.5 - centerC, r - centerR);
        dominoCandidates.push({
          col: c,
          row: r,
          w: 2,
          h: 1,
          score: dist + rng() * 2.2,
        });
      }
      if (r + 1 < rows) {
        const dist = Math.hypot(c - centerC, r + 0.5 - centerR);
        dominoCandidates.push({
          col: c,
          row: r,
          w: 1,
          h: 2,
          score: dist + rng() * 2.2,
        });
      }
    }
  }

  dominoCandidates.sort((a, b) => a.score - b.score);

  let placedLong = 0;
  for (const cand of dominoCandidates) {
    if (placedLong >= maxLongBlocks) break;
    let overlap = false;
    for (let dr = 0; dr < cand.h; dr++) {
      for (let dc = 0; dc < cand.w; dc++) {
        if (used[cand.row + dr][cand.col + dc]) {
          overlap = true;
          break;
        }
      }
    }
    if (!overlap) {
      for (let dr = 0; dr < cand.h; dr++) {
        for (let dc = 0; dc < cand.w; dc++) {
          used[cand.row + dr][cand.col + dc] = true;
        }
      }
      skeleton.push({
        id: nextId++,
        col: cand.col,
        row: cand.row,
        w: cand.w,
        h: cand.h,
      });
      placedLong++;
    }
  }

  // 剩余块用 1x1 填充，按中心聚拢度 + 微扰排序，自然形成圆润饱满的棋盘轮廓
  const neededSingles = totalBlocks - placedLong;
  const singleCandidates: Array<{ col: number; row: number; score: number }> = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!used[r][c]) {
        const normC = (c - centerC) / Math.max(1, cols / 2);
        const normR = (r - centerR) / Math.max(1, rows / 2);
        const dist = Math.hypot(normC, normR);
        singleCandidates.push({
          col: c,
          row: r,
          score: dist + rng() * 0.45,
        });
      }
    }
  }
  singleCandidates.sort((a, b) => a.score - b.score);

  for (let i = 0; i < neededSingles && i < singleCandidates.length; i++) {
    const cell = singleCandidates[i];
    used[cell.row][cell.col] = true;
    skeleton.push({
      id: nextId++,
      col: cell.col,
      row: cell.row,
      w: 1,
      h: 1,
    });
  }

  return skeleton;
}

/**
 * 统计若在初始满盘状态下，block 沿 dir 射线上被多少个已剥离块阻挡
 */
function countInitialBlockersOnRay(
  block: JellyBlock,
  dir: Direction,
  cols: number,
  rows: number,
  fullGrid: readonly (readonly number[])[]
): number {
  const blockers = new Set<number>();
  if (dir === 'up') {
    for (let c = block.col; c < block.col + block.w; c++) {
      for (let r = block.row - 1; r >= 0; r--) {
        if (fullGrid[r][c] !== -1 && fullGrid[r][c] !== block.id) blockers.add(fullGrid[r][c]);
      }
    }
  } else if (dir === 'down') {
    for (let c = block.col; c < block.col + block.w; c++) {
      for (let r = block.row + block.h; r < rows; r++) {
        if (fullGrid[r][c] !== -1 && fullGrid[r][c] !== block.id) blockers.add(fullGrid[r][c]);
      }
    }
  } else if (dir === 'left') {
    for (let r = block.row; r < block.row + block.h; r++) {
      for (let c = block.col - 1; c >= 0; c--) {
        if (fullGrid[r][c] !== -1 && fullGrid[r][c] !== block.id) blockers.add(fullGrid[r][c]);
      }
    }
  } else {
    for (let r = block.row; r < block.row + block.h; r++) {
      for (let c = block.col + block.w; c < cols; c++) {
        if (fullGrid[r][c] !== -1 && fullGrid[r][c] !== block.id) blockers.add(fullGrid[r][c]);
      }
    }
  }
  return blockers.size;
}

/**
 * 逆向剥离定序与方向赋予：
 * 每一步从当前剩余果冻中选出一个“无剩余阻挡”的合法方向，优先挑选在开局时穿过已剥离块的方向，
 * 从而在保证 0 死锁环路的前提下，制造层层互锁的解堵乐趣！
 */
function peelOrderAndDirections(
  blocks: JellyBlock[],
  cols: number,
  rows: number,
  interleave: 1 | 2 | 3,
  rng: () => number
): { order: number[]; exitDirsAtStep: Map<number, Direction> } {
  const fullGrid = buildOccupancyGrid(cols, rows, blocks);
  const remaining = [...blocks];
  const order: number[] = [];
  const exitDirsAtStep = new Map<number, Direction>();

  const crossWeight = interleave === 1 ? 1.5 : interleave === 2 ? 4.0 : 6.5;

  while (remaining.length > 0) {
    const remGrid = buildOccupancyGrid(cols, rows, remaining);
    const candidates: Array<{
      idx: number;
      dir: Direction;
      weight: number;
    }> = [];

    for (let i = 0; i < remaining.length; i++) {
      const b = remaining[i];
      for (const dir of ALL_DIRECTIONS) {
        const ray = checkBlockExitRay(b, dir, cols, rows, remGrid);
        if (ray.clear) {
          const initialBlockers = countInitialBlockersOnRay(
            b,
            dir,
            cols,
            rows,
            fullGrid
          );
          const longBonus = b.w * b.h > 1 ? 1.35 : 1.0;
          const weight = (1 + initialBlockers * crossWeight) * longBonus;
          candidates.push({ idx: i, dir, weight });
        }
      }
    }

    // 轮盘赌按权重采样
    let totalW = 0;
    for (const c of candidates) totalW += c.weight;
    let pick = rng() * totalW;
    let chosen = candidates[candidates.length - 1];
    for (const c of candidates) {
      pick -= c.weight;
      if (pick <= 0) {
        chosen = c;
        break;
      }
    }

    const [pickedBlock] = remaining.splice(chosen.idx, 1);
    pickedBlock.dir = chosen.dir;
    order.push(pickedBlock.id);
    exitDirsAtStep.set(pickedBlock.id, chosen.dir);
  }

  return { order, exitDirsAtStep };
}

/**
 * 沿剥离序列生成受控交错的颜色流，数学上严格保证：
 * - 同时处于未凑齐状态的异色组数 <= maxConcurrentOpen (最高 3 组)
 * - 未凑齐驻留槽占用 <= nonCompletingCap (最高 5 格)，凑齐第 3 颗瞬间最高触及 6 格随即消除降回 3 格！
 */
function buildDockSafeColorSequence(
  tripletsCount: number,
  numColors: number,
  interleave: 1 | 2 | 3,
  rng: () => number
): { colors: JellyColor[]; matchesBeforeStep: number[] } {
  const tripletPool: JellyColor[] = [];
  for (let i = 0; i < tripletsCount; i++) {
    tripletPool.push((i % numColors) as JellyColor);
  }
  shuffleInPlace(tripletPool, rng);

  const maxConcurrentOpen = interleave === 1 ? 2 : 3;
  const nonCompletingCap = interleave === 1 ? 3 : interleave === 2 ? 4 : 5;

  const open: Array<{ color: JellyColor; placed: 1 | 2 }> = [];
  let poolIdx = 0;
  const colors: JellyColor[] = [];
  const matchesBeforeStep: number[] = [];
  let completedMatches = 0;

  const totalSteps = tripletsCount * 3;
  for (let step = 0; step < totalSteps; step++) {
    matchesBeforeStep.push(completedMatches);
    const currentDockUsed = open.reduce((sum, item) => sum + item.placed, 0);

    type Action =
      | { kind: 'open_new'; poolColor: JellyColor; weight: number }
      | { kind: 'advance'; openIdx: number; weight: number };

    const actions: Action[] = [];

    // 动作1：从池中开启一组当前未在槽内的颜色
    if (
      poolIdx < tripletPool.length &&
      open.length < maxConcurrentOpen &&
      currentDockUsed + 1 <= nonCompletingCap
    ) {
      // 查找池中第一个不在 open 中的颜色并交换至 poolIdx
      let swapCandidate = -1;
      for (let p = poolIdx; p < tripletPool.length; p++) {
        if (!open.some((o) => o.color === tripletPool[p])) {
          swapCandidate = p;
          break;
        }
      }
      if (swapCandidate !== -1) {
        const tmp = tripletPool[poolIdx];
        tripletPool[poolIdx] = tripletPool[swapCandidate];
        tripletPool[swapCandidate] = tmp;
        const openWeight = interleave === 1 ? 1.2 : interleave === 2 ? 3.0 : 5.0;
        actions.push({
          kind: 'open_new',
          poolColor: tripletPool[poolIdx],
          weight: openWeight,
        });
      }
    }

    // 动作2：推进已开启的颜色组 (1->2 或 2->3 消除!)
    for (let i = 0; i < open.length; i++) {
      const entry = open[i];
      if (entry.placed === 2) {
        // 凑成三消！交错越高，越倾向于等到槽位接近上限再消除以拉高刺激感
        const completeWeight =
          currentDockUsed >= nonCompletingCap ? 8.0 : interleave === 3 ? 1.2 : 2.8;
        actions.push({ kind: 'advance', openIdx: i, weight: completeWeight });
      } else if (currentDockUsed + 1 <= nonCompletingCap) {
        actions.push({ kind: 'advance', openIdx: i, weight: 2.5 });
      }
    }

    // 极端兜底：若池中剩余颜色与槽内颜色冲突且无其他动作，优先完成任意已开组
    if (actions.length === 0 && open.length > 0) {
      actions.push({ kind: 'advance', openIdx: 0, weight: 1 });
    } else if (actions.length === 0 && poolIdx < tripletPool.length) {
      actions.push({ kind: 'open_new', poolColor: tripletPool[poolIdx], weight: 1 });
    }

    let sumW = 0;
    for (const a of actions) sumW += a.weight;
    let pick = rng() * sumW;
    let chosen = actions[actions.length - 1];
    for (const a of actions) {
      pick -= a.weight;
      if (pick <= 0) {
        chosen = a;
        break;
      }
    }

    if (chosen.kind === 'open_new') {
      poolIdx++;
      open.push({ color: chosen.poolColor, placed: 1 });
      colors.push(chosen.poolColor);
    } else {
      const target = open[chosen.openIdx];
      colors.push(target.color);
      if (target.placed === 2) {
        open.splice(chosen.openIdx, 1);
        completedMatches++;
      } else {
        target.placed = 2;
      }
    }
  }

  return { colors, matchesBeforeStep };
}

/**
 * 为当前残局重新赋予 100% 合法可解的逃生方向（供「旋风洗牌」道具调用）
 */
export function reshuffleBoardDirections(
  blocks: JellyBlock[],
  cols: number,
  rows: number,
  seed: number
): void {
  const rng = createPRNG(seed);
  // 拷贝临时块执行逆向剥离定方向
  const clones = blocks.map((b) => ({ ...b }));
  const { exitDirsAtStep } = peelOrderAndDirections(clones, cols, rows, 2, rng);
  for (const b of blocks) {
    const newDir = exitDirsAtStep.get(b.id);
    if (newDir) {
      b.dir = newDir;
    }
  }
}

/**
 * 评估普通玩家（直觉贪心：优先点能凑槽内同色的块，否则随机点可滑出的块）在该棋盘上的暴毙率
 */
export function estimateGreedyFailRate(
  cols: number,
  rows: number,
  blocks: readonly JellyBlock[],
  trials: number,
  rng: () => number
): number {
  let fails = 0;

  for (let t = 0; t < trials; t++) {
    const engine = new BoardEngine(cols, rows, blocks);
    let safety = 0;

    while (!engine.isWinState() && !engine.isLoseState() && safety++ < 300) {
      const grid = buildOccupancyGrid(cols, rows, engine.blocks);
      const movable: JellyBlock[] = [];
      for (const b of engine.blocks) {
        if (b.iceLayers === 0) {
          const ray = checkBlockExitRay(b, b.dir, cols, rows, grid);
          if (ray.clear) movable.push(b);
        }
      }

      if (movable.length === 0) {
        break;
      }

      // 模拟普通直觉玩家：70% 概率贪心点槽内已有的已知同色块，30% 随机乱点
      let chosen = movable[Math.floor(rng() * movable.length)];
      if (rng() < 0.7 && engine.dock.length > 0) {
        const dockColors = new Set(engine.dock.map((d) => d.color));
        const matching = movable.filter(
          (b) => b.special !== 'mystery' && dockColors.has(b.color)
        );
        if (matching.length > 0) {
          chosen = matching[Math.floor(rng() * matching.length)];
        }
      }

      engine.tapBlock(chosen.id, safety);
    }

    if (!engine.isWinState()) {
      fails++;
    }
  }

  return fails / Math.max(1, trials);
}

/**
 * 验证理想通关序列在真实引擎中 100% 零道具通关
 */
export function verifySolutionOnEngine(
  cols: number,
  rows: number,
  blocks: readonly JellyBlock[],
  solutionOrder: readonly number[]
): boolean {
  const engine = new BoardEngine(cols, rows, blocks);
  for (const id of solutionOrder) {
    const res = engine.tapBlock(id, engine.movesMade);
    if (!res.ok || engine.isLoseState()) {
      return false;
    }
  }
  return engine.isWinState();
}

/**
 * 生成单张候选棋盘
 */
function generateSingleCandidate(spec: LevelSpec, attemptSeed: number): GeneratedBoard | null {
  const rng = createPRNG(attemptSeed);
  const skeleton = buildTiledSkeleton(spec, rng);

  const blocks: JellyBlock[] = skeleton.map((s) => ({
    ...s,
    dir: 'up',
    color: 0,
    special: 'none',
    iceLayers: 0,
    revealed: true,
  }));

  const blockMap = new Map<number, JellyBlock>();
  for (const b of blocks) blockMap.set(b.id, b);

  const { order, exitDirsAtStep } = peelOrderAndDirections(
    blocks,
    spec.cols,
    spec.rows,
    spec.interleave,
    rng
  );

  const actualTriplets = Math.floor(blocks.length / 3);
  const { colors, matchesBeforeStep } = buildDockSafeColorSequence(
    actualTriplets,
    spec.numColors,
    spec.interleave,
    rng
  );

  for (let i = 0; i < order.length; i++) {
    const b = blockMap.get(order[i])!;
    b.color = colors[i];
  }

  // 1. 注入冰封果冻（仅选择理想步序前已完成 >= 1 次三消的位置，确保按序推进到该步时已自然解冻！）
  if (spec.iceCount > 0) {
    const iceCandidates: number[] = [];
    for (let i = 3; i < order.length; i++) {
      if (matchesBeforeStep[i] >= 1) {
        iceCandidates.push(i);
      }
    }
    shuffleInPlace(iceCandidates, rng);
    const count = Math.min(spec.iceCount, iceCandidates.length);
    for (let k = 0; k < count; k++) {
      const stepIdx = iceCandidates[k];
      const b = blockMap.get(order[stepIdx])!;
      b.special = 'ice';
      const maxSafeIce = Math.min(3, matchesBeforeStep[stepIdx]);
      b.iceLayers = randInt(rng, 1, maxSafeIce);
    }
  }

  // 2. 注入盲盒果冻
  if (spec.mysteryCount > 0) {
    const mysCandidates: number[] = [];
    for (let i = 2; i < order.length; i++) {
      const b = blockMap.get(order[i])!;
      if (b.special === 'none') {
        mysCandidates.push(i);
      }
    }
    shuffleInPlace(mysCandidates, rng);
    const count = Math.min(spec.mysteryCount, mysCandidates.length);
    for (let k = 0; k < count; k++) {
      const b = blockMap.get(order[mysCandidates[k]])!;
      b.special = 'mystery';
      b.revealed = false;
    }
  }

  // 3. 注入调皮转向果冻（仅 1x1 未占用特殊属性块；初始方向逆时针回退 stepIdx % 4 步！）
  if (spec.spinnerCount > 0) {
    const spinCandidates: number[] = [];
    for (let i = 1; i < order.length; i++) {
      const b = blockMap.get(order[i])!;
      if (b.special === 'none' && b.w === 1 && b.h === 1) {
        spinCandidates.push(i);
      }
    }
    shuffleInPlace(spinCandidates, rng);
    const count = Math.min(spec.spinnerCount, spinCandidates.length);
    for (let k = 0; k < count; k++) {
      const stepIdx = spinCandidates[k];
      const b = blockMap.get(order[stepIdx])!;
      const targetExitDir = exitDirsAtStep.get(b.id)!;
      b.special = 'spinner';
      // 理想解在第 stepIdx 步点击它之前，恰好已有 stepIdx 颗果冻滑出，每次顺时针转 1 步
      b.dir = rotateDirection(targetExitDir, -(stepIdx % 4));
    }
  }

  // 终极防线：在真实状态机上跑一遍完整理想解，确保 100% 零道具通关！
  if (!verifySolutionOnEngine(spec.cols, spec.rows, blocks, order)) {
    return null;
  }

  const estimatedFailRate = estimateGreedyFailRate(
    spec.cols,
    spec.rows,
    blocks,
    18,
    rng
  );

  return {
    spec,
    blocks,
    solutionOrder: order,
    estimatedFailRate,
  };
}

/**
 * 对外主入口：生成兼具 100% 必有解保证与目标张力曲线的高品质棋盘
 */
export function generateLevelBoard(spec: LevelSpec): GeneratedBoard {
  const maxAttempts = spec.minTension > 0 ? 7 : 2;
  let best: GeneratedBoard | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate = generateSingleCandidate(
      spec,
      spec.seed + attempt * 104729
    );
    if (!candidate) continue;

    if (!best || candidate.estimatedFailRate > best.estimatedFailRate) {
      best = candidate;
    }
    if (candidate.estimatedFailRate >= spec.minTension) {
      return candidate;
    }
  }

  if (best) return best;

  // 安全回退（无特殊机关兜底）
  const fallbackSpec: LevelSpec = {
    ...spec,
    iceCount: 0,
    spinnerCount: 0,
    minTension: 0,
  };
  return generateSingleCandidate(fallbackSpec, spec.seed + 999983)!;
}
