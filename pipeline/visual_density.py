"""画面视觉密度分析器：为弹幕伴随特效提供「避让密集画面内容」的时空密度场。
做法：母版每 0.5 秒取一帧，缩放到 480×270 灰度图，逐像素计算相邻亮度梯度；
画面切成 12 行 × 16 列的格子（每格约 120×90 像素），每格记两个数：
  e＝边缘像素占比（梯度 > 14：细节、人物、背景纹理都算），s＝强边缘占比（梯度 > 32：字幕、名单、界面这类硬边的字和线）。
每格一个字节：高四位 s（0–15 对应 0–0.3），低四位 e（0–15 对应 0–0.5）；整片按帧排、base64。
输出 output/visual_density.json 与 engine/busy.json。
danmaku_engine.js 通过 busyAt(t, x, y) 读取该数据。用法：python3 pipeline/visual_density.py"""
import base64, json, os, shutil, subprocess, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
def load_config():
    for name in ('config.json', 'config.example.json'):
        p = os.path.join(HERE, name)
        if os.path.exists(p):
            return json.load(open(p, encoding='utf-8'))
    return {'port': 41040, 'video': '/path/to/master_1080p60.mp4'}
CFG = load_config()
W, H, FPS, NR, NC = 480, 270, 2, 12, 16
cmd = ['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-threads', '4', '-i', CFG['video'], '-vf', f'fps={FPS},scale={W}:{H}:flags=area,format=gray', '-f', 'rawvideo', '-']
p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
ry = [round(r * H / NR) for r in range(NR + 1)]; cx = [round(c * W / NC) for c in range(NC + 1)]
out_bytes = bytearray(); n = 0
while True:
    b = p.stdout.read(W * H)
    if len(b) < W * H: break
    I = np.frombuffer(b, np.uint8).reshape(H, W).astype(np.int16)
    g = np.zeros_like(I); g[:, 1:] = np.abs(I[:, 1:] - I[:, :-1]); g2 = np.zeros_like(I); g2[1:, :] = np.abs(I[1:, :] - I[:-1, :]); g = np.maximum(g, g2)
    for r in range(NR):
        for c in range(NC):
            x = g[ry[r]:ry[r + 1], cx[c]:cx[c + 1]]
            e = min(15, int(round((x > 14).mean() / .5 * 15))); s = min(15, int(round((x > 32).mean() / .3 * 15)))
            out_bytes.append(s << 4 | e)
    n += 1
    if n % 600 == 0: print(n / FPS, 's', file=sys.stderr, flush=True)
p.wait()
os.makedirs(os.path.join(ROOT, 'output'), exist_ok=True)
out = os.path.join(ROOT, 'output', 'visual_density.json')
json.dump({'说明': '每 0.5 秒一帧，画面 12 行 × 16 列格子，每格一字节：高四位 s（强边缘占比，0–15 ↔ 0–0.3，字和线），低四位 e（边缘占比，0–15 ↔ 0–0.5）。pipeline/visual_density.py 生成',
           'fps': FPS, 'rows': NR, 'cols': NC, 'n': n, 'b64': base64.b64encode(bytes(out_bytes)).decode()}, open(out, 'w', encoding='utf-8'), ensure_ascii=False)
shutil.copyfile(out, os.path.join(ROOT, 'engine', 'busy.json'))
print('done', n, out)
