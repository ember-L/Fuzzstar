# 首页 2.5D 测试片（协作者联调）

> 用途：让任何人 clone 仓库后，不看生成链路也能在首页看到一只会动的 2.5D 小花。
> 所有内容只用于本地开发库，不要放进共享/生产环境。

## 1. 这条片子是什么

- 由 `wan-video-studio` 工作台用 Wan 3.0 图生视频生成的真实成片：输入是一张真实猫咪照片重绘的 2.5D 全身立绘，输出 3 秒、480P（实际 640×640 方片）、带 AI 标识的 MP4，无音轨，首尾帧对齐可循环。
- 内容对应九动作里的 **idle（待机）**：趴在纯色背景 `#FEECD4` 前轻微呼吸，画面左侧留白。
- 入库副本：[assets/home-demo-idle.mp4](assets/home-demo-idle.mp4)，1,648,761 字节，sha256 `f7ac5f4668196d5a3b1c82ac76d663fb89ee0edce3dcfc14f7512ab86f3f34a0`。
- 原文件在 `wan-video-studio/state/videos/15a69b0c-bd19-4e1f-8c08-d6054a565e2a.mp4`；`state/` 被 gitignore，所以这里单独存一份被 git 跟踪的副本。

## 2. 后端启动即自动装好

本地（非 pytest）启动 `uvicorn app.main:create_dev_app` 时，`app/main.py` 的 lifespan 会调用 `app/services/home_demo.py` 的 `ensure_home_demo`：

- 账号：`test` / `test123`（昵称「小花的铲屎官」）。`/auth/register` 拒绝这组凭证（非邮箱、密码不足 8 位），所以种子直接写 `User` + `UserCredential`。
- 宠物：**小花**（中华田园猫、雌、2023-05-20、已绝育、standard 体型）。
- 视频：以 `avatars/{pet_id}/{task_id}/idle.mp4` 写进 `MEDIA_S3_*` 指向的私有桶，任务 `status=succeeded`、`usable=true`、`ready_count=1`。首页因此走「个人片」分支，而不是占位片或静态图。
- 幂等：用户/宠物/任务都复用；`payload.sha256` 与文件一致时跳过重传并保留 `version_id`，避免客户端缓存反复失效。换片（内容变了）才会重传并产生新版本。

关闭与换片：

```sh
# 完全关闭启动初始化
SEED_HOME_DEMO=0 uvicorn app.main:create_dev_app --factory --host 127.0.0.1 --port 8000

# 换一条本地成片（相对仓库根目录），重启后生效
SEED_HOME_DEMO_VIDEO=docs/assets/my-cat-idle.mp4 uvicorn app.main:create_dev_app --factory --host 127.0.0.1 --port 8000
```

也可以手工重跑，不改启动行为：

```sh
cd backend && python -m scripts.seed_home_demo
```

## 3. 协作者怎么测（约 10 分钟）

前置：MySQL 8 已建库、`backend/.env` 配好 `DATABASE_URL` / `JWT_SECRET` / `PRIVACY_*` / `TERMS_*` / `MEDIA_S3_*`（本地可用 `./scripts/dev_storage.sh` 起 moto），见 [运维 Runbook](operations.md)。

```sh
# 1) 后端
cd backend
python -m alembic upgrade head
uvicorn app.main:create_dev_app --factory --host 127.0.0.1 --port 8000
# 启动日志应出现：demo ready: test / test123 -> pet <id> task <id>

# 2) App（另开一个终端）
cd mobile
npm install
npx expo start          # 真机扫码，或按 w 打开网页版
```

验收点：

1. 用 `test` / `test123` 登录，进入「我的」应看到「小花的铲屎官」。
2. 回到首页，hero 区自动播放小花的待机片：无点击、无声、循环播放，宠物不会跑出画框。
3. 网页版若首屏停在首帧，先确认浏览器允许自动播放（标签页在前台），再刷新；真机前后台切换回来应继续播。
4. 断网或桶不可用时降级：个人片 → 占位片 → 静态底图，都不白屏。

## 4. 这条片子怎么被播放

`mobile/src/features/home/HomeScreen.tsx:143` 渲染 `<AvatarStage>` → `mobile/src/features/avatar/AvatarStage.tsx` 拉 `GET /api/v1/pets/{id}/avatar` 与 `GET /config/action-map` → `mobile/src/features/avatar/AvatarPlayer.tsx` 里的 `AvatarPlayer` 才算动作并播放。首页只截取源画面中心 800×800 再对齐宠物中心（`CROP_PX` / `CROP_FOCUS`），所以最终看到的是放大的宠物，而不是整张 640 方片。

## 5. 已知限制

- 这条片子只有 **idle** 一个动作；其余八个动作（happy/sad/sick/crouch/sleep/groom/look_left/look_right）要等批量生成链路产出真实成片，或由占位片库 v2 顶上。
- 480P 是当前生成成本与画质的折中；舞台按 320 宽呈现，暂不追求更高分辨率。
- 视频无声；后续「监听宠物声音判断情绪」的输入不在这条片子里，情绪只影响选哪个动作。
- 演示账号绕过注册策略，只应存在于本地开发库。

## 6. 换片与回滚

- 重新生成：打开 `wan-video-studio`，上传小花照片 → 确认形象 → 选「待机」→ 生成，把产物覆盖到 `docs/assets/home-demo-idle.mp4`，重启后端。
- 回滚：`git checkout -- docs/assets/home-demo-idle.mp4` 后重启；或 `SEED_HOME_DEMO=0` 直接停用整个演示种子。
- 提交前确认新片子仍是 3 秒、方片、首尾可循环，否则 `AvatarPlayer` 的循环切换会出现跳帧。
