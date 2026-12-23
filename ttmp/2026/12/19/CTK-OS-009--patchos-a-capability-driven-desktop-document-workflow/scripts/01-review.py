"""Run from the linked repository root after npm run workstation -w os/pulse."""
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    page = b.new_page(viewport={'width': 1520, 'height': 980}, offline=True)
    page.set_default_timeout(10000)
    page.goto(Path('os/pulse/workstation/dist/patchos.html').resolve().as_uri())
    def launch(name):
        page.locator('.launcher').get_by_role('button', name=name, exact=True).click()
        page.wait_for_timeout(400)
        if page.get_by_text('Allow and launch',exact=True).count():
            page.get_by_text('Allow and launch',exact=True).click()
        page.locator('.window[aria-label="'+name+'"]').wait_for()
    launch('Proof')
    page.get_by_text('Ask the writer', exact=False).wait_for()
    launch('Draft')
    for name,x in [('Draft',245),('Proof',858)]:
        rect=page.locator('.window[aria-label="'+name+'"] .title').bounding_box()
        page.mouse.move(rect['x']+120,rect['y']+15)
        page.mouse.down()
        page.mouse.move(x+120,166,steps=6)
        page.mouse.up()
    def click(s):
        page.get_by_role('button',name=s,exact=True).click()
    def saw(s):
        page.get_by_text(s,exact=False).first.wait_for()
        print(s)
    def share():
        click('Find readers')
        page.locator('.window button').filter(has_text='Share with').first.click()
        saw('Shared with reader')
    click('Save revision')
    saw('Saved revision 1')
    share()
    click('Refresh draft')
    saw('Revision 1 · 2 words')
    page.locator('textarea').fill('one two three')
    click('Save revision')
    saw('Saved revision 2')
    click('Refresh draft')
    saw('Revision 2 · 3 words')
    assert page.locator('.window[data-engine]').count() == 2
    click('Revoke all')
    saw('Access revoked')
    page.locator('textarea').fill('one two three four')
    click('Save revision')
    saw('Saved revision 3')
    click('Refresh draft')
    saw('No active share')
    assert page.locator('.window[aria-label="Proof"] pre').inner_text()==''
    share()
    click('Refresh draft')
    saw('Revision 3 · 4 words')
    b.close()
