import { Direction } from './types';

/**
 * Mulberry32 确定性随机数生成器
 * 确保相同种子在 Web 浏览器与微信小游戏端生成 100% 一致的关卡
 */
export function createPRNG(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randInt(rng: () => number, min: number, maxInclusive: number): number {
  return min + Math.floor(rng() * (maxInclusive - min + 1));
}

export function shuffleInPlace<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export const ALL_DIRECTIONS: Direction[] = ['up', 'right', 'down', 'left'];

export function rotateDirection(dir: Direction, stepsCW: number): Direction {
  const idx = ALL_DIRECTIONS.indexOf(dir);
  const next = ((idx + stepsCW) % 4 + 4) % 4;
  return ALL_DIRECTIONS[next];
}

export function directionDelta(dir: Direction): { dc: number; dr: number } {
  switch (dir) {
    case 'up':
      return { dc: 0, dr: -1 };
    case 'right':
      return { dc: 1, dr: 0 };
    case 'down':
      return { dc: 0, dr: 1 };
    case 'left':
      return { dc: -1, dr: 0 };
  }
}
