"""将分段渲染输出的 1080p60 MP4 切片无损拼接为整片，并校验每处接缝时间戳连续性。
画面 -c copy 直接拼，声音从母版原样拷过来（分段里的声音不用）。
  python3 pipeline/concat_chunks.py          # 先核对分段，再拼，再核对成片
  python3 pipeline/concat_chunks.py --check  # 只核对分段
"""
import json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
SEG = os.path.join(ROOT, 'output')
def load_config():
    for name in ('config.json', 'config.example.json'):
        p = os.path.join(HERE, name)
        if os.path.exists(p):
            return json.load(open(p, encoding='utf-8'))
    return {'port': 41040, 'video': '/path/to/master_1080p60.mp4'}
VIDEO = load_config()['video']
TAG = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--tag=')), 'final')
OUT = os.path.join(ROOT, 'output', f'danmaku_master_1080p60_{TAG}.mp4')


def headers(path):
    """提取 H.264 流的 SPS(7) 与 PPS(8) 原始字节，确保 -c copy 拼接参数头完全一致。"""
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', path, '-map', '0:v:0', '-c', 'copy',
         '-bsf:v', 'h264_mp4toannexb', '-frames:v', '1', '-f', 'h264', '-'],
        capture_output=True, check=True
    ).stdout
    nals, starts, i = {}, [], 0
    while True:
        j = raw.find(b'\x00\x00\x01', i)
        if j < 0: break
        starts.append(j + 3); i = j + 3
    for idx, st in enumerate(starts):
        ed = starts[idx + 1] - 3 if idx + 1 < len(starts) else len(raw)
        nal = raw[st:ed].rstrip(b'\x00')
        if nal and (nal[0] & 0x1F) in (7, 8):
            nals.setdefault(nal[0] & 0x1F, nal)
    return nals

# 支持 --seg=60 按 60 秒并行导出（三位段号 001..095），默认按 600 秒一段拼接
T, FPS = 5695.5, 60
L = int(next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--seg=')), '600'))
W = 2 if L >= 600 else 3
CHUNKS = []
t, k = 0.0, 1
while t < T - 1e-6:
    CHUNKS.append((f'{k:0{W}d}', min(L, T - t))); t += L; k += 1


def probe(path, stream, entries):
    r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', stream, '-count_packets', '-show_entries', entries,
                        '-of', 'json', path], capture_output=True, text=True, check=True)
    return json.loads(r.stdout)['streams'][0]


def check_chunks():
    ok, h0 = True, None
    for k, dur in CHUNKS:
        p = os.path.join(SEG, f'chunk_1080p60_{k}.mp4')
        if not os.path.exists(p) or not os.path.exists(p[:-4] + '.done'):
            print(f'{k} 还没导完'); ok = False; continue
        s = probe(p, 'v:0', 'stream=nb_read_packets,start_time,r_frame_rate,width,height')
        want = round(dur * FPS); n = int(s['nb_read_packets']); st = float(s['start_time'])
        h = headers(p)
        if h0 is None: h0 = h
        good = n == want and abs(st) < 1e-6 and s['r_frame_rate'] == '60/1' and (s['width'], s['height']) == (1920, 1080) and h == h0
        print(f'{k}  {n}/{want} 帧  start_time={st:.6f}  编码头{"一致" if h == h0 else "不一致"}  {"✅" if good else "❌"}')
        ok &= good
    return ok


def concat():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    lst = os.path.join(SEG, '_拼接清单.txt')
    with open(lst, 'w', encoding='utf-8') as f:
        for k, dur in CHUNKS:
            # 写明每段时长：分段里还有声音，分离器默认按文件时长算偏移，AAC 尾巴会让后面每段都往后挪一点
            f.write(f"file '{os.path.join(SEG, f'chunk_1080p60_{k}.mp4')}'\nduration {dur:.6f}\n")
    # 分段里的 AAC 开头有 1024 个采样的预留（-0.021333 秒），分离器按文件起点（取各流最早的那个）对齐，
    # 画面就整条往后挪了 0.021 秒。这里把同样的量扣回来，画面从 0 开始、和母版声音对齐
    #   ffprobe 的 format=start_time 报 0（编辑表把预留藏起来了），所以直接读第一个声音包的 pts
    st0 = min(0.0, float(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'packet=pts_time',
                                         '-read_intervals', '%+#1', '-of', 'csv=p=0', os.path.join(SEG, f'chunk_1080p60_{CHUNKS[0][0]}.mp4')],
                                        capture_output=True, text=True, check=True).stdout.split()[0].strip(',')))
    cmd = ['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-y', '-itsoffset', f'{st0:.6f}', '-f', 'concat', '-safe', '0', '-i', lst, '-i', VIDEO,
           '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy', '-movflags', '+faststart', OUT]
    subprocess.run(cmd, check=True)
    os.remove(lst)


def check_out():
    v = probe(OUT, 'v:0', 'stream=nb_read_packets,start_time,duration')
    a = probe(OUT, 'a:0', 'stream=start_time,duration')
    m = probe(VIDEO, 'a:0', 'stream=start_time,duration')
    n = int(v['nb_read_packets']); want = round(T * FPS)
    print(f'成片画面 {n}/{want} 帧  start_time={v["start_time"]}  时长={v["duration"]}')
    print(f'成片声音 start_time={a["start_time"]} 时长={a["duration"]}（母版 {m["start_time"]} / {m["duration"]}）')
    # 接缝处时间戳要连续：每个接缝前后各取几个包的 pts，看间隔是不是都是 1/60
    bad = 0
    for i in range(1, len(CHUNKS)):
        j = i * L
        r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-read_intervals', f'{j - 0.5}%{j + 0.5}',
                            '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', OUT], capture_output=True, text=True, check=True)
        pts = sorted(float(x) for x in r.stdout.split() if x and x != 'N/A')
        pts = [x for x in pts if j - 0.2 < x < j + 0.2]
        gaps = [round((b - a) * FPS, 3) for a, b in zip(pts, pts[1:])]
        if any(abs(g - 1) > 0.01 for g in gaps): bad += 1; print(f'  接缝 {j}s 时间戳不连续：{gaps}')
    print('接缝时间戳全部连续' if not bad else f'{bad} 处接缝有问题')
    return n == want and not bad and abs(float(v['start_time'])) < 1e-6 and abs(float(a['start_time'])) < 1e-6


if __name__ == '__main__':
    if not check_chunks():
        sys.exit('分段没过核对，先不拼')
    if '--check' in sys.argv: sys.exit(0)
    concat()
    sys.exit(0 if check_out() else 1)
