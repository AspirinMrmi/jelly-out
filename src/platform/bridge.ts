export interface SafeAreaInsets {
  top: number;
  bottom: number;
  /** 右上角微信胶囊按钮占用的宽度（避免顶部按钮与官方胶囊重叠导致审核被拒） */
  rightCapsuleWidth: number;
}

export type RewardMethod = 'free' | 'share' | 'video';

export interface PlatformBridge {
  readonly platformName: 'web' | 'wechat';
  getStorage(key: string): string | null;
  setStorage(key: string, value: string): void;
  getSafeAreaInsets(screenW: number, screenH: number): SafeAreaInsets;
  vibrateLight(): void;
  vibrateMedium(): void;
  /** 查询下一次点击道具/复活将采用的解锁方式（用于按钮角标提示） */
  peekNextRewardMethod(rescuesUsedInMatch: number): RewardMethod;
  /** 请求激励解锁（道具或满槽复活） */
  requestReward(
    itemName: string,
    rescuesUsedInMatch: number
  ): Promise<{ granted: boolean; message?: string }>;
  /** 主动炫耀分享战绩 */
  shareVictory(shareTitle: string): Promise<{ message: string }>;
}
