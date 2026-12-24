import os; ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import os,http.server,threading,functools,sys
import fcntl; _lock=open('/tmp/browser.lock','w'); fcntl.flock(_lock,fcntl.LOCK_EX)      # one browser at a time: memory is shared by all authors
from playwright.sync_api import sync_playwright
root=sys.argv[1] if len(sys.argv)>1 else os.path.abspath(os.environ.get('OUT',os.path.join(ROOT,'dist')))
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_GET(s):
        if s.path=='/favicon.ico': s.send_response(204); s.end_headers(); return
        if s.path.startswith('/frame'):
            q=s.path.split('?')[1]; sb='allow-scripts allow-forms' + (' allow-same-origin' if 'same' in q else '')
            h='#ch1' if 'hash' in q else ''
            b=f'<body style="margin:0"><iframe id=f sandbox="{sb}" src="/index.html{h}" style="border:0;width:100vw;height:100vh"></iframe>'.encode(); s.send_response(200); s.send_header('content-type','text/html'); s.end_headers(); s.wfile.write(b); return
        super().do_GET()
srv=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Q,directory=root)); threading.Thread(target=srv.serve_forever,daemon=True).start(); base=f'http://127.0.0.1:{srv.server_port}'
# stubs of the host's hot-reload hook: absent, answers, answers with nothing, never answers, answers late
HOT={'none':'','ready':"window.claude={use:()=>Promise.reject(),hot:{data:{},snapshot(){},ready(f){setTimeout(()=>f({}),0)}}}",'null':"window.claude={use:()=>Promise.reject(),hot:{data:null,snapshot(){},ready(f){setTimeout(()=>f(null),0)}}}",'never':"window.claude={use:()=>Promise.reject(),hot:{data:{},snapshot(){},ready(f){}}}",'throws':"window.claude={use:()=>Promise.reject(),hot:{data:{},snapshot(){throw new Error('host says no')},ready(f){setTimeout(()=>f({}),0)}}}",'syncuse':"window.claude={use(){throw new Error('no capability')},hot:{data:{},snapshot(){},ready(f){setTimeout(()=>f({}),0)}}}"}
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for hot,js in HOT.items():
        for frame in ('same','opaque'):
            for size in ((920,1010),(1440,900)):
                pg=b.new_page(viewport={'width':size[0],'height':size[1]}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:120])); pg.on('console',lambda m:errs.append('console '+m.text[:120]) if m.type=='error' else None)
                if js: pg.add_init_script(js)
                pg.goto(f'{base}/frame?{frame}'); pg.wait_for_timeout(1100 if hot in ('never',) else 500); f=pg.frames[1]
                r=f.evaluate("()=>{const b=document.querySelector('#bench'),s=getComputedStyle(b).display!=='none';return {pane:s?'open':'closed',tabs:b.querySelectorAll('.ptabs button, .ptabs select').length,rail:document.querySelectorAll('#rail *').length,title:document.querySelector('.ptitle').textContent.slice(0,14)}}")
                bad = r['pane']=='open' and (r['tabs']==0 or size[0]<1181)
                bad = bad or errs or not r['title'].startswith('1'); print('BAD ' if bad else 'ok  ',hot,frame,size[0],r,errs[:2]); 
                if hot=='ready' and size[0]==920 and frame=='opaque': pg.screenshot(path='/tmp/open.png')
                pg.close()
    # opened wide, then narrowed (the chat opens beside the page)
    pg=b.new_page(viewport={'width':1440,'height':1010}); pg.goto(f'{base}/frame?same'); pg.wait_for_timeout(400); pg.set_viewport_size({'width':920,'height':1010}); pg.wait_for_timeout(400); print('wide then narrow',pg.frames[1].evaluate("()=>getComputedStyle(document.querySelector('#bench')).display+' '+document.querySelectorAll('#bench .ptabs button').length")); pg.screenshot(path='/tmp/open2.png')
    b.close()
