export type Direction = 'up' | 'right' | 'down' | 'left';

export type JellyColor = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type SpecialType = 'none' | 'ice' | 'mystery' | 'spinner';

export type GameMode = 'campaign' | 'daily';

export interface JellyBlock {
  id: number;
  col: number;
  row: number;
  w: 1 | 2;
  h: 1 | 2;
  dir: Direction;
  color: JellyColor;
  special: SpecialType;
  /** 剩余冰封层数（0 表示未冰封或已解冻，每发生一次三消减 1） */
  iceLayers: number;
  /** 盲盒是否已揭晓颜色（飞入槽位后置为 true） */
  revealed: boolean;
}

export interface DockItem {
  id: number;
  color: JellyColor;
  /** 来源棋盘坐标（用于计算抛物线飞行起点） */
  fromCol: number;
  fromRow: number;
  w: 1 | 2;
  h: 1 | 2;
  enteredAt: number;
}

export interface LevelSpec {
  mode: GameMode;
  levelNumber: number;
  /** 每日挑战子阶段：1 热身爽盘，2 今日高难残局 */
  stageIndex: number;
  totalStages: number;
  seed: number;
  title: string;
  subtitle: string;
  cols: number;
  rows: number;
  numColors: number;
  triplets: number;
  longRatio: number;
  iceCount: number;
  mysteryCount: number;
  spinnerCount: number;
  /** 逆向染色交错深度 (1=平缓, 2=中度槽压, 3=高压烧脑) */
  interleave: 1 | 2 | 3;
  /** 目标最低贪心暴毙率 (0~1)，用于筛选有张力的好图 */
  minTension: number;
}

export interface GeneratedBoard {
  spec: LevelSpec;
  blocks: JellyBlock[];
  /** 保证零道具 100% 可通关的果冻 id 序列 */
  solutionOrder: number[];
  /** 随机贪心模拟器的失败率 (0~1)，衡量卡点张力 */
  estimatedFailRate: number;
}

export type PowerUpType = 'stash3' | 'extraSlot' | 'shuffle';

export interface PlayerProgress {
  currentLevel: number;
  streak: number;
  bestStreak: number;
  dailyCompletedDate: string; // 'YYYY-MM-DD'
  dailyBestTimeSec: number;
  dailyRevivesUsed: number;
  soundEnabled: boolean;
  colorblindBadges: boolean;
}
