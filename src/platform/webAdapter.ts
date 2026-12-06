import { GAME_CONFIG } from '../config';
import { PlatformBridge, RewardMethod, SafeAreaInsets } from './bridge';

export class WebPlatformAdapter implements PlatformBridge {
  readonly platformName = 'web' as const;

  getStorage(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  setStorage(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // ignore quota / privacy mode errors
    }
  }

  getSafeAreaInsets(_screenW: number, _screenH: number): SafeAreaInsets {
    return {
      top: 14,
      bottom: 14,
      rightCapsuleWidth: 0,
    };
  }

  vibrateLight(): void {
    try {
      navigator.vibrate?.(10);
    } catch {
      // ignore
    }
  }

  vibrateMedium(): void {
    try {
      navigator.vibrate?.(24);
    } catch {
      // ignore
    }
  }

  peekNextRewardMethod(rescuesUsedInMatch: number): RewardMethod {
    return rescuesUsedInMatch === 0 ? 'free' : 'share';
  }

  async requestReward(
    itemName: string,
    rescuesUsedInMatch: number
  ): Promise<{ granted: boolean; message?: string }> {
    if (rescuesUsedInMatch === 0) {
      return {
        granted: true,
        message: `Web 试玩首助免费：已解锁「${itemName}」！`,
      };
    }

    const inviteText = `我在玩多巴胺解堵小游戏《${GAME_CONFIG.GAME_NAME_ZH} (${GAME_CONFIG.GAME_NAME_EN})》，这关差一点就清盘了！来试试你能零道具过吗 👉 ${GAME_CONFIG.PUBLIC_WEB_URL}`;
    try {
      await navigator.clipboard?.writeText(inviteText);
      return {
        granted: true,
        message: `已复制挑战口令至剪贴板，解锁「${itemName}」！`,
      };
    } catch {
      return {
        granted: true,
        message: `已解锁「${itemName}」！`,
      };
    }
  }

  async shareVictory(shareTitle: string): Promise<{ message: string }> {
    const fullText = `${shareTitle} 👉 即点即玩：${GAME_CONFIG.PUBLIC_WEB_URL}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${GAME_CONFIG.GAME_NAME_ZH} ${GAME_CONFIG.GAME_NAME_EN}`,
          text: shareTitle,
          url: GAME_CONFIG.PUBLIC_WEB_URL,
        });
        return { message: '战绩分享成功！' };
      }
      await navigator.clipboard?.writeText(fullText);
      return { message: '战绩文案已复制，快去 X / 微信群晒一下吧！' };
    } catch {
      return { message: '战绩已就绪！' };
    }
  }
}
