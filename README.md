# 拼豆图纸生成器（微信小程序 · 首版工程）

基于已验证的浏览器原型（`beads.html` / `bead-studio.html`）迁移的微信小程序工程。
首版范围：**纯算法、不收费、不接 AI、不上云**——图片全部在本机处理。

## 目录结构

```
miniprogram/
  app.js / app.json / app.wxss / sitemap.json   小程序全局配置
  pages/index/       选图 + 参数（底板格数 16/32/48）
  pages/result/      图纸网格（canvas 渲染）+ 备豆清单 + 保存
  utils/beads-core.js 核心算法（纯函数，可独立测试）
tests/
  beads-core.test.js  算法可复现性测试（Node 运行，17 项断言）
project.config.json   微信开发者工具项目配置
```

## 算法说明（miniprogram/utils/beads-core.js）

- `mapToGrid`：以**长边**对齐目标格数（保留全图，与已验证原型一致，例：80×40 选 32 格 → 32×16）；每格 8×8 采样求均值；透明区域按白底计入。
- `matchPalette`：固定 16 色演示色卡（P01–P16）。注意：与浏览器原型同为 16 色演示卡，但具体色值与原型不同；阶段 4 将统一替换为实体品牌色卡。
- `countBeads`：逐色数量统计 + 总豆数。
- `generateChart`：一步式生成，相同输入永远得到相同输出（可复现）。

## 运行测试

```bash
node tests/beads-core.test.js   # 输出 ALL PASS 即通过
```

## 在微信开发者工具中打开

1. 打开微信开发者工具 → 导入项目 → 选择本仓库根目录。
2. AppID 当前为 `touristappid`（测试号）；拿到正式 AppID 后替换 `project.config.json` 中的 `appid` 字段即可。
3. 首页选图 → 选择格数 → 生成 → 结果页查看图纸和备豆清单 → 可保存到相册。

## 迁移自原型的对应关系

| 浏览器原型 | 小程序工程 |
|---|---|
| 每格 8×8 采样均值 | `mapToGrid`（一致） |
| 长边对齐格数（保留全图） | `mapToGrid` 以长边对齐（一致） |
| 透明铺白 | `mapToGrid` `transparentToWhite`（一致） |
| 固定 16 色演示色卡 | 同为 16 色演示卡，具体色值与原型不同（阶段 4 换实体卡） |
| 逐色统计与总豆数 | `countBeads`（一致） |
| 近邻缩放取样 | `imageSmoothingEnabled = false`（一致） |
| 生成结果逐格可复现 | 已由 Node 测试覆盖（同输入 5 次一致） |

## 待办（下一阶段）

- 真机验收：开发者工具 + 微信扫码预览。
- 色卡实体化：负责人确认品牌后替换 `PALETTE_DEMO`。
- 裁剪交互：原型中的拖动取景尚未迁移（先支持全图，下阶段补）。
- 提审前：在小程序后台配置《用户隐私保护指引》（含相册写入用途），否则真机首次保存会报 privacy 未授权。
