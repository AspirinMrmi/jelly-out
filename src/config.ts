/**
 * 《果冻溜溜 (Jelly Out!)》运营与商业化全局配置
 *
 * 上线阶段说明：
 * 1. 阶段一（冷启动期，UV < 500）：保持 WECHAT_REWARDED_AD_UNIT_ID 为空字符串 ''，
 *    此时所有道具与满槽复活自动走「微信群/好友转发裂变解锁」，帮你最快速度冲满 500 UV 门槛。
 * 2. 阶段二（正式变现期，UV >= 500）：在微信公众平台开通「流量主 -> 激励视频广告位」，
 *    将获取到的 adunit-xxxxxxxx 填入下方，网关将自动切换为：
 *    「每局第 1 次救援走分享裂变，第 2 次起拉起激励视频（若广告无填充自动平滑降级为分享）」。
 */
export const GAME_CONFIG = {
  GAME_NAME_ZH: '果冻溜溜',
  GAME_NAME_EN: 'Jelly Out!',
  STORAGE_KEY: 'jelly_out_progress_v1',
  /** 满 500 UV 开通微信流量主后，在此填入激励视频广告单元 ID，如 'adunit-1234567890abcdef' */
  WECHAT_REWARDED_AD_UNIT_ID: '',
  /** Web 试玩站公开访问地址（用于在 X / 小红书复制分享口令时附带链接） */
  PUBLIC_WEB_URL: 'https://jelly-out.pages.dev',
};
