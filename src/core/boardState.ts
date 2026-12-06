import { directionDelta, rotateDirection } from './prng';
import { Direction, DockItem, JellyBlock, JellyColor } from './types';

export interface RayCheckResult {
  clear: boolean;
  /** 距离最近障碍物前的空闲格数（用于受阻冲刺回弹动画） */
  freeCells: number;
  /** 第一批直接挡路的果冻 ID 列表 */
  blockerIds: number[];
}

/**
 * 构建网格查找表：grid[row][col] = blockId | -1
 */
export function buildOccupancyGrid(
  cols: number,
  rows: number,
  blocks: readonly JellyBlock[]
): number[][] {
  const grid: number[][] = Array.from({ length: rows }, () => Array(cols).fill(-1));
  for (const b of blocks) {
    for (let dr = 0; dr < b.h; dr++) {
      for (let dc = 0; dc < b.w; dc++) {
        const r = b.row + dr;
        const c = b.col + dc;
        if (r >= 0 && r < rows && c >= 0 && c < cols) {
          grid[r][c] = b.id;
        }
      }
    }
  }
  return grid;
}

/**
 * 射线阻挡检测：支持 1x1、2x1、1x2 异形块沿任意方向滑出
 */
export function checkBlockExitRay(
  block: JellyBlock,
  dir: Direction,
  cols: number,
  rows: number,
  grid: readonly (readonly number[])[]
): RayCheckResult {
  const { dc, dr } = directionDelta(dir);

  // 确定块在该方向的前沿起点坐标列表
  const frontCells: Array<{ c: number; r: number }> = [];
  if (dir === 'up') {
    for (let c = block.col; c < block.col + block.w; c++) {
      frontCells.push({ c, r: block.row });
    }
  } else if (dir === 'down') {
    for (let c = block.col; c < block.col + block.w; c++) {
      frontCells.push({ c, r: block.row + block.h - 1 });
    }
  } else if (dir === 'left') {
    for (let r = block.row; r < block.row + block.h; r++) {
      frontCells.push({ c: block.col, r });
    }
  } else {
    for (let r = block.row; r < block.row + block.h; r++) {
      frontCells.push({ c: block.col + block.w - 1, r });
    }
  }

  let step = 1;
  while (true) {
    let anyInside = false;
    const blockers = new Set<number>();

    for (const fc of frontCells) {
      const nc = fc.c + dc * step;
      const nr = fc.r + dr * step;
      if (nc >= 0 && nc < cols && nr >= 0 && nr < rows) {
        anyInside = true;
        const occ = grid[nr][nc];
        if (occ !== -1 && occ !== block.id) {
          blockers.add(occ);
        }
      }
    }

    if (blockers.size > 0) {
      return {
        clear: false,
        freeCells: step - 1,
        blockerIds: Array.from(blockers),
      };
    }

    if (!anyInside) {
      return {
        clear: true,
        freeCells: step - 1,
        blockerIds: [],
      };
    }

    step++;
  }
}

export interface MoveOutcome {
  ok: boolean;
  reason?: 'frozen' | 'blocked' | 'not_found' | 'dock_full';
  ray?: RayCheckResult;
  /** 飞入缓冲槽的目标槽位索引（同色自动归拢插队后） */
  insertedIndex?: number;
  /** 若本次入槽触发三消，返回消除的颜色与被移除的 3 个果冻 ID */
  matched?: {
    color: JellyColor;
    removedIds: number[];
    insertIndexStart: number;
  };
  /** 本次三消震碎或削减冰层的果冻 ID 列表 */
  thawedBlockIds?: number[];
  /** 本次移动后顺时针旋转了 90° 的调皮转向果冻 ID 列表 */
  rotatedSpinnerIds?: number[];
  isWin?: boolean;
  isLose?: boolean;
}

/**
 * 纯逻辑棋盘引擎：可供 UI 实时驱动，也可供生成器无头（Headless）高速模拟验证
 */
export class BoardEngine {
  readonly cols: number;
  readonly rows: number;
  blocks: JellyBlock[];
  dock: DockItem[] = [];
  stash: DockItem[] = [];
  maxDockSlots = 7;
  movesMade = 0;
  matchesCount = 0;
  comboCount = 0;
  lastMatchMove = -99;

  usedExtraSlot = false;
  revivesUsed = 0;
  powerUpsUsed = 0;

  constructor(cols: number, rows: number, initialBlocks: readonly JellyBlock[]) {
    this.cols = cols;
    this.rows = rows;
    this.blocks = initialBlocks.map((b) => ({ ...b }));
  }

  clone(): BoardEngine {
    const copy = new BoardEngine(this.cols, this.rows, this.blocks);
    copy.dock = this.dock.map((d) => ({ ...d }));
    copy.stash = this.stash.map((s) => ({ ...s }));
    copy.maxDockSlots = this.maxDockSlots;
    copy.movesMade = this.movesMade;
    copy.matchesCount = this.matchesCount;
    copy.comboCount = this.comboCount;
    copy.lastMatchMove = this.lastMatchMove;
    copy.usedExtraSlot = this.usedExtraSlot;
    copy.revivesUsed = this.revivesUsed;
    copy.powerUpsUsed = this.powerUpsUsed;
    return copy;
  }

  isLoseState(): boolean {
    return this.dock.length >= this.maxDockSlots;
  }

  isWinState(): boolean {
    return this.blocks.length === 0 && this.dock.length === 0 && this.stash.length === 0;
  }

  /**
   * 尝试点击棋盘上的某个果冻
   */
  tapBlock(blockId: number, timestamp = 0): MoveOutcome {
    if (this.isLoseState()) {
      return { ok: false, reason: 'dock_full' };
    }

    const idx = this.blocks.findIndex((b) => b.id === blockId);
    if (idx === -1) {
      return { ok: false, reason: 'not_found' };
    }

    const block = this.blocks[idx];
    if (block.iceLayers > 0) {
      return { ok: false, reason: 'frozen' };
    }

    const grid = buildOccupancyGrid(this.cols, this.rows, this.blocks);
    const ray = checkBlockExitRay(block, block.dir, this.cols, this.rows, grid);
    if (!ray.clear) {
      return { ok: false, reason: 'blocked', ray };
    }

    // 从棋盘移除该果冻
    this.blocks.splice(idx, 1);
    block.revealed = true;
    this.movesMade++;

    // 调皮转向果冻：每成功滑出 1 颗果冻，所有场上未冰封的 spinner 顺时针转 90°
    const rotatedSpinnerIds: number[] = [];
    for (const rem of this.blocks) {
      if (rem.special === 'spinner' && rem.iceLayers === 0) {
        rem.dir = rotateDirection(rem.dir, 1);
        rotatedSpinnerIds.push(rem.id);
      }
    }

    const dockOutcome = this.insertIntoDock(
      {
        id: block.id,
        color: block.color,
        fromCol: block.col,
        fromRow: block.row,
        w: block.w,
        h: block.h,
        enteredAt: timestamp,
      },
      this.movesMade
    );

    return {
      ok: true,
      ray,
      insertedIndex: dockOutcome.insertedIndex,
      matched: dockOutcome.matched,
      thawedBlockIds: dockOutcome.thawedBlockIds,
      rotatedSpinnerIds,
      isWin: this.isWinState(),
      isLose: this.isLoseState(),
    };
  }

  /**
   * 从临时停机坪（Stash）点击果冻飞回缓冲槽
   */
  tapStashItem(itemId: number, timestamp = 0): MoveOutcome {
    if (this.isLoseState()) {
      return { ok: false, reason: 'dock_full' };
    }
    const idx = this.stash.findIndex((s) => s.id === itemId);
    if (idx === -1) {
      return { ok: false, reason: 'not_found' };
    }
    const [item] = this.stash.splice(idx, 1);
    this.movesMade++;

    const dockOutcome = this.insertIntoDock(
      { ...item, enteredAt: timestamp },
      this.movesMade
    );

    return {
      ok: true,
      insertedIndex: dockOutcome.insertedIndex,
      matched: dockOutcome.matched,
      thawedBlockIds: dockOutcome.thawedBlockIds,
      rotatedSpinnerIds: [],
      isWin: this.isWinState(),
      isLose: this.isLoseState(),
    };
  }

  private insertIntoDock(
    item: DockItem,
    currentMove: number
  ): {
    insertedIndex: number;
    matched?: MoveOutcome['matched'];
    thawedBlockIds: number[];
  } {
    // 同色自动归拢插队：找到槽内最后一个同色果冻位置，插在其右侧
    let lastSameIdx = -1;
    for (let i = 0; i < this.dock.length; i++) {
      if (this.dock[i].color === item.color) {
        lastSameIdx = i;
      }
    }

    const insertIdx = lastSameIdx >= 0 ? lastSameIdx + 1 : this.dock.length;
    this.dock.splice(insertIdx, 0, item);

    // 检查该颜色是否凑满 3 颗
    const sameIndices: number[] = [];
    for (let i = 0; i < this.dock.length; i++) {
      if (this.dock[i].color === item.color) {
        sameIndices.push(i);
      }
    }

    let matched: MoveOutcome['matched'];
    const thawedBlockIds: number[] = [];

    if (sameIndices.length >= 3) {
      const targetThree = sameIndices.slice(0, 3);
      const removedIds = targetThree.map((idx) => this.dock[idx].id);
      const insertIndexStart = targetThree[0];

      // 从后往前删除避免索引偏移
      for (let k = targetThree.length - 1; k >= 0; k--) {
        this.dock.splice(targetThree[k], 1);
      }

      this.matchesCount++;
      if (currentMove - this.lastMatchMove <= 3) {
        this.comboCount++;
      } else {
        this.comboCount = 1;
      }
      this.lastMatchMove = currentMove;

      matched = {
        color: item.color,
        removedIds,
        insertIndexStart,
      };

      // 每次三消震碎场上所有冰封果冻 1 层冰
      for (const b of this.blocks) {
        if (b.iceLayers > 0) {
          b.iceLayers = Math.max(0, b.iceLayers - 1);
          thawedBlockIds.push(b.id);
        }
      }
    }

    return {
      insertedIndex: insertIdx,
      matched,
      thawedBlockIds,
    };
  }

  /**
   * 救命道具 1 / 满槽复活：将缓冲槽前 3 颗果冻移至下方临时停机坪
   */
  applyStashThree(isRevive = false): DockItem[] {
    if (this.dock.length === 0) return [];
    const count = Math.min(3, this.dock.length);
    const moved = this.dock.splice(0, count);
    this.stash.push(...moved);
    if (isRevive) {
      this.revivesUsed++;
    } else {
      this.powerUpsUsed++;
    }
    return moved;
  }

  /**
   * 救命道具 2：本局永久解锁第 8 格缓冲槽
   */
  applyExtraSlot(): boolean {
    if (this.usedExtraSlot || this.maxDockSlots >= 8) return false;
    this.maxDockSlots = 8;
    this.usedExtraSlot = true;
    this.powerUpsUsed++;
    return true;
  }
}
