# 果冻溜溜 (Jelly Out!)

多巴胺「果冻箭头滑出解堵 × 7格缓冲槽三消」双端工程（一套纯 TypeScript + Canvas 2D + WebAudio 代码，零外部美术音频依赖，同时产出 **Web 试玩站** 与 **微信小游戏原生包**）。

## 快速命令

```bash
# 1. 本地启动 60fps Web 实时预览（用于调试与录屏发 X / 小红书）
npm run dev

# 2. 跑 64 张关卡（主线 Lv.1~50 + 连续 7 天每日挑战）100% 零道具可解性校验
npm run verify

# 3. 打包微信小游戏原生目录 -> dist-wx/
npm run build:wx

# 4. 同时构建 Web 静态站 (dist-web/) 与微信小游戏包 (dist-wx/)
npm run build:all
```

## 导入微信开发者工具步骤

1. 执行 `npm run build:wx` 生成 `dist-wx/`。
2. 打开 **微信开发者工具** → 选择 **小游戏** → **导入项目** → 目录指向 `/Users/harbor/Workspace/personal/jelly-out/dist-wx`。
3. 如尚无正式 AppID，默认已配置 `touristappid` 可直接真机扫码预览；注册个人小游戏账号后修改 `wx-template/project.config.json` 中的 `appid` 重新 `npm run build:wx` 即可上传提审。

## 500 UV 流量主商业化切换

打开 `src/config.ts`：
- **冷启动期（UV < 500）**：保持 `WECHAT_REWARDED_AD_UNIT_ID: ''`，局内道具与满槽复活全部自动触发微信好友/群转发裂变。
- **正式变现期（UV >= 500）**：填入后台新建的激励视频广告单元 ID（如 `'adunit-xxxx'`），自动切换为「每局首次分享解锁，后续拉起激励视频广告（无填充自动降级分享）」。
