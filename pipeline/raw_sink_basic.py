"""出高清预览 / 成片用的「收帧」小服务器（只监听本机，端口 41041）。
编辑器页面每画好一帧，就把原始像素（RGBA，不压 PNG）POST 过来，这里直接写进 ffmpeg，
和原片对应片段叠在一起编码成 mp4。不在硬盘上存逐帧图片，也不用经过浏览器的 PNG 压缩（后台标签页里那一步极慢）。
  python3 pipeline/raw_sink_basic.py
  POST /start?name=&start=&dur=&fps=&w=&h=[&fade=0.3]  开一个 ffmpeg
  POST /frame?name=        body = 一帧 RGBA 原始像素（w*h*4 字节）
  POST /zframes?name=      body = 若干帧，每帧 = 4 字节长度（小端）+ zlib 压缩的 RGBA（帧里大多是透明，压完约 0.2 MB）
  POST /end?name=          收尾，等 ffmpeg 写完，返回输出路径
输出在 output/<name>.mp4"""
import json, os, struct, subprocess, sys, zlib
from http.server import HTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
OUTDIR = os.path.join(ROOT, 'output')
def load_config():
    for name in ('config.json', 'config.example.json'):
        p = os.path.join(HERE, name)
        if os.path.exists(p):
            return json.load(open(p, encoding='utf-8'))
    return {'port': 41040, 'video': '/path/to/master_1080p60.mp4'}
VIDEO = load_config()['video']
JOBS = {}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass

    def reply(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Access-Control-Allow-Origin', '*'); self.send_header('Content-Length', str(len(body))); self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204); self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'POST'); self.send_header('Access-Control-Allow-Headers', '*'); self.end_headers()

    def do_POST(self):
        u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}
        n = int(self.headers.get('Content-Length', 0)); body = self.rfile.read(n) if n else b''
        name = ''.join(c for c in q.get('name', '') if c.isalnum() or c in '_-·') or 'out'
        if u.path == '/start':
            start, dur, fps = float(q['start']), float(q['dur']), q.get('fps', '30')
            w, h, fade = int(q.get('w', 1920)), int(q.get('h', 1080)), float(q.get('fade', 0))
            out = os.path.join(OUTDIR, name + '.mp4')
            vf = f'[0:v]fps={fps},scale={w}:{h}[bg];[bg][1:v]overlay=0:0:shortest=1'
            af = 'anull'
            if fade > 0:
                vf += f',fade=t=in:st=0:d={fade},fade=t=out:st={max(0, dur - fade)}:d={fade}'
                af = f'afade=t=in:st=0:d={fade},afade=t=out:st={max(0, dur - fade)}:d={fade}'
            # 预览导出参数：sub=output 子目录；bg=#RRGGBB 纯色背景代替母版；mute=1 静音导出
            sub = ''.join(c for c in q.get('sub', '') if c.isalnum() or c in '_-·（）')[:40]
            if sub:
                os.makedirs(os.path.join(OUTDIR, sub), exist_ok=True); out = os.path.join(OUTDIR, sub, name + '.mp4')
            bg = q.get('bg', '').lstrip('#'); mute = q.get('mute') == '1' or bool(bg)
            if bg == 'tri':
                # 白 / 黑 / 画面三条（特效预览）：上纯白、中纯黑、下是原片中间那一条（和编辑器「特效」页一样）
                hb = h // 3
                vf = (f'color=c=white:s={w}x{hb}:r={fps}:d={dur}[cw];color=c=black:s={w}x{hb}:r={fps}:d={dur}[ck];'
                      f'[0:v]fps={fps},scale={w}:{h},crop={w}:{hb}:0:{hb}[cp];[cw][ck][cp]vstack=3[bg];[bg][1:v]overlay=0:0:shortest=1')
                src = ['-ss', f'{max(0.0, start - 0.005):.4f}', '-t', str(dur), '-i', VIDEO]
            elif bg and all(c in '0123456789abcdefABCDEF' for c in bg) and len(bg) == 6:
                src = ['-f', 'lavfi', '-i', f'color=c=0x{bg}:s={w}x{h}:r={fps}:d={dur}']
            else:
                # 切点前移 5ms：母版首个包 PTS 常比整秒边界略早，避免 ffmpeg -ss 跳过第 0 帧造成少 1 帧
                src = ['-ss', f'{max(0.0, start - 0.005):.4f}', '-t', str(dur), '-i', VIDEO]
            # light=1 时每帧高度为 2h（上层为常规 Alpha 弹幕层，下层为光层），在 RGB 线性范围完成双通道物理合光：
            #   底 × 「白底上叠光」（糊的 kt + 清楚的 ks，正片叠底，只在亮底上留一点影子）→ 再加上「黑底上的光」（相加占 add、滤色占 1−add；参数和 fx_nahida.js 的 LIGHT_MIX 一致）。
            #   在纯白上叠加绿光应保持纯白不发灰，仅通过极淡正片叠底压出微量色彩存在感；全程按 bt709 / tv range 换算。
            light = q.get('light') == '1'
            if light:
                f01 = lambda k, d: min(1.0, max(0.0, float(q.get(k, d))))
                kt, ks, add = f01('kt', 0.75), f01('ks', 0.16), f01('add', 0.55); sig = max(2.0, 5.0 * w / 1920)
                # 加光：滤色占 (1-add)（blend 的 opacity：结果 = 底 + (混合 − 底) × opacity，滤色正好是 底 + (1−add)·光·(1−底)）；
                #   相加那份要先把光乘 add 再加（不能用 opacity：那是先加、截到 255、再混，亮处会被截掉一截，芯变灰）
                lt = (f'[1:v]split=2[f1][f2];[f1]crop={w}:{h}:0:0[lay];[f2]crop={w}:{h}:0:{h},split=3[la][lb][lc];'
                      f'color=c=black:s={w}x{h}:r={fps}[kb];[kb][la]overlay=format=gbrp:shortest=1,split=2[L1][L2];'
                      f'color=c=white:s={w}x{h}:r={fps}[wh];[lb]colorchannelmixer=aa={kt}[lk];[wh][lk]overlay=format=gbrp:shortest=1,gblur=sigma={sig:.2f}[T];'
                      f'color=c=white:s={w}x{h}:r={fps}[wh2];[lc]colorchannelmixer=aa={ks}[lk2];[wh2][lk2]overlay=format=gbrp:shortest=1[T2];'
                      f'[bg]scale=in_color_matrix=bt709:in_range=tv:out_range=pc,format=gbrp[bgr];[bgr][T]blend=all_mode=multiply[m0];[m0][T2]blend=all_mode=multiply[m];'
                      f'[m][L1]blend=all_mode=screen:all_opacity={1 - add:.3f}[s];[L2]colorchannelmixer=rr={add:.3f}:gg={add:.3f}:bb={add:.3f}[L2k];[s][L2k]blend=all_mode=addition,'
                      f'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[bg2];[bg2][lay]overlay=0:0:shortest=1')
                assert vf.count('[bg][1:v]overlay=0:0:shortest=1') == 1
                vf = vf.replace('[bg][1:v]overlay=0:0:shortest=1', lt)
            cmd = ['nice', '-n', '10', 'ffmpeg', '-v', 'error', '-y', *src,
                   '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{w}x{h * 2 if light else h}', '-framerate', fps, '-i', 'pipe:0',
                   '-filter_complex', vf + '[v]' + ('' if mute else ';[0:a]' + af + '[a]'), '-map', '[v]', *([] if mute else ['-map', '[a]']),
                   '-c:v', 'libx264', '-crf', q.get('crf', '18'), '-preset', 'faster', '-pix_fmt', 'yuv420p',
                   *([] if mute else ['-c:a', 'aac', '-b:a', '192k']), '-shortest', '-movflags', '+faststart', out]
            JOBS[name] = (subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE), out)
            return self.reply(200, {'ok': True, 'out': out})
        job = JOBS.get(name)
        if not job: return self.reply(404, {'ok': False, 'err': 'no job ' + name})
        p, out = job
        if u.path == '/frame':
            try: p.stdin.write(body)
            except BrokenPipeError: return self.reply(500, {'ok': False, 'err': p.stderr.read().decode(errors='replace')[-800:]})
            return self.reply(200, {'ok': True})
        if u.path == '/zframes':
            i = 0
            try:
                while i + 4 <= len(body):
                    (m,) = struct.unpack_from('<I', body, i); i += 4
                    p.stdin.write(zlib.decompress(body[i:i + m])); i += m
            except BrokenPipeError: return self.reply(500, {'ok': False, 'err': p.stderr.read().decode(errors='replace')[-800:]})
            return self.reply(200, {'ok': True})
        if u.path == '/end':
            p.stdin.close(); err = p.stderr.read().decode(errors='replace'); code = p.wait(); JOBS.pop(name, None)
            res = {'ok': code == 0, 'code': code, 'out': out, 'err': err[-800:]}
            # 写出 <name>.done 标记文件供分段总装脚本校验
            with open(os.path.join(OUTDIR, name + '.done'), 'w', encoding='utf-8') as f: json.dump(res, f, ensure_ascii=False)
            return self.reply(200, res)
        self.reply(404, {'ok': False})


if __name__ == '__main__':
    print('收帧服务器 → http://127.0.0.1:41041', flush=True)
    HTTPServer(('127.0.0.1', 41041), H).serve_forever()
