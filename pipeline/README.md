# 60fps离线合成管线脚本说明

本目录为95分钟1080p60弹幕版成片的Python＋OpenCV＋FFmpeg离线合成脚本源码参考，不包含私有视频素材与弹幕JSON数据。

## 脚本一览

| 文件 | 作用 |
| :--- | :--- |
| [`raw_sink_tiled.py`](raw_sink_tiled.py) | v2 60fps收帧合成端：接收浏览器60×60稀疏分块(`tframes`)，预分配环形缓冲`Pool`，在光层矩形包围盒内用OpenCV完成`LIGHT_MIX`合光与Alpha叠合，VideoToolbox解码接`libx264`出片。 |
| [`raw_sink_basic.py`](raw_sink_basic.py) | v1原型：接收整帧zlib流并用FFmpeg滤镜链(`gblur`+`blend`)合成。 |
| [`visual_density.py`](visual_density.py) | 每0.5秒取`480×270`灰度图算亮度梯度，按12×16网格区分纹理边缘(`>14`)与字幕硬边(`>32`)，编码为`busy.json`供[`danmaku_engine.js`](../engine/danmaku_engine.js)避让密集内容。 |
| [`extract_glyphs.py`](extract_glyphs.py) | 用`fontTools`抽取可变字体`wght=700, BEVL=100`SVG字形路径，统一不同浏览器Canvas对圆角轴的渲染结果。 |
| [`concat_chunks.py`](concat_chunks.py) | 提取各分段H.264原始SPS/PPS头校验一致性，读取首个AAC包PTS(`-0.021333s`预留补偿)配合`-itsoffset`无损拼接，并核查接缝`1/60`帧间隔。 |
| [`local_server.py`](local_server.py) | 本地辅助HTTP服务，提供母版视频Range流与静态文件托管(仅监听`127.0.0.1`)。 |
| [`config.example.json`](config.example.json) | 母版路径与端口配置模板(复制为`config.json`即可使用)。 |

## 几条踩坑经验

- **稀疏分块(`tframes`)比整帧deflate快得多**：`1920×1080`整帧即便大多透明，浏览器逐帧压缩也需约39ms且高频`Blob`易触发`ERR_BLOB_OUT_OF_MEMORY`；改传非透明60×60块＋单`Uint8Array`后主线程与传输耗时显著下降。
- **预分配`Pool`避开内核清零瓶颈**：多路60fps并发时若每帧新分配近百MB临时`numpy`数组，macOS内核清零新内存页会吞噬近40% CPU；复用预先初始化的`Pool`后可直接消除该开销。
- **拼接必须补偿AAC预留延迟**：独立分段编码的AAC音频起点带`1024`采样预留(`-0.021333s`)，直接`concat`会把视频整体往后推21ms，需用`-itsoffset`按音频首包`pts_time`抵消。
