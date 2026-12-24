"""The PDF's last steps, on what Chromium rendered from the print document.

  python3 stamp.py pages <pdf> <manifest.json>              -> JSON: each heading's page index and position
  python3 stamp.py stamp <pdf> <manifest.json> <pages.json> <out.pdf>

`pages` matches Chromium's outline (every h1-h6, in order) against the manifest's headings.
`stamp` draws a running head on every page but the openers (title on the left page, chapter on the right, with
the folio on the outside), a centred folio on each chapter's first page, sets page labels (roman before the first
chapter, arabic from it) and replaces Chromium's flat outline by one nested chapter > section.
Needs: pip install pypdf reportlab
"""
import io, json, re, sys
from pypdf import PdfReader, PdfWriter
from pypdf.generic import Fit, NameObject
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

# The font of the running heads: the body font's TrueType file, if you have it; Helvetica otherwise.
try:
    pdfmetrics.registerFont(TTFont('Sans', '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'))
    pdfmetrics.registerFont(TTFont('Sans-Bold', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'))
    SANS, BOLD = 'Sans', 'Sans-Bold'
except Exception:
    SANS, BOLD = 'Helvetica', 'Helvetica-Bold'

W, H = 612.0, 792.0                      # US Letter in points; match @page in print-css.mjs
LEFT, RIGHT = 0.88 * 72, W - 0.88 * 72   # the text block's edges
HEAD_Y, FOOT_Y = H - 0.56 * 72, 0.42 * 72
norm = lambda s: re.sub(r'[\W_]+', '', s).lower()


def pages(pdf, manifest_path):
    reader, manifest = PdfReader(pdf), json.load(open(manifest_path))
    flat = []
    def walk(items):
        for x in items:
            if isinstance(x, list):
                walk(x)
            else:
                flat.append((norm(x.title), reader.get_destination_page_number(x), float(x.get('/Top') or H)))
    walk(reader.outline)
    k, at = 0, {}
    for m in manifest['items']:
        want = norm(m.get('match', m['title']))
        while k < len(flat) and flat[k][0] != want:
            k += 1
        if k == len(flat):
            sys.exit(f'no heading in the PDF for {m["id"]}: {m["title"]}')
        at[m['id']] = {'page': flat[k][1], 'top': flat[k][2]}
        k += 1
    first = next(m['id'] for m in manifest['items'] if m['kind'] == 'chapter')
    json.dump({'count': len(reader.pages), 'firstChapter': first, 'at': at}, sys.stdout)


def roman(n):
    out = ''
    for v, s in ((10, 'x'), (9, 'ix'), (5, 'v'), (4, 'iv'), (1, 'i')):
        while n >= v:
            out, n = out + s, n - v
    return out


def stamp(pdf, manifest_path, pages_path, out_path):
    manifest, info = json.load(open(manifest_path)), json.load(open(pages_path))
    items, at = manifest['items'], info['at']
    start = at[info['firstChapter']]['page']
    folio = lambda i: roman(i + 1) if i < start else str(i - start + 1)
    heads = sorted((at[m['id']]['page'], m) for m in items if m['kind'] != 'section')
    openers = {p for p, _ in heads}
    writer = PdfWriter(clone_from=PdfReader(pdf))
    for i, page in enumerate(writer.pages):
        buf = io.BytesIO()
        c = canvas.Canvas(buf, pagesize=(W, H))
        c.setFillColorRGB(0.36, 0.36, 0.36)
        if i == 0:
            pass                                                  # the title page
        elif i in openers:                                        # a chapter's first page: folio below
            c.setFont(SANS, 8.5)
            c.drawCentredString(W / 2, FOOT_Y, folio(i))
        else:
            head = [m for p, m in heads if p <= i][-1]['head']
            left_page = (i - start + 1) % 2 == 0 if i >= start else (i + 1) % 2 == 0
            text, f = (manifest['title'] if left_page and i >= start else head), folio(i)
            gap = pdfmetrics.stringWidth(f, BOLD, 8.5) + 12
            c.setStrokeColorRGB(0.8, 0.8, 0.8); c.setLineWidth(0.4); c.line(LEFT, HEAD_Y - 6, RIGHT, HEAD_Y - 6)
            c.setFont(SANS, 8.5)
            if left_page:
                c.drawString(LEFT + gap, HEAD_Y, text)
                c.setFont(BOLD, 8.5); c.setFillColorRGB(0.07, 0.07, 0.07); c.drawString(LEFT, HEAD_Y, f)
            else:
                c.drawRightString(RIGHT - gap, HEAD_Y, text)
                c.setFont(BOLD, 8.5); c.setFillColorRGB(0.07, 0.07, 0.07); c.drawRightString(RIGHT, HEAD_Y, f)
        c.showPage()                                              # an empty overlay still needs its page
        c.save()
        buf.seek(0)
        page.merge_page(PdfReader(buf).pages[0])
    writer.set_page_label(0, start - 1, style='/r', start=1)
    writer.set_page_label(start, len(writer.pages) - 1, style='/D', start=1)
    if '/Outlines' in writer._root_object:
        del writer._root_object['/Outlines']
    parents = {}
    for m in items:
        p = at[m['id']]
        parents[m['id']] = writer.add_outline_item(m['title'], p['page'], parent=parents.get(m.get('parent')),
                                                   fit=Fit.xyz(left=0, top=p['top'], zoom=None))
    writer._root_object[NameObject('/PageMode')] = NameObject('/UseOutlines')
    writer.add_metadata({'/Title': manifest['title'], '/Subject': f"{manifest['subtitle']}. Printed edition, built {manifest['built']}"})
    with open(out_path, 'wb') as f:
        writer.write(f)


if __name__ == '__main__':
    {'pages': pages, 'stamp': stamp}[sys.argv[1]](*sys.argv[2:])
