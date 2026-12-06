import { GAME_CONFIG } from '../config';
import { PlatformBridge, RewardMethod, SafeAreaInsets } from './bridge';

interface WxRewardedVideoAd {
  load(): Promise<void>;
  show(): Promise<void>;
  onClose(cb: (res: { isEnded: boolean } | undefined) => void): void;
  offClose(cb: (res: { isEnded: boolean } | undefined) => void): void;
  onError(cb: (err: unknown) => void): void;
}

declare const wx: {
  getStorageSync(key: string): string;
  setStorageSync(key: string, data: string): void;
  getWindowInfo?: () => {
    windowWidth: number;
    windowHeight: number;
    safeArea?: { top: number; bottom: number; height: number };
  };
  getSystemInfoSync?: () => {
    windowWidth: number;
    windowHeight: number;
    safeArea?: { top: number; bottom: number; height: number };
  };
  getMenuButtonBoundingClientRect?: () => {
    top: number;
    bottom: number;
    left: number;
    right: number;
    width: number;
    height: number;
  };
  vibrateShort?: (opts?: { type?: 'heavy' | 'medium' | 'light' }) => void;
  shareAppMessage?: (opts: { title: string; query?: string }) => void;
  showShareMenu?: (opts: { withShareTicket?: boolean; menus?: string[] }) => void;
  onShareAppMessage?: (cb: () => { title: string; query?: string }) => void;
  createRewardedVideoAd?: (opts: { adUnitId: string }) => WxRewardedVideoAd;
};

export class WeChatPlatformAdapter implements PlatformBridge {
  readonly platformName = 'wechat' as const;
  private videoAd: WxRewardedVideoAd | null = null;

  constructor() {
    try {
      wx.showShareMenu?.({
        withShareTicket: true,
        menus: ['shareAppMessage', 'shareTimeline'],
      });
      wx.onShareAppMessage?.(() => ({
        title: '这盘Q弹果冻残局号称100%有解，但我槽位快爆了！帮我看看？',
      }));

      if (GAME_CONFIG.WECHAT_REWARDED_AD_UNIT_ID && wx.createRewardedVideoAd) {
        this.videoAd = wx.createRewardedVideoAd({
          adUnitId: GAME_CONFIG.WECHAT_REWARDED_AD_UNIT_ID,
        });
        this.videoAd.onError(() => {
          // 错误由 show 流程自动捕获并平滑降级为分享
        });
      }
    } catch {
      // ignore init errors in simulator
    }
  }

  getStorage(key: string): string | null {
    try {
      const val = wx.getStorageSync(key);
      return val ? String(val) : null;
    } catch {
      return null;
    }
  }

  setStorage(key: string, value: string): void {
    try {
      wx.setStorageSync(key, value);
    } catch {
      // ignore
    }
  }

  getSafeAreaInsets(screenW: number, screenH: number): SafeAreaInsets {
    try {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync?.();
      const menuRect = wx.getMenuButtonBoundingClientRect?.();

      let top = info?.safeArea?.top ?? 24;
      let rightCapsuleWidth = 96;
      if (menuRect) {
        top = Math.max(top, menuRect.top);
        rightCapsuleWidth = Math.max(88, screenW - menuRect.left + 10);
      }
      const bottom = info?.safeArea ? Math.max(10, screenH - info.safeArea.bottom) : 16;
      return { top, bottom, rightCapsuleWidth };
    } catch {
      return { top: 28, bottom: 16, rightCapsuleWidth: 96 };
    }
  }

  vibrateLight(): void {
    try {
      wx.vibrateShort?.({ type: 'light' });
    } catch {
      // ignore
    }
  }

  vibrateMedium(): void {
    try {
      wx.vibrateShort?.({ type: 'medium' });
    } catch {
      // ignore
    }
  }

  peekNextRewardMethod(rescuesUsedInMatch: number): RewardMethod {
    if (!GAME_CONFIG.WECHAT_REWARDED_AD_UNIT_ID || !this.videoAd) {
      return 'share';
    }
    return rescuesUsedInMatch === 0 ? 'share' : 'video';
  }

  async requestReward(
    itemName: string,
    rescuesUsedInMatch: number
  ): Promise<{ granted: boolean; message?: string }> {
    const method = this.peekNextRewardMethod(rescuesUsedInMatch);
    if (method === 'share') {
      return this.shareToUnlock(itemName);
    }

    // 阶段二正式激励视频播放，失败自动降级至分享（绝不卡死用户）
    return new Promise((resolve) => {
      if (!this.videoAd) {
        resolve(this.shareToUnlock(itemName));
        return;
      }

      const handleClose = (res: { isEnded: boolean } | undefined) => {
        this.videoAd?.offClose(handleClose);
        if (!res || res.isEnded) {
          resolve({ granted: true, message: `已解锁「${itemName}」！` });
        } else {
          resolve({ granted: false, message: '完整看完视频才能救出果冻哦~' });
        }
      };

      this.videoAd.onClose(handleClose);
      this.videoAd
        .show()
        .catch(() => this.videoAd!.load().then(() => this.videoAd!.show()))
        .catch(() => {
          this.videoAd?.offClose(handleClose);
          // 广告拉取失败或无填充 -> 平滑降级为微信好友分享
          resolve(this.shareToUnlock(itemName));
        });
    });
  }

  private shareToUnlock(itemName: string): { granted: boolean; message: string } {
    try {
      wx.shareAppMessage?.({
        title: `只差一步就能清空果冻了！快来挑战今日必有解残局 👉`,
        query: 'from=rescue_share',
      });
    } catch {
      // ignore simulator missing share
    }
    return {
      granted: true,
      message: `感谢分享支持，已解锁「${itemName}」！`,
    };
  }

  async shareVictory(shareTitle: string): Promise<{ message: string }> {
    try {
      wx.shareAppMessage?.({
        title: shareTitle,
        query: 'from=victory_card',
      });
    } catch {
      // ignore
    }
    return { message: '已拉起微信好友转发！' };
  }
}
