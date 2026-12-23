import os; ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import os,sys, json, http.server, threading, functools, re
import fcntl; _lock=open('/tmp/browser.lock','w'); fcntl.flock(_lock,fcntl.LOCK_EX)      # one browser at a time: memory is shared by all authors
from playwright.sync_api import sync_playwright
root=os.path.abspath(os.environ.get('OUT',os.path.join(ROOT,'dist'))); chs=[int(x) for x in sys.argv[1].split(',')]; full=len(sys.argv)>2
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=root)); threading.Thread(target=srv.serve_forever,daemon=True).start(); url=f'http://127.0.0.1:{srv.server_port}/index.html'
bad=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for w,h,scheme in ([(1440,900,'light'),(720,900,'light'),(390,844,'dark')] + ([(1440,900,'dark'),(1024,768,'light')] if full else [])):
        pg=b.new_page(viewport={'width':w,'height':h},color_scheme=scheme); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        for c in chs:
            pg.goto(url+f'#ch{c}'); pg.wait_for_timeout(500)
            sw=pg.evaluate('document.documentElement.scrollWidth'); 
            if sw>w: bad.append(f'{w}: page is {sw} wide')
            over=pg.evaluate('''()=>{const m=document.querySelector('#main');return [...m.querySelectorAll('article:not([hidden]) *')].filter(e=>e.getBoundingClientRect().right>m.getBoundingClientRect().right+1&&!e.closest('.ix-stage,.figscroll,pre,.tablewrap-x')).slice(0,4).map(e=>e.tagName+'.'+(e.className.baseVal??e.className))}''')
            if over: bad.append(f'{w} ch{c}: wider than the column {over}')
            pg.screenshot(path=f'{os.environ.get('SHOTS','/tmp')}/shot-{c}-{w}-{scheme}.png')
            # use every interactive: each clickable thing once, each button, timeline ends
            r=pg.evaluate('''async (c)=>{const out=[];for(const f of document.querySelectorAll(`#ch${c} figure.ix`)){const say=()=>f.querySelector('.ix-say');const clicks=async()=>{const n=f.querySelectorAll('.ix-stage rect[data-act],.ix-stage circle[data-act],.ix-stage text[data-act]').length;for(let i=0;i<Math.min(n,14);i++){const q=f.querySelectorAll('.ix-stage rect[data-act],.ix-stage circle[data-act],.ix-stage text[data-act]');q[i*Math.max(1,Math.floor(n/14))%q.length]?.dispatchEvent(new MouseEvent('click',{bubbles:true}));if(say().querySelector('.bad'))out.push(f.dataset.sketch+': '+say().textContent)}return n};
              const n=await clicks();for(const b of f.querySelectorAll('.acts button')){b.click();if(say().querySelector('.bad'))out.push(f.dataset.sketch+' '+b.textContent+': '+say().textContent)}
              for(const s of f.querySelectorAll('select')){for(const o of [...s.options].map(o=>o.value)){s.value=o;s.dispatchEvent(new Event('change',{bubbles:true}));if(say().querySelector('.bad')||/NaN|undefined/.test(f.querySelector('.ix-stage').innerHTML))out.push(f.dataset.sketch+' '+o+': '+say().textContent)}}
              for(const s of f.querySelectorAll('.ix-ctl input[type=range]'))for(const v of [s.min,s.max]){s.value=v;s.dispatchEvent(new Event('input',{bubbles:true}));if(say().querySelector('.bad')||/NaN|undefined/.test(f.querySelector('.ix-stage').innerHTML))out.push(f.dataset.sketch+' '+v+': '+say().textContent)}
              for(const b of f.querySelectorAll('.tl .btn'))if(b.textContent!=='Play'){b.click();if(say().querySelector('.bad'))out.push(f.dataset.sketch+' timeline: '+say().textContent)}
              [...f.querySelectorAll('.ix-h button')].find(b=>b.textContent==='Reset').click()}return out}''',c)
            bad+= [f'{w} {x}' for x in r]
        if full or w==1440:
            links=pg.evaluate('document.querySelectorAll("a[data-sketch],[data-play]").length')
            for i in range(links):
                pg.evaluate('(i)=>document.querySelectorAll("a[data-sketch],[data-play]")[i].click()',i); pg.wait_for_timeout(60)
        bad+=[f'{w} {e}' for e in dict.fromkeys(errs)]; pg.close()
    b.close()
print('\n'.join(bad) or 'browser: 0 problems')
