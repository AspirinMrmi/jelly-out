import { LevelSpec } from './types';

/**
 * 获取北京时间 YYYY-MM-DD 字符串与整型日期种子
 */
export function getBeijingDateInfo(now: Date = new Date()): {
  dateStr: string;
  dateSeed: number;
  hourBeijing: number;
} {
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60_000;
  const bj = new Date(utcMs + 8 * 3600_000);
  const y = bj.getFullYear();
  const m = String(bj.getMonth() + 1).padStart(2, '0');
  const d = String(bj.getDate()).padStart(2, '0');
  const dateStr = `${y}-${m}-${d}`;
  const dateSeed = Number(`${y}${m}${d}`);
  return { dateStr, dateSeed, hourBeijing: bj.getHours() };
}

/**
 * 主线关卡数值曲线：兼顾新手秒懂、3大机关渐进解锁与波浪式卡点心流
 */
export function getCampaignLevelSpec(level: number): LevelSpec {
  const lv = Math.max(1, Math.floor(level));
  const seed = 20260000 + lv * 7919;

  // 新手蜜月期 Lv.1 ~ Lv.4
  if (lv === 1) {
    return {
      mode: 'campaign',
      levelNumber: 1,
      stageIndex: 1,
      totalStages: 1,
      seed,
      title: '第 1 关',
      subtitle: '轻点无阻挡果冻，凑 3 个同色消除！',
      cols: 5,
      rows: 5,
      numColors: 3,
      triplets: 5, // 15 颗
      longRatio: 0.12,
      iceCount: 0,
      mysteryCount: 0,
      spinnerCount: 0,
      interleave: 1,
      minTension: 0,
    };
  }

  if (lv <= 4) {
    return {
      mode: 'campaign',
      levelNumber: lv,
      stageIndex: 1,
      totalStages: 1,
      seed,
      title: `第 ${lv} 关`,
      subtitle: lv === 2 ? '长条果冻能挡住两条路线哦' : '观察箭头方向，先挪开挡路鬼',
      cols: 6,
      rows: 6,
      numColors: 4,
      triplets: 6 + lv, // 24 ~ 30 颗
      longRatio: 0.2,
      iceCount: 0,
      mysteryCount: 0,
      spinnerCount: 0,
      interleave: lv === 4 ? 2 : 1,
      minTension: lv === 4 ? 0.2 : 0.05,
    };
  }

  // 首机关破冰 Lv.5 ~ Lv.9（解锁冰封果冻）
  if (lv <= 9) {
    const isPeak = lv === 8;
    return {
      mode: 'campaign',
      levelNumber: lv,
      stageIndex: 1,
      totalStages: 1,
      seed,
      title: `第 ${lv} 关`,
      subtitle: lv === 5 ? '新机关：冰封果冻！每次三消可震碎一层冰' : '留意冰块上的数字，提前规划三消',
      cols: 6,
      rows: 7,
      numColors: lv >= 7 ? 5 : 4,
      triplets: isPeak ? 12 : 10 + Math.floor((lv - 5) / 2), // 30 ~ 36 颗
      longRatio: 0.24,
      iceCount: lv === 5 ? 3 : 4 + (lv - 5),
      mysteryCount: 0,
      spinnerCount: 0,
      interleave: isPeak ? 3 : 2,
      minTension: isPeak ? 0.5 : 0.25,
    };
  }

  // 盲盒心跳期 Lv.10 ~ Lv.17（解锁盲盒问号果冻）
  if (lv <= 17) {
    const isRelief = lv === 14;
    const isPeak = lv === 13 || lv === 17;
    return {
      mode: 'campaign',
      levelNumber: lv,
      stageIndex: 1,
      totalStages: 1,
      seed,
      title: `第 ${lv} 关`,
      subtitle: lv === 10 ? '新机关：盲盒果冻！滑进槽位才揭晓颜色' : '预留缓冲槽余量，谨防盲盒背刺',
      cols: 7,
      rows: 8,
      numColors: lv >= 12 ? 6 : 5,
      triplets: isRelief ? 13 : isPeak ? 16 : 14, // 39 ~ 48 颗
      longRatio: 0.28,
      iceCount: 4 + (lv % 3),
      mysteryCount: lv === 10 ? 4 : 5 + Math.floor((lv - 10) / 2),
      spinnerCount: 0,
      interleave: isPeak ? 3 : 2,
      minTension: isRelief ? 0.2 : isPeak ? 0.62 : 0.4,
    };
  }

  // 动态棋盘期 Lv.18+（解锁调皮转向果冻 + 波浪式难度）
  const cyclePos = lv % 5; // 每 5 关一个峰值与喘息波浪
  const isRelief = cyclePos === 1 && lv > 20;
  const isBoss = cyclePos === 0;
  const cols = lv >= 28 ? 8 : 7;
  const rows = lv >= 35 ? 10 : 9;
  const maxTriplets = Math.floor((cols * rows * 0.78) / 3);
  const baseTriplets = Math.min(maxTriplets, 17 + Math.floor((lv - 18) / 4));
  const triplets = isRelief ? Math.max(15, baseTriplets - 2) : isBoss ? Math.min(maxTriplets, baseTriplets + 2) : baseTriplets;

  return {
    mode: 'campaign',
    levelNumber: lv,
    stageIndex: 1,
    totalStages: 1,
    seed,
    title: isBoss ? `第 ${lv} 关 · 高能挑战` : `第 ${lv} 关`,
    subtitle:
      lv === 18
        ? '新机关：调皮风车果冻！每滑走一步顺时针转 90°'
        : isBoss
          ? '高密度互锁盘，善用风车转向时机！'
          : '保持节奏，凑连击更解压',
    cols,
    rows,
    numColors: lv >= 22 ? 7 : 6,
    triplets,
    longRatio: 0.32,
    iceCount: 5 + (lv % 4),
    mysteryCount: 5 + (lv % 5),
    spinnerCount: lv === 18 ? 4 : 5 + (lv % 5),
    interleave: isRelief ? 2 : 3,
    minTension: isRelief ? 0.3 : isBoss ? 0.72 : 0.52,
  };
}

/**
 * 每日同种子全国挑战（两小节制：Stage 1 秒过爽局热身 -> Stage 2 全网同题高难大盘）
 */
export function getDailyLevelSpec(stageIndex: 1 | 2, dateInfo = getBeijingDateInfo()): LevelSpec {
  if (stageIndex === 1) {
    return {
      mode: 'daily',
      levelNumber: dateInfo.dateSeed,
      stageIndex: 1,
      totalStages: 2,
      seed: dateInfo.dateSeed * 13 + 1,
      title: `今日挑战 (${dateInfo.dateStr}) · 热身`,
      subtitle: '第 1/2 小节：5 秒清盘热身，准备迎接今日残局！',
      cols: 5,
      rows: 5,
      numColors: 3,
      triplets: 5,
      longRatio: 0.15,
      iceCount: 0,
      mysteryCount: 0,
      spinnerCount: 0,
      interleave: 1,
      minTension: 0,
    };
  }

  return {
    mode: 'daily',
    levelNumber: dateInfo.dateSeed,
    stageIndex: 2,
    totalStages: 2,
    seed: dateInfo.dateSeed * 31 + 2,
    title: `今日全国残局 (${dateInfo.dateStr})`,
    subtitle: '第 2/2 小节：全网同一张棋盘 · 逆向验证 100% 存在零道具解',
    cols: 8,
    rows: 9,
    numColors: 7,
    triplets: 21, // 63 颗高密度大盘 (含约 18 个 1x2 长果冻 -> 占用 81? 注意 63 + L <= 72 => L <= 9, 非常紧凑！)
    longRatio: 0.14,
    iceCount: 7,
    mysteryCount: 7,
    spinnerCount: 6,
    interleave: 3,
    minTension: 0.78,
  };
}
