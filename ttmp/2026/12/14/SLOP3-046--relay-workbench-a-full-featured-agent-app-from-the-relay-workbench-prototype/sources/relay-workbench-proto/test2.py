import base64, os, time
from playwright.sync_api import sync_playwright

URL = 'file:///home/claude/proto/index.html'
OUT = '/home/claude/proto/shots/'
EXP = '/home/claude/proto/exports/'
JSPDF = '/home/claude/vendor/node_modules/jspdf/dist/jspdf.umd.min.js'
os.makedirs(EXP, exist_ok=True)
errors = []
FAKE = """
window.__saved = [];
window.claude = { use: async n => n === 'downloads' ? { save: async ({ filename, data }) => {
  let b64;
  if (typeof data === 'string') b64 = btoa(unescape(encodeURIComponent(data)));
  else { const u = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); b64 = btoa(s); }
  window.__saved.push({ filename, b64 }); return { status: 'saved' };
} } : null };
"""

def idle(page, t=25):
    end = time.time() + t
    while time.time() < end:
        if page.inner_text('#stt') == 'idle': return
        page.wait_for_timeout(100)
    print('TIMEOUT')

def run(page, sid, steps=()):
    page.click('.sbtop .btn.pri'); page.wait_for_timeout(120)
    page.keyboard.type('/' + sid); page.wait_for_timeout(60); page.keyboard.press('Enter')
    for sel in steps:
        page.wait_for_selector(sel, timeout=8000); page.click(sel)
    idle(page)
    page.wait_for_timeout(200)

def export(page, tab_text, label):
    tab = page.locator('.tab', has_text=tab_text).first
    tab.click(button='right'); page.wait_for_timeout(80)
    page.locator('.menu button', has_text=label).first.click()
    page.wait_for_timeout(1500)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    page = b.new_page(viewport={'width': 1440, 'height': 900})
    page.add_init_script(FAKE)
    page.route('**/jspdf.umd.min.js', lambda r: r.fulfill(path=JSPDF, content_type='application/javascript'))
    page.on('console', lambda m: m.type == 'error' and errors.append(m.text))
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URL); page.wait_for_timeout(1000)
    page.click('#spd button:has-text("Max")')
    run(page, 'vision')
    page.screenshot(path=OUT + '20-vision.png')
    run(page, 'imgedit')
    page.screenshot(path=OUT + '21-imgedit.png')
    run(page, 'screenshot'); run(page, 'plot')
    page.screenshot(path=OUT + '22-plot.png')
    run(page, 'imagegen')
    page.locator('.msg.agent .row .btn', has_text='Variations of 2').first.click(); idle(page); page.wait_for_timeout(200)
    page.screenshot(path=OUT + '23-imagegen.png')
    # upload a real file, then ask to invert it
    page.click('.sbtop .btn.pri'); page.wait_for_timeout(120)
    page.set_input_files('.comp input[type=file]', OUT + '01-boot.png'); page.wait_for_timeout(500)
    page.screenshot(path=OUT + '24-attached.png')
    page.keyboard.type('describe this'); page.keyboard.press('Enter'); idle(page)
    page.set_input_files('.comp input[type=file]', OUT + '01-boot.png'); page.wait_for_timeout(400)
    page.keyboard.type('invert it and make it smaller'); page.keyboard.press('Enter'); idle(page); page.wait_for_timeout(300)
    page.screenshot(path=OUT + '25-upload-edit.png')
    # quick look, then open in tile
    page.locator('.in-tool .thb').last.click(); page.wait_for_timeout(200)
    page.screenshot(path=OUT + '26-quicklook.png')
    page.click('.lbx .btn.pri'); page.wait_for_timeout(500)
    page.screenshot(path=OUT + '27-image-tile.png')
    # drag a thumbnail onto the composer of the focused chat
    thumb = page.locator('.in-tool .thb').first; thumb.scroll_into_view_if_needed()
    tb = thumb.bounding_box(); comp = page.locator('.comp').first.bounding_box()
    page.mouse.move(tb['x'] + 20, tb['y'] + 20); page.mouse.down(); page.mouse.move(tb['x'] + 60, tb['y'] + 60, steps=4)
    page.mouse.move(comp['x'] + 100, comp['y'] + 30, steps=8); page.wait_for_timeout(100); page.mouse.up(); page.wait_for_timeout(300)
    print('chips after drag:', page.locator('.chip').count())
    # artifact + doc for exports
    run(page, 'artifact'); run(page, 'doc'); run(page, 'widgets')
    # exports via right-click on tabs
    export(page, 'Inline widgets', 'PDF')
    export(page, 'Inline widgets', 'HTML')
    export(page, 'Inline widgets', 'Markdown')
    export(page, 'Offline mode spec', 'PDF')
    export(page, 'Offline mode spec', 'SVG')
    export(page, 'Mortgage calculator', 'HTML')
    export(page, 'Mortgage calculator', 'SVG')
    export(page, 'Mortgage calculator', 'PDF')
    # chart widget in a tile
    page.locator('.wg .grip', has_text='tile').nth(1).click(); page.wait_for_timeout(400)
    export(page, 'Revenue and cost by month', 'SVG')
    export(page, 'Revenue and cost by month', 'PNG')
    export(page, 'Revenue and cost by month', 'PDF')
    export(page, 'Events', 'CSV')
    page.locator('.tab', has_text='Inline widgets').first.click(button='right'); page.wait_for_timeout(100)
    page.screenshot(path=OUT + '28-tabmenu.png'); page.keyboard.press('Escape'); page.mouse.click(700, 450)
    saved = page.evaluate('window.__saved')
    for f in saved:
        open(EXP + f['filename'], 'wb').write(base64.b64decode(f['b64']))
    print('saved:', [(f['filename'], len(base64.b64decode(f['b64']))) for f in saved])
    # fallback dialog without downloads
    pg2 = b.new_page(viewport={'width': 1200, 'height': 800})
    pg2.goto(URL); pg2.wait_for_timeout(1500)
    pg2.locator('.tab', has_text='Inline widgets').first.click(button='right'); pg2.wait_for_timeout(100)
    pg2.locator('.menu button', has_text='Markdown').first.click(); pg2.wait_for_timeout(3500)
    pg2.screenshot(path=OUT + '29-fallback.png')
    b.close()
print('errors:', len(errors))
for e in errors[:20]: print(' ', e)
