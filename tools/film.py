"""Films the simulator and writes media/pitch-curator-demo.mp4 and media/poster.jpg.

Needs: pip install playwright, a Chromium for it, and ffmpeg.
Usage: python tools/film.py            whole film
       python tools/film.py stills     one picture per shot, to check framing
"""
import functools
import http.server
import pathlib
import subprocess
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).parents[1]
FPS, W, H = 30, 1920, 1080
CSS = """
body{overflow:hidden}.links,.band,.bar,#panel,.cams,.stage header{display:none!important}
.app{display:block!important;height:100vh!important}.stage{height:100vh!important}
.eye{left:60px!important;bottom:60px!important;padding:18px!important;transition:none}#shots figure{width:250px!important}#shots figcaption{font-size:22px!important}#eyecap{display:none}
#cap{position:absolute;left:60px;top:54px;max-width:1150px;background:#143a20f2;color:#f3f1e4;border-radius:14px;padding:24px 34px 26px;font:700 46px/1.12 Archivo,Arial,sans-serif}
#cap.low{top:auto;bottom:60px}
#cap small{display:block;font-weight:450;font-size:28px;line-height:1.3;margin-top:10px;color:#d3e0ce}
#nums{position:absolute;left:60px;right:60px;bottom:60px;display:flex;gap:20px;color:#f3f1e4;font:500 26px/1.3 Archivo,Arial,sans-serif}
#nums div{flex:1;background:#143a20f2;border-radius:14px;padding:24px 30px}#nums b{display:block;font-size:46px;line-height:1.1;font-weight:750}
"""
SETUP = """()=>{const c=document.createElement('div');c.id='cap';document.getElementById('stage').append(c);
const n=document.createElement('div');n.id='nums';n.style.display='none';document.getElementById('stage').append(n);
window.F={A:PitchApp,cap(t,s,low){c.className=low?'low':'';c.style.display=t?'':'none';c.innerHTML=t?t+(s?'<small>'+s+'</small>':''):''},eye(on){document.getElementById('eye').style.display=on?'':'none'},
nums(a){n.style.display=a?'':'none';n.innerHTML=(a||[]).map(x=>'<div><b>'+x[0]+'</b>'+x[1]+'</div>').join('')},
until(f){let i=0;while(!f(this.A.sim)&&!this.A.sim.done&&i++<2e5)this.A.sim.step(.05);this.A.needPaint=true;},
mode(m){this.A.S.setMode(m);this.A.needPaint=true}}}"""

# (seconds, set-up, per-frame camera move as a function of u from 0 to 1)
SHOTS = [
    (5.5, "F.A.reset('pitch');F.eye(0);F.A.speed=1;F.cap('Pitch Curator','A robot that finds and repairs damage on a cricket pitch',1)",
     "V.az=.35+.75*u;V.el=.30;V.dist=3.3-.5*u;V.ty=.2"),
    (9, "F.A.speed=2.2;F.A.begin();F.eye(1);F.until(s=>s.x>.55);F.cap('Two low lights flash in turn','Every hole throws a long shadow. Dividing one picture by the other removes stains.')",
     "V.az=.95-.35*u;V.el=.36;V.dist=3.2;V.ty=.30"),
    (8, "F.mode('camera');F.A.speed=34;F.eye(0);F.cap('Survey: about five minutes','Red is shadow dark enough to be damage')",
     "V.tx=1.2;V.tz=0;V.ty=0;V.az=.30+.12*u;V.el=.40;V.dist=13;W=1"),
    (4.5, "F.mode('eye');F.A.robot.setGhost(true);F.until(s=>s.stopIndex===K&&s.act&&s.tool.name==='laser'&&s.act.cur&&s.act.cur.t>.05);F.A.speed=.5;F.cap('Measure','A laser line reads the depth. No depth, no repair.',1)",
     "V.az=1.25;V.el=.36;V.dist=1.75;V.ty=.10"),
    (5.5, "F.until(s=>s.tool.name==='nozzle'&&s.act&&s.act.cur&&s.act.cur.t>.05);F.A.speed=1;F.cap('Fill','Matching loam, dosed to the measured volume',1)",
     "V.az=1.25+.25*u;V.el=.38;V.dist=1.7;V.ty=.08"),
    (6, "F.until(s=>s.tool.name==='tamper'&&s.act&&s.act.cur&&s.act.cur.t>.05);F.A.speed=1.5;F.cap('Tamp and check','A motor-driven plate packs the loam. The laser looks again and tops up if it is low.',1)",
     "V.az=1.5+.2*u;V.el=.30-.06*u;V.dist=1.65;V.ty=.08"),
    (8, "F.A.robot.setGhost(false);F.A.speed=130;F.cap('Every mark, one stop at a time','White is waiting. Green is repaired.')",
     "V.tx=1.2;V.tz=0;V.ty=0;V.az=.30+.12*u;V.el=.40;V.dist=13;W=1"),
    (7, "F.until(s=>s.phase==='roll'&&s.x>8.5&&s.vx>0&&s.rollerDown);F.A.speed=2;F.cap('Finishing roll','It tidies the surface. It does not replace the heavy roller.',1)",
     "V.az=2.65-.4*u;V.el=.17+.05*u;V.dist=2.5;V.ty=.14"),
    (7.5, "F.until(s=>false);F.A.speed=1;F.cap('One simulated pitch, before and after','Simulator results, not yet real clay. Dark spots still showing are stains, not holes.');{const s=F.A.sim,b=s.before,a=s.after,n=v=>Math.round(v).toLocaleString('en-US');F.nums([[n(b.area)+' → '+n(a.area)+' cm²','damaged area'],[n(b.deepest)+' → '+n(a.deepest)+' mm','deepest hole'],[s.found+' of '+s.pitch.defects.length,'marks found'],[n(s.t/60)+' min','whole mission']])}",
     "V.tx=6.5-3*u;V.tz=0;V.ty=.1;V.az=.75+.25*u;V.el=.34;V.dist=6.2;W=1"),
]
FRAME = """([dt,u,first])=>{const A=F.A;let W=0;A.camMode='film';A.advance(dt);const V=A.S.view;V.ty=.12;MOVE;A.draw(dt,true)}"""


def main():
    stills = "stills" in sys.argv
    out = ROOT / "media"
    out.mkdir(exist_ok=True)
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    http.server.SimpleHTTPRequestHandler.log_message = lambda *a: None
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        page = b.new_page(viewport={"width": W, "height": H})
        page.on("pageerror", lambda e: sys.exit(f"page error: {e}"))
        page.add_init_script("window.__FILM=1;window.K=2;try{localStorage.clear()}catch(e){}")
        page.goto(f"http://127.0.0.1:{server.server_port}/index.html")
        page.add_style_tag(content=CSS)
        page.evaluate(SETUP)
        page.evaluate("document.fonts.ready.then(()=>1)")
        page.wait_for_timeout(400)
        ff = None
        if not stills:
            tmp = out / "part.mp4"
            ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(FPS), "-c:v", "mjpeg", "-i", "-",
                                   "-c:v", "libx264", "-preset", "medium", "-b:v", "2300k", "-maxrate", "4500k", "-bufsize", "9000k", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(tmp)], stdin=subprocess.PIPE)
        for k, (secs, setup, move) in enumerate(SHOTS):
            page.evaluate("()=>{" + setup + "}")
            n, js = round(secs * FPS), FRAME.replace("MOVE", move)
            for i in range(n):
                if stills and i not in (0, n // 2, n - 1):
                    page.evaluate("dt=>F.A.advance(dt)", 1 / FPS)
                    continue
                page.evaluate(js, [1 / FPS, i / (n - 1), i == 0])
                jpg = page.screenshot(type="jpeg", quality=92)
                if stills:
                    pathlib.Path(f"/tmp/still{k}_{0 if i == 0 else 1 if i < n - 1 else 2}.jpg").write_bytes(jpg)
                else:
                    ff.stdin.write(jpg)
                    if k == 1 and i == n // 2:
                        (out / "poster.jpg").write_bytes(jpg)
            print("shot", k, "done", flush=True)
        if ff:
            ff.stdin.close()
            if ff.wait() == 0:
                tmp.rename(out / "pitch-curator-demo.mp4")
        b.close()


if __name__ == "__main__":
    main()
