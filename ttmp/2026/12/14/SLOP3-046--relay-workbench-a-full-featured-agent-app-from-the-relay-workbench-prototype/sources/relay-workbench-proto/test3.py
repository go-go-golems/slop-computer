from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1000, 'height': 900})
    for f, out in [('inline-widgets.html', '30-export-html.png'), ('mortgage-calculator-v1.svg', '31-export-svg.png'), ('offline-mode-spec.svg', '32-doc-svg.png')]:
        pg.goto('file:///home/claude/proto/exports/' + f); pg.wait_for_timeout(500); pg.screenshot(path='/home/claude/proto/shots/' + out)
    b.close()
