from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    page = browser.new_page(viewport={'width': 1360, 'height': 940}, offline=True)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: errors.append(r.url) if not r.url.startswith('file:') else None)
    page.goto(Path('os/glass/dist/glass.html').resolve().as_uri())
    page.wait_for_selector('.request')
    def button(name):
        page.get_by_role('button', name=name, exact=True).click()
    def result():
        return page.locator('.result b').inner_text()
    assert result() == '210'
    button('Next request')
    assert page.locator('h1').inner_text() == 'os.ask(1)'
    button('Replay from #02')
    assert result() == '210'
    page.get_by_role('spinbutton').fill('25')
    button('Fork & resume')
    assert result() == '225'
    button('Return to recording')
    assert result() == '210'
    page.locator('select').select_option('1')
    page.get_by_role('slider').press('ArrowRight')
    button('Next request')
    assert '0x00000100' in page.locator('.bytes').first.inner_text()
    assert 'read @ 32' in page.locator('aside').inner_text()
    page.screenshot(path='/tmp/glass-wc.png')
    button('Previous request')
    button('Fork at EOF')
    assert 'Request 3 differs' in page.get_by_role('alert').inner_text()
    assert page.locator('h1').inner_text() == 'os.close(3)'
    assert 'read @ 0' in page.locator('aside').inner_text()
    page.screenshot(path='/tmp/glass-eof.png')
    button('Return to recording')
    page.get_by_role('slider').press('End')
    assert '12 244' in page.locator('.console').inner_text()
    page.set_viewport_size({'width': 390, 'height': 844})
    page.get_by_role('slider').press('Home')
    page.screenshot(path='/tmp/glass-mobile.png', full_page=True)
    assert page.evaluate('document.body.scrollWidth <= window.innerWidth')
    assert not errors, errors
    print('Offline tree replay, fork 210 -> 225, restore, wc cursor, changed bytes, EOF divergence, final output and mobile width passed.')
    browser.close()
