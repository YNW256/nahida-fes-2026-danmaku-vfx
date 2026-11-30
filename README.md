# 「旅叶知微」2026纳西妲生日会 · 弹幕程序化视效与离线渲染管线

本仓库整理自「旅叶知微」2026第四届纳西妲生日会弹幕版正片的**程序化Canvas2D弹幕视效库**、**零依赖网页灵蕴拖尾Demo**与**60fps离线合成管线源码**，主要面向同人创作者与前端/图形开发者分享程序化特效实现及「不抢画面、亮底不发灰」的工程解法。

- **姊妹仓库**：[`YNW256/leaf-curtain`](https://github.com/YNW256/leaf-curtain)(开场翻牌倒计时《叶幕降临》) ｜ [`YNW256/nahida-fes-2026-engineering`](https://github.com/YNW256/nahida-fes-2026-engineering)(AI协作方法论与工程分享)

---

## 交互小样：`lingyun-trail.html`

[灵蕴拖尾独立网页版](demos/lingyun-trail.html)完全零外部依赖，下载或浏览器直接打开即可试玩(移动指针绘制双螺旋草元素光带、点击绽放四叶印，支持纯白/纯黑/图案三轨切换与¼慢放)：

![灵蕴拖尾三轨对比预览](docs/previews/preview_lingyun_trail.png)

---

## 仓库结构

```text
nahida-fes-2026-danmaku-vfx/
├── README.md
├── LICENSE                           # CC0 1.0 Universal
├── demos/
│   └── lingyun-trail.html            # 单文件交互式灵蕴拖尾(240Hz弹簧物理＋三底对照)
├── engine/                           # 程序化视效与排版引擎源码(Vanilla JS)
│   ├── fx_nahida.js                  # 15种FXN程序化视效＋SVG矢量四叶印/心形叶＋径向高光LUT
│   └── danmaku_engine.js             # 流式排版、240Hz风场、画面密度避让与60×60分块打包
├── pipeline/                         # Python＋OpenCV＋FFmpeg 60fps离线合成脚本参考
│   ├── README.md                     # 管线分工与四项关键工程笔记
│   ├── config.example.json
│   ├── raw_sink_tiled.py             # v2 60×60稀疏分块收帧合成端
│   ├── raw_sink_basic.py             # v1 整帧zlib流收帧合成原型
│   ├── visual_density.py             # 0.5秒步长12×16梯度视觉密度提取
│   ├── extract_glyphs.py             # fontTools可变字体BEVL轴轮廓抽取
│   ├── concat_chunks.py              # H.264编码头比对＋AAC采样补偿拼接
│   └── local_server.py               # 本地视频Range流辅助服务
└── docs/previews/
    └── preview_lingyun_trail.png
```

---

## 核心内容速览

- **15种程序化`FXN.*`伴随视效([`engine/fx_nahida.js`](engine/fx_nahida.js))**：包含灵蕴拖尾(`lingyun`，分细/常/满三档)、光尘(`motes`)、星尘(`stardust`)、星光(`sparkle`)、落花(`blossoms`)、爱心(`hearts`)、音符(`notes`)、气泡(`bubbles`)、方块碎屑(`pixels`)、数据雨(`datarain`)、萤火(`fireflies`)、气球(`balloon`)、生日帽(`hat`)、彩旗(`bunting`)与烛光(`candle`)，全矢量/程序化粒子生成，按弹幕ID哈希确定随机种子。
- **`LIGHT_MIX`亮底不发灰合光**：把发光粒子画到独立透明层`FX_LIGHT_CTX`，合成时先对亮底叠加柔和正片叠底(`soft=0.75`/`sharp=0.16`)，再按`add=0.55`混入滤色(`screen`)与相加(`lighter`)，避免绿光在纯白上消失或在大面积高亮画面上泛灰。
- **视觉密度避让与60×60离线出片([`engine/danmaku_engine.js`](engine/danmaku_engine.js)、[`pipeline/`](pipeline/README.md))**：通过12×16灰度梯度网格识别字幕/名单区自动收敛拖尾与粒子密度；离线导出仅向Python发送非透明60×60像素块，规避整屏压缩与`Blob`内存瓶颈。

---

## 许可与说明

- **开源协议**：所有源码与文档采用**CC0 1.0**协议开放(见[`LICENSE`](LICENSE))。
- **作者**：是咚咚小圆帽吗 ｜ **协作AI工具**：Claude(Claude Code)、Codex、Gemini ｜ **日期**：2026年11月

本仓库及相关活动是《原神》的同人二次创作，与米哈游(miHoYo / HoYoverse)没有任何关联，也没有得到其认可或赞助。「原神」「纳西妲」「须弥」等名称及相关角色、设定的权利归米哈游所有。
