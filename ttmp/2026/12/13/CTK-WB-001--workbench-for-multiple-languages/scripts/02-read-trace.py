"""Read a task/js-rv32 job log on stdin and write the captured Twice walkthrough to stdout."""
import difflib
import html
import json
import re
import sys

data = json.loads(next(line[6:] for line in sys.stdin if line.startswith("TRACE ")))
steps = data["steps"]
escape = html.escape
print("""<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>Twice · JavaScript to RV32</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#162a34;background:#f6f7f6;font:16px/1.5 system-ui}
main{max-width:1120px;margin:auto;padding:24px;display:grid;grid-template-columns:240px minmax(0,1fr);gap:32px}
nav{position:sticky;top:18px;align-self:start;max-height:95vh;overflow:auto}
a{color:#126762}nav a{display:block;text-decoration:none;font:14px/1.8 monospace;padding:2px 10px;border-radius:5px}
a:hover,a:focus{background:#dbeee9}h1{line-height:1.2;letter-spacing:-.035em}h2{font-size:19px;margin:0 0 10px}
small{font-weight:650;letter-spacing:.06em;color:#57737c}section{scroll-margin-top:18px;margin:16px 0 26px;background:white;border:1px solid #d9e2e2;border-radius:12px;padding:18px}
section:target{border-color:#0b8575;box-shadow:0 0 0 2px #bbe4db}
pre{background:#132631;color:#e2edf0;overflow:auto;padding:14px;border-radius:7px;font:14px/1.55 monospace;tab-size:6;margin:0}
mark{background:#ffe29a;padding:1px 2px;border-radius:3px}summary{cursor:pointer;color:#126762;margin:10px 0 0}
del,ins{text-decoration:none}del{color:#ffa9a9}ins{color:#9ff3c1}
@media(max-width:760px){main{display:block;padding:12px}nav{position:static;max-height:none}nav a{display:inline-block}pre{font-size:12px}}
</style><main><nav><small>CAPTURED TRACE · 39f7e27</small>""")
for i,s in enumerate(steps,1):
    print(f'<a href="#s{i}">{i:02d}  {escape(s["group"])} · {escape(s["title"])}</a>')
print(f"""</nav><article><small>COMPILER WORKBENCH &nbsp; / &nbsp; JS → RV32IMFC</small>
<h1>Follow <code>x + x</code> to RISC-V</h1>
<p>The Twice example, profiled with <code>twice(21)</code>. Follow the gold highlights from bytecode offset 5 into <code>{escape(data["body"])}</code> and finally symbol <code>f{data["index"]}</code>.</p>
<p>The compiler uses floating-point addition here. The RV32 backend implements double precision with helper calls. Look for <code>__floatsidf</code> and <code>__adddf3</code> in the <a href="#s{len(steps)}">assembly</a>.</p>
<p>Read-only capture · {data["functions"]} emitted functions including the runtime · {data["bytes"]:,} bytes in the whole image. The image was assembled without executing it. Only changed snapshots for the selected body appear below.</p>""")
prev = None
pattern = r'x \+ x|\bAdd r0, \[0\]|\badd %a0, %a0|float64_add|f64\.add|__adddf3'
for i,step in enumerate(steps,1):
    text = step['text'].rstrip()
    code = re.sub(pattern, lambda match:'<mark>'+match[0]+'</mark>', escape(text))
    print(f'<section id="s{i}"><h2>{i:02d} &nbsp; {escape(step["group"])} · {escape(step["title"])}</h2><pre>{code}</pre>')
    if prev and step['group'] == prev['group']:
        print('<details><summary>Compare with previous snapshot</summary><pre>')
        for line in difflib.unified_diff(prev['text'].splitlines(),text.splitlines(),lineterm=''):
            tag = {'+':'ins','-':'del'}.get(line[:1],'span')
            print(f'<{tag}>{escape(line)}</{tag}>')
        print('</pre></details>')
    print('</section>')
    prev = step
print('</article></main></html>')
