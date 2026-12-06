import { SoundSynth } from './audio/soundSynth';
import { GAME_CONFIG } from './config';
import {
  BoardEngine,
  buildOccupancyGrid,
  checkBlockExitRay,
} from './core/boardState';
import { generateLevelBoard, reshuffleBoardDirections } from './core/generator';
import {
  getBeijingDateInfo,
  getCampaignLevelSpec,
  getDailyLevelSpec,
} from './core/levels';
import { directionDelta } from './core/prng';
import {
  Direction,
  JellyColor,
  LevelSpec,
  PlayerProgress,
  PowerUpType,
} from './core/types';
import { PlatformBridge, RewardMethod } from './platform/bridge';
import {
  directionToAngleRad,
  drawDopamineJelly,
  JellyMood,
} from './render/jellyRenderer';
import { EffectsManager } from './render/particles';
import {
  computeBeatRankInfo,
  renderVictoryCard,
  SharePosterStats,
} from './render/posterGenerator';
import {
  fillRoundRect,
  pointInRect,
  Rect,
  strokeRoundRect,
  UI_COLORS,
} from './render/theme';

type ScreenState = 'home' | 'playing';
type ModalState = 'none' | 'win' | 'lose';

interface ClickZone {
  id: string;
  rect: Rect;
  onClick: () => void;
}

interface FlyingJellyAnim {
  id: number;
  color: JellyColor;
  startX: number;
  startY: number;
  startW: number;
  startH: number;
  edgeX: number;
  edgeY: number;
  targetSlotIdx: number;
  elapsed: number;
  duration: number;
  landedSoundPlayed: boolean;
}

interface BlockedBonkAnim {
  blockId: number;
  dir: Direction;
  lungePx: number;
  elapsed: number;
  duration: number;
}

interface JiggleAnim {
  blockId: number;
  elapsed: number;
  duration: number;
}

interface SpinnerTween {
  blockId: number;
  fromAngle: number;
  toAngle: number;
  elapsed: number;
  duration: number;
}

interface DelayedMatchBurst {
  delay: number;
  slotStartIdx: number;
  color: JellyColor;
  combo: number;
  thawedCenters: Array<{ x: number; y: number }>;
}

const DEFAULT_PROGRESS: PlayerProgress = {
  currentLevel: 1,
  streak: 0,
  bestStreak: 0,
  dailyCompletedDate: '',
  dailyBestTimeSec: 0,
  dailyRevivesUsed: 0,
  soundEnabled: true,
  colorblindBadges: false,
};

export class JellyOutApp {
  private ctx: CanvasRenderingContext2D;
  private platform: PlatformBridge;
  private sound = new SoundSynth();
  private effects = new EffectsManager();

  private logicalW = 390;
  private logicalH = 844;
  private dpr = 2;

  private screen: ScreenState = 'home';
  private modal: ModalState = 'none';
  private progress: PlayerProgress = { ...DEFAULT_PROGRESS };

  // 当前对局状态
  private currentSpec!: LevelSpec;
  private engine!: BoardEngine;
  private totalInitialBlocks = 0;
  private levelStartSec = 0;
  private levelElapsedSec = 0;
  private rescuesUsedInMatch = 0;
  private pendingRewardBusy = false;
  private winLoseDelayTimer = 0;
  private pendingModal: ModalState = 'none';

  // 布局缓存（用于飞行落点与点击检测）
  private clickZones: ClickZone[] = [];
  private boardOriginX = 0;
  private boardOriginY = 0;
  private cellSize = 44;
  private dockSlotRects: Rect[] = [];
  private stashItemRects: Array<{ id: number; rect: Rect }> = [];

  // 动画状态池
  private timeSec = 0;
  private boardEnterTimer = 0;
  private flyingAnims: FlyingJellyAnim[] = [];
  private blockedAnims = new Map<number, BlockedBonkAnim>();
  private jiggleAnims = new Map<number, JiggleAnim>();
  private spinnerTweens = new Map<number, SpinnerTween>();
  private pendingBursts: DelayedMatchBurst[] = [];

  // 轻提示 Toast
  private toastText = '';
  private toastTimer = 0;

  constructor(ctx: CanvasRenderingContext2D, platform: PlatformBridge) {
    this.ctx = ctx;
    this.platform = platform;
    this.loadProgress();
    this.sound.enabled = this.progress.soundEnabled;
  }

  resize(logicalW: number, logicalH: number, dpr: number): void {
    this.logicalW = Math.max(320, logicalW);
    this.logicalH = Math.max(540, logicalH);
    this.dpr = Math.min(3, Math.max(1, dpr));
  }

  private loadProgress(): void {
    const raw = this.platform.getStorage(GAME_CONFIG.STORAGE_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as Partial<PlayerProgress>;
      this.progress = {
        ...DEFAULT_PROGRESS,
        ...parsed,
      };
    } catch {
      this.progress = { ...DEFAULT_PROGRESS };
    }
  }

  private saveProgress(): void {
    this.platform.setStorage(
      GAME_CONFIG.STORAGE_KEY,
      JSON.stringify(this.progress)
    );
  }

  private showToast(msg: string, duration = 2.0): void {
    this.toastText = msg;
    this.toastTimer = duration;
  }

  startCampaignLevel(levelNum = this.progress.currentLevel): void {
    const spec = getCampaignLevelSpec(levelNum);
    this.launchSpec(spec, true);
  }

  startDailyChallenge(stage: 1 | 2 = 1): void {
    const spec = getDailyLevelSpec(stage);
    this.launchSpec(spec, stage === 1);
  }

  private launchSpec(spec: LevelSpec, resetMatchRescues: boolean): void {
    this.currentSpec = spec;
    const generated = generateLevelBoard(spec);
    this.engine = new BoardEngine(spec.cols, spec.rows, generated.blocks);
    this.totalInitialBlocks = generated.blocks.length;

    if (resetMatchRescues) {
      this.rescuesUsedInMatch = 0;
      this.levelStartSec = this.timeSec;
    }
    this.screen = 'playing';
    this.modal = 'none';
    this.pendingModal = 'none';
    this.winLoseDelayTimer = 0;
    this.boardEnterTimer = 0;

    this.flyingAnims = [];
    this.blockedAnims.clear();
    this.jiggleAnims.clear();
    this.spinnerTweens.clear();
    this.pendingBursts = [];
    this.effects.clear();
  }

  handlePointerDown(x: number, y: number): void {
    this.sound.unlock();
    if (this.pendingRewardBusy) return;

    // 优先逆序命中 UI 交互热区（弹窗按钮在最上层）
    for (let i = this.clickZones.length - 1; i >= 0; i--) {
      const zone = this.clickZones[i];
      if (pointInRect(x, y, zone.rect)) {
        zone.onClick();
        return;
      }
    }

    if (this.screen !== 'playing' || this.modal !== 'none' || this.pendingModal !== 'none') {
      return;
    }

    // 检查是否点击了临时停机坪果冻
    for (const st of this.stashItemRects) {
      if (pointInRect(x, y, st.rect)) {
        this.onTapStashItem(st.id, st.rect);
        return;
      }
    }

    // 检查是否点击了棋盘上的果冻块
    const relX = x - this.boardOriginX;
    const relY = y - this.boardOriginY;
    if (relX < 0 || relY < 0) return;

    const col = Math.floor(relX / this.cellSize);
    const row = Math.floor(relY / this.cellSize);
    if (
      col < 0 ||
      col >= this.engine.cols ||
      row < 0 ||
      row >= this.engine.rows
    ) {
      return;
    }

    const hit = this.engine.blocks.find(
      (b) => col >= b.col && col < b.col + b.w && row >= b.row && row < b.row + b.h
    );
    if (hit) {
      this.onTapBoardBlock(hit.id);
    }
  }

  private blockRectOnScreen(col: number, row: number, w: number, h: number): Rect {
    const pad = 2.5;
    return {
      x: this.boardOriginX + col * this.cellSize + pad,
      y: this.boardOriginY + row * this.cellSize + pad,
      w: w * this.cellSize - pad * 2,
      h: h * this.cellSize - pad * 2,
    };
  }

  private onTapBoardBlock(blockId: number): void {
    const targetBlock = this.engine.blocks.find((b) => b.id === blockId);
    if (!targetBlock) return;

    const prevAngles = new Map<number, number>();
    for (const b of this.engine.blocks) {
      if (b.special === 'spinner') {
        prevAngles.set(b.id, directionToAngleRad(b.dir));
      }
    }

    const startRect = this.blockRectOnScreen(
      targetBlock.col,
      targetBlock.row,
      targetBlock.w,
      targetBlock.h
    );
    const blockColor = targetBlock.color;
    const blockDir = targetBlock.dir;

    // 预先记录场上所有冰封块中心位置（用于破冰粒子定位）
    const iceCenters = new Map<number, { x: number; y: number }>();
    for (const b of this.engine.blocks) {
      if (b.iceLayers > 0) {
        const r = this.blockRectOnScreen(b.col, b.row, b.w, b.h);
        iceCenters.set(b.id, { x: r.x + r.w / 2, y: r.y + r.h / 2 });
      }
    }

    const outcome = this.engine.tapBlock(blockId, this.timeSec);

    if (!outcome.ok) {
      if (outcome.reason === 'frozen') {
        this.sound.playFrozenTap();
        this.platform.vibrateLight();
        this.jiggleAnims.set(blockId, { blockId, elapsed: 0, duration: 0.28 });
        this.effects.spawnFloatingText(
          startRect.x + startRect.w / 2,
          startRect.y,
          `还需 ${targetBlock.iceLayers} 次消除破冰 ❄️`,
          '#0088CC',
          0.9
        );
      } else if (outcome.reason === 'blocked' && outcome.ray) {
        this.sound.playBlocked();
        this.platform.vibrateLight();
        const lungePx = (outcome.ray.freeCells + 0.3) * this.cellSize;
        this.blockedAnims.set(blockId, {
          blockId,
          dir: blockDir,
          lungePx,
          elapsed: 0,
          duration: 0.24,
        });
        for (const bid of outcome.ray.blockerIds) {
          this.jiggleAnims.set(bid, { blockId: bid, elapsed: 0, duration: 0.24 });
        }
      }
      return;
    }

    // 成功滑出！
    this.sound.playSlideOut();
    this.platform.vibrateLight();

    const { dc, dr } = directionDelta(blockDir);
    const exitDist = ((outcome.ray?.freeCells ?? 1) + 1.1) * this.cellSize;
    const edgeX = startRect.x + dc * exitDist;
    const edgeY = startRect.y + dr * exitDist;

    this.flyingAnims.push({
      id: blockId,
      color: blockColor,
      startX: startRect.x,
      startY: startRect.y,
      startW: startRect.w,
      startH: startRect.h,
      edgeX,
      edgeY,
      targetSlotIdx: Math.min(
        this.dockSlotRects.length - 1,
        outcome.insertedIndex ?? 0
      ),
      elapsed: 0,
      duration: 0.25,
      landedSoundPlayed: false,
    });

    // 调皮转向果冻平滑旋转补间
    if (outcome.rotatedSpinnerIds) {
      for (const sid of outcome.rotatedSpinnerIds) {
        const oldAng = prevAngles.get(sid) ?? 0;
        this.spinnerTweens.set(sid, {
          blockId: sid,
          fromAngle: oldAng,
          toAngle: oldAng + Math.PI / 2,
          elapsed: 0,
          duration: 0.18,
        });
      }
    }

    this.handlePostMoveOutcome(outcome, iceCenters);
  }

  private onTapStashItem(itemId: number, startRect: Rect): void {
    const stashItem = this.engine.stash.find((s) => s.id === itemId);
    if (!stashItem) return;
    const itemColor = stashItem.color;

    const iceCenters = new Map<number, { x: number; y: number }>();
    for (const b of this.engine.blocks) {
      if (b.iceLayers > 0) {
        const r = this.blockRectOnScreen(b.col, b.row, b.w, b.h);
        iceCenters.set(b.id, { x: r.x + r.w / 2, y: r.y + r.h / 2 });
      }
    }

    const outcome = this.engine.tapStashItem(itemId, this.timeSec);
    if (!outcome.ok) return;

    this.sound.playSlideOut();
    this.platform.vibrateLight();

    this.flyingAnims.push({
      id: itemId,
      color: itemColor,
      startX: startRect.x,
      startY: startRect.y,
      startW: startRect.w,
      startH: startRect.h,
      edgeX: startRect.x,
      edgeY: startRect.y - 24,
      targetSlotIdx: Math.min(
        this.dockSlotRects.length - 1,
        outcome.insertedIndex ?? 0
      ),
      elapsed: 0,
      duration: 0.2,
      landedSoundPlayed: false,
    });

    this.handlePostMoveOutcome(outcome, iceCenters);
  }

  private handlePostMoveOutcome(
    outcome: ReturnType<BoardEngine['tapBlock']>,
    iceCenters: Map<number, { x: number; y: number }>
  ): void {
    if (outcome.matched) {
      const thawedCenters: Array<{ x: number; y: number }> = [];
      for (const tid of outcome.thawedBlockIds ?? []) {
        const pt = iceCenters.get(tid);
        if (pt) thawedCenters.push(pt);
      }

      this.pendingBursts.push({
        delay: 0.22,
        slotStartIdx: outcome.matched.insertIndexStart,
        color: outcome.matched.color,
        combo: this.engine.comboCount,
        thawedCenters,
      });
    }

    if (outcome.isWin) {
      this.levelElapsedSec = Math.max(1, this.timeSec - this.levelStartSec);
      this.pendingModal = 'win';
      this.winLoseDelayTimer = 0.42;
    } else if (outcome.isLose) {
      this.pendingModal = 'lose';
      this.winLoseDelayTimer = 0.34;
    }
  }

  private triggerPowerUp(type: PowerUpType): void {
    if (this.pendingRewardBusy || this.modal !== 'none') return;

    if (type === 'stash3' && this.engine.dock.length === 0) {
      this.showToast('当前缓冲槽为空，无需移出哦~');
      return;
    }
    if (type === 'extraSlot' && this.engine.usedExtraSlot) {
      this.showToast('本局第 8 格槽位已开启！');
      return;
    }
    if (type === 'shuffle' && this.engine.blocks.length === 0) {
      return;
    }

    const nameMap: Record<PowerUpType, string> = {
      stash3: '移出 3 颗',
      extraSlot: '解锁第 8 格',
      shuffle: '旋风洗牌',
    };

    this.sound.playButton();
    this.pendingRewardBusy = true;

    this.platform
      .requestReward(nameMap[type], this.rescuesUsedInMatch)
      .then((res) => {
        this.pendingRewardBusy = false;
        if (!res.granted) {
          if (res.message) this.showToast(res.message);
          return;
        }
        this.rescuesUsedInMatch++;
        if (res.message) this.showToast(res.message);
        this.platform.vibrateMedium();

        if (type === 'stash3') {
          this.engine.applyStashThree(false);
          this.sound.playMatchPop(2);
        } else if (type === 'extraSlot') {
          this.engine.applyExtraSlot();
          this.sound.playMatchPop(4);
        } else if (type === 'shuffle') {
          reshuffleBoardDirections(
            this.engine.blocks,
            this.engine.cols,
            this.engine.rows,
            Math.floor(this.timeSec * 1000) + this.engine.movesMade
          );
          this.engine.powerUpsUsed++;
          for (const b of this.engine.blocks) {
            this.jiggleAnims.set(b.id, { blockId: b.id, elapsed: 0, duration: 0.3 });
          }
          this.sound.playMatchPop(3);
        }
      })
      .catch(() => {
        this.pendingRewardBusy = false;
      });
  }

  private triggerLoseRevive(): void {
    if (this.pendingRewardBusy) return;
    this.sound.playButton();
    this.pendingRewardBusy = true;

    this.platform
      .requestReward('满槽复活移出 3 颗', this.rescuesUsedInMatch)
      .then((res) => {
        this.pendingRewardBusy = false;
        if (!res.granted) {
          if (res.message) this.showToast(res.message);
          return;
        }
        this.rescuesUsedInMatch++;
        this.engine.applyStashThree(true);
        this.modal = 'none';
        this.pendingModal = 'none';
        this.sound.playMatchPop(4);
        this.platform.vibrateMedium();
        if (res.message) this.showToast(res.message);
      })
      .catch(() => {
        this.pendingRewardBusy = false;
      });
  }

  private onEnterWinModal(): void {
    this.sound.playWin();
    this.platform.vibrateMedium();
    this.effects.spawnConfetti(this.logicalW, this.logicalH * 0.25);

    if (this.currentSpec.mode === 'campaign') {
      if (this.currentSpec.levelNumber === this.progress.currentLevel) {
        this.progress.currentLevel++;
      }
      this.progress.streak++;
      this.progress.bestStreak = Math.max(
        this.progress.bestStreak,
        this.progress.streak
      );
      this.saveProgress();
    } else if (
      this.currentSpec.mode === 'daily' &&
      this.currentSpec.stageIndex === 2
    ) {
      const today = getBeijingDateInfo().dateStr;
      this.progress.dailyCompletedDate = today;
      const sec = Math.round(this.levelElapsedSec);
      if (
        this.progress.dailyBestTimeSec === 0 ||
        sec < this.progress.dailyBestTimeSec
      ) {
        this.progress.dailyBestTimeSec = sec;
      }
      this.progress.dailyRevivesUsed = this.engine.revivesUsed;
      this.saveProgress();
    }
  }

  update(dt: number): void {
    const clampedDt = Math.min(0.05, Math.max(0, dt));
    this.timeSec += clampedDt;
    this.boardEnterTimer += clampedDt;

    if (this.toastTimer > 0) {
      this.toastTimer = Math.max(0, this.toastTimer - clampedDt);
    }

    // 飞行果冻动画更新
    for (let i = this.flyingAnims.length - 1; i >= 0; i--) {
      const f = this.flyingAnims[i];
      f.elapsed += clampedDt;
      if (f.elapsed >= f.duration) {
        if (!f.landedSoundPlayed) {
          this.sound.playDockLand();
          f.landedSoundPlayed = true;
        }
        this.flyingAnims.splice(i, 1);
      }
    }

    // 延迟三消爆裂粒子与五声音阶和弦
    for (let i = this.pendingBursts.length - 1; i >= 0; i--) {
      const b = this.pendingBursts[i];
      b.delay -= clampedDt;
      if (b.delay <= 0) {
        this.sound.playMatchPop(b.combo);
        this.platform.vibrateMedium();

        for (let k = 0; k < 3; k++) {
          const slotRect =
            this.dockSlotRects[Math.min(this.dockSlotRects.length - 1, b.slotStartIdx + k)];
          if (slotRect) {
            this.effects.spawnJellyBurst(
              slotRect.x + slotRect.w / 2,
              slotRect.y + slotRect.h / 2,
              b.color,
              12
            );
          }
        }

        const centerSlot =
          this.dockSlotRects[Math.min(this.dockSlotRects.length - 1, b.slotStartIdx + 1)];
        if (centerSlot && b.combo >= 2) {
          this.effects.spawnFloatingText(
            centerSlot.x + centerSlot.w / 2,
            centerSlot.y - 8,
            `Combo ×${b.combo}!`,
            '#FF477E',
            1.08
          );
        }

        if (b.thawedCenters.length > 0) {
          this.sound.playIceCrack();
          for (const pt of b.thawedCenters) {
            this.effects.spawnIceShatter(pt.x, pt.y);
          }
        }

        this.pendingBursts.splice(i, 1);
      }
    }

    // 受阻回弹与震动衰减
    for (const [id, anim] of this.blockedAnims) {
      anim.elapsed += clampedDt;
      if (anim.elapsed >= anim.duration) this.blockedAnims.delete(id);
    }
    for (const [id, anim] of this.jiggleAnims) {
      anim.elapsed += clampedDt;
      if (anim.elapsed >= anim.duration) this.jiggleAnims.delete(id);
    }
    for (const [id, tw] of this.spinnerTweens) {
      tw.elapsed += clampedDt;
      if (tw.elapsed >= tw.duration) this.spinnerTweens.delete(id);
    }

    // 结算弹窗延迟弹出（确保最后一组果冻飞行消除动画完整呈现）
    if (this.pendingModal !== 'none') {
      this.winLoseDelayTimer -= clampedDt;
      if (this.winLoseDelayTimer <= 0) {
        // 若是每日挑战第 1 小节热身结束，直接自动切入第 2 小节残局！
        if (
          this.pendingModal === 'win' &&
          this.currentSpec.mode === 'daily' &&
          this.currentSpec.stageIndex === 1
        ) {
          this.sound.playWin();
          this.showToast('🔥 热身完成！进入今日全国高难残局！', 2.4);
          this.startDailyChallenge(2);
          return;
        }

        this.modal = this.pendingModal;
        this.pendingModal = 'none';
        if (this.modal === 'win') {
          this.onEnterWinModal();
        } else if (this.modal === 'lose') {
          this.sound.playLose();
          this.progress.streak = 0;
          this.saveProgress();
        }
      }
    }

    this.effects.update(clampedDt);
  }

  render(): void {
    const ctx = this.ctx;
    const W = this.logicalW;
    const H = this.logicalH;
    this.clickZones = [];

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // 柔和奶油多巴胺背景
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, UI_COLORS.bgTop);
    bgGrad.addColorStop(1, UI_COLORS.bgBottom);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    if (this.screen === 'home') {
      this.renderHomeScreen(ctx, W, H);
    } else {
      this.renderPlayingScreen(ctx, W, H);
    }

    // 粒子特效层
    this.effects.render(ctx);

    // 结算弹窗层
    if (this.modal === 'win') {
      this.renderWinModal(ctx, W, H);
    } else if (this.modal === 'lose') {
      this.renderLoseModal(ctx, W, H);
    }

    // 顶部轻提示 Toast
    if (this.toastTimer > 0 && this.toastText) {
      this.renderToast(ctx, W);
    }

    ctx.restore();
  }

  private renderHomeScreen(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number
  ): void {
    const insets = this.platform.getSafeAreaInsets(W, H);

    // 顶部设置小按钮（避让右上角微信胶囊）
    const topY = insets.top + 6;
    const soundBtnRect: Rect = { x: 16, y: topY, w: 76, h: 32 };
    fillRoundRect(ctx, soundBtnRect.x, soundBtnRect.y, soundBtnRect.w, soundBtnRect.h, 16, 'rgba(255,255,255,0.85)');
    ctx.fillStyle = UI_COLORS.textPrimary;
    ctx.font = '700 13px "PingFang SC", -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      this.progress.soundEnabled ? '🔊 音效开' : '🔇 音效关',
      soundBtnRect.x + soundBtnRect.w / 2,
      soundBtnRect.y + 16
    );
    this.clickZones.push({
      id: 'toggle_sound',
      rect: soundBtnRect,
      onClick: () => {
        this.progress.soundEnabled = !this.progress.soundEnabled;
        this.sound.enabled = this.progress.soundEnabled;
        if (this.sound.enabled) this.sound.playButton();
        this.saveProgress();
      },
    });

    const cbBtnRect: Rect = { x: 100, y: topY, w: 94, h: 32 };
    fillRoundRect(ctx, cbBtnRect.x, cbBtnRect.y, cbBtnRect.w, cbBtnRect.h, 16, 'rgba(255,255,255,0.85)');
    ctx.fillStyle = UI_COLORS.textSecondary;
    ctx.fillText(
      this.progress.colorblindBadges ? '👁 符号已开' : '👁 色弱辅助',
      cbBtnRect.x + cbBtnRect.w / 2,
      cbBtnRect.y + 16
    );
    this.clickZones.push({
      id: 'toggle_cb',
      rect: cbBtnRect,
      onClick: () => {
        this.progress.colorblindBadges = !this.progress.colorblindBadges;
        this.sound.playButton();
        this.saveProgress();
      },
    });

    // 主标题区
    const heroY = Math.max(topY + 62, H * 0.14);
    fillRoundRect(ctx, W / 2 - 58, heroY - 12, 116, 24, 12, '#FFE0EC');
    ctx.fillStyle = '#FF477E';
    ctx.font = '800 12px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText('JELLY OUT! · 100%必有解', W / 2, heroY);

    ctx.fillStyle = UI_COLORS.textPrimary;
    ctx.font = '900 42px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText('果冻溜溜', W / 2, heroY + 46);

    ctx.fillStyle = UI_COLORS.textSecondary;
    ctx.font = '600 14px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText('顺箭头滑出解堵 · 凑 3 颗多巴胺Q弹消除', W / 2, heroY + 80);

    // 舞台中央三只互动跳跳果冻吉祥物
    const stageY = heroY + 126;
    const bounce1 = Math.abs(Math.sin(this.timeSec * 3.2)) * 10;
    const bounce2 = Math.abs(Math.sin(this.timeSec * 3.2 + 1.1)) * 12;
    const bounce3 = Math.abs(Math.sin(this.timeSec * 3.2 + 2.2)) * 10;

    drawDopamineJelly(ctx, {
      x: W / 2 - 118,
      y: stageY - bounce1,
      w: 68,
      h: 68,
      color: 0,
      dir: 'left',
      mood: 'idle',
      timeSec: this.timeSec,
      seedOffset: 1,
    });
    drawDopamineJelly(ctx, {
      x: W / 2 - 38,
      y: stageY - 8 - bounce2,
      w: 76,
      h: 76,
      color: 1,
      dir: 'up',
      special: 'spinner',
      mood: 'happy',
      timeSec: this.timeSec,
      seedOffset: 2,
    });
    drawDopamineJelly(ctx, {
      x: W / 2 + 50,
      y: stageY - bounce3,
      w: 68,
      h: 68,
      color: 3,
      dir: 'right',
      iceLayers: 1,
      mood: 'idle',
      timeSec: this.timeSec,
      seedOffset: 3,
    });

    // 连胜徽章
    if (this.progress.streak > 0 || this.progress.bestStreak > 0) {
      const badgeY = stageY + 88;
      fillRoundRect(ctx, W / 2 - 95, badgeY, 190, 28, 14, 'rgba(255, 255, 255, 0.78)');
      ctx.fillStyle = '#D95B00';
      ctx.font = '700 13px "PingFang SC", -apple-system, sans-serif';
      ctx.fillText(
        `🔥 当前连胜 ${this.progress.streak}  ·  最高 ${this.progress.bestStreak}`,
        W / 2,
        badgeY + 14
      );
    }

    // 核心入口 1：主线渐进闯关大按钮
    const btnW = Math.min(316, W - 48);
    const campY = Math.max(stageY + 132, H * 0.56);
    const campRect: Rect = { x: (W - btnW) / 2, y: campY, w: btnW, h: 66 };

    fillRoundRect(ctx, campRect.x, campRect.y + 5, campRect.w, campRect.h, 22, '#D63466');
    const campGrad = ctx.createLinearGradient(campRect.x, campRect.y, campRect.x + campRect.w, campRect.y);
    campGrad.addColorStop(0, '#FF5C8D');
    campGrad.addColorStop(1, '#FF8547');
    fillRoundRect(ctx, campRect.x, campRect.y, campRect.w, campRect.h, 22, campGrad);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 21px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(
      `▶ 开始闯关 · 第 ${this.progress.currentLevel} 关`,
      W / 2,
      campRect.y + 26
    );
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = '600 12px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText('渐进解锁：❄️冰封 · ❓盲盒 · 🔄调皮风车', W / 2, campRect.y + 49);

    this.clickZones.push({
      id: 'start_campaign',
      rect: campRect,
      onClick: () => {
        this.sound.playButton();
        this.startCampaignLevel(this.progress.currentLevel);
      },
    });

    // 核心入口 2：每日同种子全国挑战大按钮
    const todayInfo = getBeijingDateInfo();
    const dailyCleared = this.progress.dailyCompletedDate === todayInfo.dateStr;
    const dailyY = campY + 84;
    const dailyRect: Rect = { x: (W - btnW) / 2, y: dailyY, w: btnW, h: 64 };

    fillRoundRect(ctx, dailyRect.x, dailyRect.y + 5, dailyRect.w, dailyRect.h, 20, '#1870CC');
    const dailyGrad = ctx.createLinearGradient(dailyRect.x, dailyRect.y, dailyRect.x + dailyRect.w, dailyRect.y);
    dailyGrad.addColorStop(0, '#369EFF');
    dailyGrad.addColorStop(1, '#6C63FF');
    fillRoundRect(ctx, dailyRect.x, dailyRect.y, dailyRect.w, dailyRect.h, 20, dailyGrad);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 18px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(
      dailyCleared ? `✅ 今日全国残局已破 (${todayInfo.dateStr})` : `📅 今日全国残局 (${todayInfo.dateStr})`,
      W / 2,
      dailyRect.y + 24
    );
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = '600 12px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(
      dailyCleared
        ? `最佳耗时 ${this.progress.dailyBestTimeSec} 秒 · 点击再次刷榜`
        : '全网同一张固定种子高难棋盘 · 通关晒战绩卡',
      W / 2,
      dailyRect.y + 46
    );

    this.clickZones.push({
      id: 'start_daily',
      rect: dailyRect,
      onClick: () => {
        this.sound.playButton();
        this.startDailyChallenge(1);
      },
    });

    // 底部轻玩法贴士栏
    const tipY = H - insets.bottom - 34;
    ctx.fillStyle = UI_COLORS.textSecondary;
    ctx.font = '500 12px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(
      '长短果冻入槽均占 1 格 · 逆向算法保证每局 100% 存在零道具解',
      W / 2,
      tipY
    );
  }

  private renderPlayingScreen(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number
  ): void {
    const insets = this.platform.getSafeAreaInsets(W, H);
    const topY = insets.top + 4;
    const usableRight = W - insets.rightCapsuleWidth - 10;

    // 1. 顶部导航栏
    const homeBtn: Rect = { x: 12, y: topY, w: 66, h: 32 };
    fillRoundRect(ctx, homeBtn.x, homeBtn.y, homeBtn.w, homeBtn.h, 16, 'rgba(255,255,255,0.88)');
    ctx.fillStyle = UI_COLORS.textPrimary;
    ctx.font = '700 13px "PingFang SC", -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('← 首页', homeBtn.x + homeBtn.w / 2, homeBtn.y + 16);
    this.clickZones.push({
      id: 'nav_home',
      rect: homeBtn,
      onClick: () => {
        this.sound.playButton();
        this.screen = 'home';
        this.modal = 'none';
      },
    });

    const resetBtn: Rect = { x: usableRight - 60, y: topY, w: 60, h: 32 };
    fillRoundRect(ctx, resetBtn.x, resetBtn.y, resetBtn.w, resetBtn.h, 16, 'rgba(255,255,255,0.88)');
    ctx.fillStyle = UI_COLORS.textPrimary;
    ctx.font = '700 13px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText('↻ 重开', resetBtn.x + 30, resetBtn.y + 16);
    this.clickZones.push({
      id: 'nav_restart',
      rect: resetBtn,
      onClick: () => {
        this.sound.playButton();
        this.launchSpec(this.currentSpec, false);
        this.showToast('已重置本关棋盘');
      },
    });

    // 关卡主标题居中于左侧返回与右侧重置按钮之间
    const titleCenterX = (homeBtn.x + homeBtn.w + resetBtn.x) / 2;
    ctx.fillStyle = UI_COLORS.textPrimary;
    ctx.font = '800 16px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(this.currentSpec.title, titleCenterX, topY + 16);

    // 2. 副标题与剩余果冻计数条
    const subY = topY + 38;
    ctx.fillStyle = UI_COLORS.textSecondary;
    ctx.font = '600 12px "PingFang SC", -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      `${this.currentSpec.subtitle}  (${this.engine.blocks.length}/${this.totalInitialBlocks})`,
      W / 2,
      subY + 8
    );

    // 3. 7+1 缓冲槽托盘
    const dockY = subY + 22;
    const dockPadX = 12;
    const totalSlots = 8;
    const slotGap = 4;
    const maxTrayW = Math.min(388, W - 20);
    const slotSize = Math.floor((maxTrayW - dockPadX * 2 - slotGap * (totalSlots - 1)) / totalSlots);
    const actualTrayW = dockPadX * 2 + totalSlots * slotSize + (totalSlots - 1) * slotGap;
    const trayX = (W - actualTrayW) / 2;
    const trayH = slotSize + 14;

    const isDanger =
      this.engine.dock.length >= this.engine.maxDockSlots - 1 &&
      this.engine.dock.length > 0;

    if (isDanger) {
      const pulse = 0.22 + Math.abs(Math.sin(this.timeSec * 6)) * 0.2;
      fillRoundRect(
        ctx,
        trayX - 4,
        dockY - 4,
        actualTrayW + 8,
        trayH + 8,
        20,
        `rgba(255, 68, 98, ${pulse.toFixed(2)})`
      );
    }

    fillRoundRect(ctx, trayX, dockY, actualTrayW, trayH, 16, UI_COLORS.dockBg);
    strokeRoundRect(
      ctx,
      trayX,
      dockY,
      actualTrayW,
      trayH,
      16,
      isDanger ? '#FF5C8D' : '#EAD5C3',
      2
    );

    this.dockSlotRects = [];
    for (let s = 0; s < totalSlots; s++) {
      const sx = trayX + dockPadX + s * (slotSize + slotGap);
      const sy = dockY + 7;
      const rect: Rect = { x: sx, y: sy, w: slotSize, h: slotSize };
      this.dockSlotRects.push(rect);

      const isLocked8th = s === 7 && this.engine.maxDockSlots < 8;
      fillRoundRect(
        ctx,
        sx,
        sy,
        slotSize,
        slotSize,
        slotSize * 0.28,
        isLocked8th ? '#EFE7E0' : UI_COLORS.dockSlotEmpty
      );

      if (isLocked8th) {
        ctx.fillStyle = '#B09684';
        ctx.font = '700 13px "PingFang SC", -apple-system, sans-serif';
        ctx.fillText('🔒', sx + slotSize / 2, sy + slotSize / 2 - 3);
        ctx.font = '700 9px "PingFang SC", -apple-system, sans-serif';
        ctx.fillText('+1格', sx + slotSize / 2, sy + slotSize - 8);
        this.clickZones.push({
          id: 'unlock_slot8_direct',
          rect,
          onClick: () => this.triggerPowerUp('extraSlot'),
        });
      }
    }

    // 绘制已驻留在槽内的果冻（正在飞行的果冻等落地后再显示）
    const flyingIds = new Set(this.flyingAnims.map((f) => f.id));
    for (let i = 0; i < this.engine.dock.length; i++) {
      const item = this.engine.dock[i];
      if (flyingIds.has(item.id)) continue;
      const rect = this.dockSlotRects[i];
      if (!rect) continue;

      const landAge = this.timeSec - item.enteredAt;
      const squash =
        landAge >= 0 && landAge < 0.14
          ? Math.sin((landAge / 0.14) * Math.PI) * 0.16
          : 0;

      drawDopamineJelly(ctx, {
        x: rect.x + 1,
        y: rect.y + 1,
        w: rect.w - 2,
        h: rect.h - 2,
        color: item.color,
        mood: isDanger ? 'danger' : 'idle',
        scaleX: 1 + squash,
        scaleY: 1 - squash,
        timeSec: this.timeSec,
        seedOffset: item.id,
        showColorblindBadge: this.progress.colorblindBadges,
        compactDockMode: true,
      });
    }

    // 4. 临时停机坪（当使用「移出 3 颗」或复活后显示）
    let boardAreaTop = dockY + trayH + 10;
    this.stashItemRects = [];
    if (this.engine.stash.length > 0) {
      const stashH = slotSize + 10;
      const count = this.engine.stash.length;
      const stashW = Math.min(actualTrayW, Math.max(150, count * (slotSize + 6) + 20));
      const stashX = (W - stashW) / 2;
      const stashY = boardAreaTop;

      fillRoundRect(
        ctx,
        stashX,
        stashY,
        stashW,
        stashH,
        14,
        'rgba(255, 255, 255, 0.72)'
      );
      strokeRoundRect(ctx, stashX, stashY, stashW, stashH, 14, '#FFAE82', 1.5);

      const startItemX =
        stashX + (stashW - (count * slotSize + (count - 1) * 6)) / 2;
      for (let i = 0; i < count; i++) {
        const st = this.engine.stash[i];
        const rx = startItemX + i * (slotSize + 6);
        const ry = stashY + 5;
        const r: Rect = { x: rx, y: ry, w: slotSize, h: slotSize };
        this.stashItemRects.push({ id: st.id, rect: r });

        drawDopamineJelly(ctx, {
          x: rx + 1,
          y: ry + 1,
          w: slotSize - 2,
          h: slotSize - 2,
          color: st.color,
          mood: 'happy',
          timeSec: this.timeSec,
          seedOffset: st.id,
          showColorblindBadge: this.progress.colorblindBadges,
          compactDockMode: true,
        });
      }

      boardAreaTop = stashY + stashH + 8;
    }

    // 5. 底部三大道具栏预留尺寸
    const bottomBarH = 62;
    const bottomBarY = H - insets.bottom - bottomBarH - 4;
    const boardAreaBottom = bottomBarY - 10;

    // 6. 计算自适应网格棋盘几何参数
    const availW = W - 24;
    const availH = Math.max(180, boardAreaBottom - boardAreaTop);
    const padBoard = 10;
    this.cellSize = Math.floor(
      Math.min(
        (availW - padBoard * 2) / this.engine.cols,
        (availH - padBoard * 2) / this.engine.rows
      )
    );
    const gridPixelW = this.cellSize * this.engine.cols;
    const gridPixelH = this.cellSize * this.engine.rows;
    this.boardOriginX = Math.floor((W - gridPixelW) / 2);
    this.boardOriginY = Math.floor(boardAreaTop + (availH - gridPixelH) / 2);

    // 棋盘底板托盘
    fillRoundRect(
      ctx,
      this.boardOriginX - padBoard,
      this.boardOriginY - padBoard,
      gridPixelW + padBoard * 2,
      gridPixelH + padBoard * 2,
      22,
      UI_COLORS.boardBg
    );
    strokeRoundRect(
      ctx,
      this.boardOriginX - padBoard,
      this.boardOriginY - padBoard,
      gridPixelW + padBoard * 2,
      gridPixelH + padBoard * 2,
      22,
      UI_COLORS.boardBorder,
      2.5
    );

    // 底层凹槽圆角格
    for (let r = 0; r < this.engine.rows; r++) {
      for (let c = 0; c < this.engine.cols; c++) {
        const gx = this.boardOriginX + c * this.cellSize + 3;
        const gy = this.boardOriginY + r * this.cellSize + 3;
        fillRoundRect(
          ctx,
          gx,
          gy,
          this.cellSize - 6,
          this.cellSize - 6,
          Math.min(10, this.cellSize * 0.22),
          UI_COLORS.cellEmpty
        );
      }
    }

    // 7. 绘制棋盘上的全部多巴胺果冻块
    // 预检哪些块当前可直接滑出（给第 1 关新手提供微妙呼吸高亮引导）
    const occGrid =
      this.currentSpec.levelNumber === 1 && this.currentSpec.mode === 'campaign'
        ? buildOccupancyGrid(this.engine.cols, this.engine.rows, this.engine.blocks)
        : null;

    for (const block of this.engine.blocks) {
      const baseRect = this.blockRectOnScreen(
        block.col,
        block.row,
        block.w,
        block.h
      );

      // 开局波浪弹入缩放
      const enterDelay = block.row * 0.022 + block.col * 0.018;
      const enterT = Math.max(0, (this.boardEnterTimer - enterDelay) / 0.24);
      let enterScale = 1;
      if (enterT < 1) {
        enterScale =
          enterT < 0.7
            ? (enterT / 0.7) * 1.08
            : 1.08 - ((enterT - 0.7) / 0.3) * 0.08;
      }

      // 受阻冲刺与挤压回弹偏移
      let offX = 0;
      let offY = 0;
      let sx = enterScale;
      let sy = enterScale;
      let mood: JellyMood = isDanger ? 'danger' : 'idle';

      const bonk = this.blockedAnims.get(block.id);
      if (bonk) {
        mood = 'blocked';
        const p = bonk.elapsed / bonk.duration;
        const { dc, dr } = directionDelta(bonk.dir);
        // 前 35% 向前冲刺碰撞，后 65% Q弹回位
        const travel =
          p < 0.35 ? p / 0.35 : Math.max(0, 1 - (p - 0.35) / 0.65);
        offX += dc * bonk.lungePx * travel;
        offY += dr * bonk.lungePx * travel;

        const squashAmt = Math.sin(p * Math.PI) * 0.2;
        if (dc !== 0) {
          sx *= 1 - squashAmt;
          sy *= 1 + squashAmt;
        } else {
          sy *= 1 - squashAmt;
          sx *= 1 + squashAmt;
        }
      }

      const jiggle = this.jiggleAnims.get(block.id);
      if (jiggle) {
        const p = jiggle.elapsed / jiggle.duration;
        const wave = Math.sin(p * Math.PI * 3) * (1 - p) * 4.5;
        offX += wave;
      }

      // 调皮转向果冻角度插值
      let arrowAngle: number | undefined;
      const spinTw = this.spinnerTweens.get(block.id);
      if (spinTw) {
        const p = Math.min(1, spinTw.elapsed / spinTw.duration);
        const ease = 1 - Math.pow(1 - p, 3);
        arrowAngle = spinTw.fromAngle + (spinTw.toAngle - spinTw.fromAngle) * ease;
      }

      // 第 1 关新手轻微外发光提示可点击块
      if (occGrid && block.iceLayers === 0) {
        const ray = checkBlockExitRay(
          block,
          block.dir,
          this.engine.cols,
          this.engine.rows,
          occGrid
        );
        if (ray.clear) {
          strokeRoundRect(
            ctx,
            baseRect.x - 1.5,
            baseRect.y - 1.5,
            baseRect.w + 3,
            baseRect.h + 3,
            Math.min(baseRect.w, baseRect.h) * 0.3,
            'rgba(255, 255, 255, 0.85)',
            2
          );
        }
      }

      if (enterScale > 0.02) {
        drawDopamineJelly(ctx, {
          x: baseRect.x + offX,
          y: baseRect.y + offY,
          w: baseRect.w,
          h: baseRect.h,
          color: block.color,
          dir: block.dir,
          arrowAngleRad: arrowAngle,
          special: block.special,
          iceLayers: block.iceLayers,
          revealed: block.revealed,
          mood,
          scaleX: sx,
          scaleY: sy,
          timeSec: this.timeSec,
          seedOffset: block.id,
          showColorblindBadge: this.progress.colorblindBadges,
        });
      }
    }

    // 8. 绘制飞行入槽中的果冻动画
    for (const f of this.flyingAnims) {
      const p = Math.min(1, f.elapsed / f.duration);
      const targetRect =
        this.dockSlotRects[f.targetSlotIdx] ?? this.dockSlotRects[0];
      if (!targetRect) continue;

      let curX: number;
      let curY: number;
      let curW: number;
      let curH: number;

      if (p < 0.32) {
        // 阶段一：沿箭头冲出棋盘边缘
        const k = p / 0.32;
        curX = f.startX + (f.edgeX - f.startX) * k;
        curY = f.startY + (f.edgeY - f.startY) * k;
        curW = f.startW + (targetRect.w - f.startW) * (k * 0.5);
        curH = f.startH + (targetRect.h - f.startH) * (k * 0.5);
      } else {
        // 阶段二：二次贝塞尔抛物线飞入顶部缓冲槽位
        const k = (p - 0.32) / 0.68;
        const ease = 1 - Math.pow(1 - k, 2);
        const ctrlX = (f.edgeX + targetRect.x) / 2;
        const ctrlY = Math.min(f.edgeY, targetRect.y) - 42;
        curX =
          (1 - ease) * (1 - ease) * f.edgeX +
          2 * (1 - ease) * ease * ctrlX +
          ease * ease * targetRect.x;
        curY =
          (1 - ease) * (1 - ease) * f.edgeY +
          2 * (1 - ease) * ease * ctrlY +
          ease * ease * targetRect.y;
        curW = targetRect.w;
        curH = targetRect.h;
      }

      drawDopamineJelly(ctx, {
        x: curX,
        y: curY,
        w: curW,
        h: curH,
        color: f.color,
        mood: 'happy',
        timeSec: this.timeSec,
        seedOffset: f.id,
        showColorblindBadge: this.progress.colorblindBadges,
        compactDockMode: true,
      });
    }

    // 9. 底部三大救援道具栏（带自适应网关角标）
    this.renderPowerUpBar(ctx, W, bottomBarY, bottomBarH);
  }

  private renderPowerUpBar(
    ctx: CanvasRenderingContext2D,
    W: number,
    barY: number,
    barH: number
  ): void {
    const method: RewardMethod = this.platform.peekNextRewardMethod(
      this.rescuesUsedInMatch
    );
    const badgeLabel =
      method === 'free' ? '首助免费' : method === 'share' ? '分享得' : '看视频';

    const items: Array<{
      type: PowerUpType;
      icon: string;
      title: string;
      disabled: boolean;
      doneText?: string;
    }> = [
      {
        type: 'stash3',
        icon: '📤',
        title: '移出3颗',
        disabled: this.engine.dock.length === 0,
      },
      {
        type: 'extraSlot',
        icon: '🔓',
        title: '开第8格',
        disabled: this.engine.usedExtraSlot,
        doneText: this.engine.usedExtraSlot ? '已开启' : undefined,
      },
      {
        type: 'shuffle',
        icon: '🌪️',
        title: '旋风洗牌',
        disabled: this.engine.blocks.length === 0,
      },
    ];

    const totalW = Math.min(372, W - 24);
    const gap = 10;
    const btnW = (totalW - gap * 2) / 3;
    const startX = (W - totalW) / 2;

    items.forEach((it, idx) => {
      const bx = startX + idx * (btnW + gap);
      const rect: Rect = { x: bx, y: barY, w: btnW, h: barH };

      fillRoundRect(
        ctx,
        bx,
        barY + 3,
        btnW,
        barH - 3,
        16,
        it.disabled ? '#DFCFC2' : '#E0BFA8'
      );
      fillRoundRect(
        ctx,
        bx,
        barY,
        btnW,
        barH - 3,
        16,
        it.disabled ? 'rgba(255,255,255,0.5)' : '#FFFFFF'
      );

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = it.disabled ? 0.5 : 1;
      ctx.font = '18px sans-serif';
      ctx.fillText(it.icon, bx + btnW * 0.27, barY + (barH - 3) / 2);

      ctx.fillStyle = UI_COLORS.textPrimary;
      ctx.font = '800 13px "PingFang SC", -apple-system, sans-serif';
      ctx.fillText(
        it.doneText ?? it.title,
        bx + btnW * 0.62,
        barY + (barH - 3) / 2 + 2
      );
      ctx.globalAlpha = 1;

      // 右上角自适应变现方式角标
      if (!it.disabled) {
        const tagW = 46;
        const tagH = 16;
        const tx = bx + btnW - tagW - 4;
        const ty = barY - 6;
        const tagColor =
          method === 'free'
            ? '#24D28D'
            : method === 'share'
              ? '#369EFF'
              : '#FF5C8D';
        fillRoundRect(ctx, tx, ty, tagW, tagH, 8, tagColor);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 9.5px "PingFang SC", -apple-system, sans-serif';
        ctx.fillText(badgeLabel, tx + tagW / 2, ty + tagH / 2 + 0.5);
      }

      this.clickZones.push({
        id: `power_${it.type}`,
        rect,
        onClick: () => this.triggerPowerUp(it.type),
      });
    });
  }

  private renderLoseModal(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number
  ): void {
    ctx.fillStyle = 'rgba(42, 20, 12, 0.58)';
    ctx.fillRect(0, 0, W, H);

    const cardW = Math.min(336, W - 32);
    const cardH = 310;
    const cx = (W - cardW) / 2;
    const cy = (H - cardH) / 2;

    fillRoundRect(ctx, cx, cy, cardW, cardH, 26, '#FFFDF9');
    strokeRoundRect(ctx, cx, cy, cardW, cardH, 26, '#FFFFFF', 3);

    // 委屈流汗果冻吉祥物
    drawDopamineJelly(ctx, {
      x: W / 2 - 30,
      y: cy + 20,
      w: 60,
      h: 60,
      color: 0,
      mood: 'danger',
      compactDockMode: true,
      timeSec: this.timeSec,
    });

    const clearedCount = Math.max(
      0,
      this.totalInitialBlocks - this.engine.blocks.length
    );
    const pct = Math.min(
      99,
      Math.round((clearedCount / Math.max(1, this.totalInitialBlocks)) * 100)
    );

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = UI_COLORS.textPrimary;
    ctx.font = '900 21px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText('槽位塞满啦！差一点点就过了', W / 2, cy + 104);

    ctx.fillStyle = '#FF477E';
    ctx.font = '700 14px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(
      `本盘已攻克 ${pct}% · 仅剩最后 ${this.engine.blocks.length} 颗果冻！`,
      W / 2,
      cy + 132
    );

    // 进度条可视化近失效应（IAA 转化神器）
    const barW = cardW - 56;
    const barX = cx + 28;
    const barY = cy + 150;
    fillRoundRect(ctx, barX, barY, barW, 12, 6, '#F2E4D8');
    fillRoundRect(
      ctx,
      barX,
      barY,
      Math.max(16, (barW * pct) / 100),
      12,
      6,
      '#24D28D'
    );

    const method = this.platform.peekNextRewardMethod(this.rescuesUsedInMatch);
    const ctaHint =
      method === 'free'
        ? '⚡ 免费移出 3 颗继续破局'
        : method === 'share'
          ? '📤 分享好友 · 移出 3 颗继续破局'
          : '🎬 看视频移出 3 颗 · 立即复活';

    const reviveBtn: Rect = {
      x: cx + 24,
      y: cy + 184,
      w: cardW - 48,
      h: 54,
    };
    fillRoundRect(ctx, reviveBtn.x, reviveBtn.y + 4, reviveBtn.w, reviveBtn.h, 18, '#129E66');
    fillRoundRect(ctx, reviveBtn.x, reviveBtn.y, reviveBtn.w, reviveBtn.h, 18, '#24D28D');
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 16px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(ctaHint, W / 2, reviveBtn.y + 27);

    this.clickZones.push({
      id: 'modal_revive',
      rect: reviveBtn,
      onClick: () => this.triggerLoseRevive(),
    });

    const retryBtn: Rect = {
      x: cx + 60,
      y: cy + 254,
      w: cardW - 120,
      h: 36,
    };
    ctx.fillStyle = UI_COLORS.textSecondary;
    ctx.font = '600 14px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText('放弃进度，重新开局', W / 2, retryBtn.y + 18);
    this.clickZones.push({
      id: 'modal_retry',
      rect: retryBtn,
      onClick: () => {
        this.sound.playButton();
        this.launchSpec(this.currentSpec, true);
      },
    });
  }

  private renderWinModal(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number
  ): void {
    ctx.fillStyle = 'rgba(42, 20, 12, 0.55)';
    ctx.fillRect(0, 0, W, H);

    const cardW = Math.min(344, W - 28);
    const posterH = 292;
    const totalH = posterH + 124;
    const cx = (W - cardW) / 2;
    const cy = (H - totalH) / 2;

    const stats: SharePosterStats = {
      mode: this.currentSpec.mode,
      title: this.currentSpec.title,
      dateStr: getBeijingDateInfo().dateStr,
      elapsedSec: Math.round(this.levelElapsedSec),
      moves: this.engine.movesMade,
      revivesUsed: this.engine.revivesUsed,
      powerUpsUsed: this.engine.powerUpsUsed,
      streak: this.progress.streak,
    };

    renderVictoryCard(ctx, cx, cy, cardW, posterH, stats, this.timeSec);

    const btnY = cy + posterH + 14;
    const isDaily = this.currentSpec.mode === 'daily';

    // 主按钮：主线进入下一关，每日挑战直接炫耀战绩卡
    const primaryRect: Rect = { x: cx + 16, y: btnY, w: cardW - 32, h: 52 };
    fillRoundRect(ctx, primaryRect.x, primaryRect.y + 4, primaryRect.w, primaryRect.h, 18, '#D63466');
    const pGrad = ctx.createLinearGradient(
      primaryRect.x,
      primaryRect.y,
      primaryRect.x + primaryRect.w,
      primaryRect.y
    );
    pGrad.addColorStop(0, '#FF5C8D');
    pGrad.addColorStop(1, '#FF8547');
    fillRoundRect(ctx, primaryRect.x, primaryRect.y, primaryRect.w, primaryRect.h, 18, pGrad);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 17px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(
      isDaily
        ? '📤 炫耀今日破局战绩'
        : `下一关 · 第 ${this.progress.currentLevel} 关 ▶`,
      W / 2,
      primaryRect.y + 26
    );

    this.clickZones.push({
      id: 'win_primary',
      rect: primaryRect,
      onClick: () => {
        this.sound.playButton();
        if (isDaily) {
          this.shareCurrentStats(stats);
        } else {
          this.startCampaignLevel(this.progress.currentLevel);
        }
      },
    });

    // 副按钮
    const secRect: Rect = { x: cx + 32, y: btnY + 64, w: cardW - 64, h: 40 };
    fillRoundRect(ctx, secRect.x, secRect.y, secRect.w, secRect.h, 14, 'rgba(255,255,255,0.9)');
    ctx.fillStyle = UI_COLORS.textPrimary;
    ctx.font = '700 14px "PingFang SC", -apple-system, sans-serif';
    ctx.fillText(
      isDaily ? '返回首页继续闯关' : '📤 分享本局战绩',
      W / 2,
      secRect.y + 20
    );

    this.clickZones.push({
      id: 'win_secondary',
      rect: secRect,
      onClick: () => {
        this.sound.playButton();
        if (isDaily) {
          this.modal = 'none';
          this.screen = 'home';
        } else {
          this.shareCurrentStats(stats);
        }
      },
    });
  }

  private shareCurrentStats(stats: SharePosterStats): void {
    const rank = computeBeatRankInfo(stats);
    const shareTitle =
      stats.mode === 'daily'
        ? `🏆 我在《果冻溜溜》${stats.dateStr} 每日残局耗时 ${stats.elapsedSec} 秒破局，获封「${rank.badgeTitle}」，超越 ${rank.beatPercent}% 玩家！`
        : `🎉 我在《果冻溜溜》连胜闯过 ${stats.title}，超越全国 ${rank.beatPercent}% 玩家！`;

    this.platform.shareVictory(shareTitle).then((res) => {
      if (res.message) this.showToast(res.message, 2.5);
    });
  }

  private renderToast(ctx: CanvasRenderingContext2D, W: number): void {
    const alpha = Math.min(1, this.toastTimer * 3);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = '700 13px "PingFang SC", -apple-system, sans-serif';
    const textW = Math.min(W - 40, ctx.measureText(this.toastText).width + 32);
    const tx = (W - textW) / 2;
    const ty = 58;

    fillRoundRect(ctx, tx, ty, textW, 36, 18, 'rgba(54, 30, 18, 0.88)');
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.toastText, W / 2, ty + 18);
    ctx.restore();
  }
}
