// Builds artifact/index.html, the published page, from examples/NN-*.md, their SVG
// wireframes and the design doc's reading guide. Run: node scripts/02-build-artifact.mjs
// Needs pandoc (gfm → html). Importing 01-wireframes.mjs regenerates the SVGs first,
// so the page and the files never disagree.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STYLE_PAGE } from './01-wireframes.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EX = join(ROOT, 'examples');
const OUT = join(ROOT, 'artifact');
mkdirSync(OUT, { recursive: true });

const md2html = (md) => execFileSync('pandoc', ['-f', 'gfm', '-t', 'html', '--no-highlight', '--wrap=none'], { input: md }).toString();
const stripFront = (s) => s.startsWith('---\n') ? s.slice(s.indexOf('\n---\n', 4) + 5) : s;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inlineSvg(file, tag) {
  return readFileSync(join(EX, file), 'utf8')
    .replace(/<style>[\s\S]*?<\/style>\n?/, '')
    .replace(/id="(arra?)"/g, `id="$1-${tag}"`).replace(/url\(#(arra?)\)/g, `url(#$1-${tag})`)
    .replace(/^<svg /, '<svg focusable="false" ');
}

function polish(html, tag) {
  return html
    .replace(/<p><img src="([^"]+\.svg)" alt="([^"]*)" \/><\/p>/g, (_, f) => `<figure class="wfig">${inlineSvg(f, tag)}</figure>`)
    .replace(/<pre class="(\w+)"><code>/g, (_, lang) => `<div class="code"><button class="copy" type="button">Copy</button><pre><code class="language-${lang === 'sh' ? 'bash' : lang}">`)
    .replace(/<\/code><\/pre>/g, '</code></pre></div>')
    .replace(/<pre><code>/g, '<div class="code"><button class="copy" type="button">Copy</button><pre><code class="language-plaintext">')
    .replace(/<table>/g, '<div class="scroll"><table>').replace(/<\/table>/g, '</table></div>')
    .replace(/<h2 id="[^"]*">/g, '<h3>').replace(/<\/h2>/g, '</h3>');
}

// the examples
const files = readdirSync(EX).filter((f) => /^\d\d-.+\.md$/.test(f)).sort();
const examples = files.map((f) => {
  const src = stripFront(readFileSync(join(EX, f), 'utf8'));
  const title = src.match(/^# (.+)$/m)[1];
  const [, level, shows] = src.match(/^\*\*Level:\*\* (\w+) · \*\*Shows:\*\* (.+)$/m);
  const body = src.replace(/^# .+\n/m, '').replace(/^\*\*Level:\*\*.+\n/m, '');
  const n = f.slice(0, 2), id = 'ex-' + n;
  const short = title.replace(/^\d+\.\s*/, '');
  return { n, id, title: short, level, showsHtml: md2html(shows).replace(/^<p>|<\/p>\n?$/g, ''), html: polish(md2html(body), n) };
});

// the reading guide and the closing sections come from the design doc
const ddFile = readdirSync(join(ROOT, 'design-doc')).find((f) => f.startsWith('01-'));
const dd = stripFront(readFileSync(join(ROOT, 'design-doc', ddFile), 'utf8'));
const section = (name) => { const m = dd.match(new RegExp('## ' + name + '\\n([\\s\\S]*?)(?=\\n## |$)')); return m ? m[1] : ''; };
const guide = polish(md2html(section('How to read the examples')), 'g');
const closing = ['Where things run (summary of the examples)', 'Decisions the examples encode', 'Decided after the first review']
  .map((h) => `<h3>${esc(h.replace(/ \(.*\)$/, ''))}</h3>` + polish(md2html(section(h.replace(/[()]/g, (c) => '\\' + c))), 'c')).join('');

const levels = { basics: 'Basics', boards: 'Boards', handlers: 'Handlers', extending: 'Extending', agent: 'The agent', together: 'Together', later: 'Later' };
const nav = examples.map((e) => `<a href="#${e.id}">${+e.n}. ${esc(e.title.replace(/^Later: /, '').split(/[:(]/)[0].trim())}</a>`).join('');

const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tap API examples</title>
<meta name="claude:search" content="A long design document that specifies a JavaScript API for Tap, a local dashboard and event-bus app, entirely through nineteen worked examples. Each example has an explanation, code with copy buttons and an SVG wireframe, going from pushing one event to an agent-built board that compares two boots. Reads like an annotated API cookbook or a pattern guide.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=JetBrains+Mono:wght@400;600&family=Space+Grotesk:wght@500;600&display=swap" rel="stylesheet">
<style>
:root{color-scheme:light dark;--bg:light-dark(#dff1f7,#06222e);--paper:light-dark(#ffffff,#0b2c3a);--ink:light-dark(#06222e,#dff1f7);--muted:light-dark(#46636f,#9dbdc9);--accent:light-dark(#e0145f,#ff5c99);--line:light-dark(#b9d3dc,#24505f);--codebg:light-dark(#f4fafc,#082633);--kw:light-dark(#0a5a78,#8fd3ff);--str:light-dark(#a8235a,#ff9cc1);
--wf-paper:var(--paper);--wf-ink:var(--ink);--wf-muted:var(--muted);--wf-accent:light-dark(#ff2e7e,#ff5c99);--wf-tint:light-dark(#eef7fa,#123b4b);--wf-line:var(--line);--wf-ground:light-dark(#dff1f7,#0a2a38)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
html{scroll-padding-top:72px}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 Inter,system-ui,sans-serif;overflow-x:clip}
.band{padding-block:clamp(28px,4vw,56px);padding-left:max(5vw,16px,env(safe-area-inset-left,0px));padding-right:max(5vw,16px,env(safe-area-inset-right,0px))}
.wrap{max-width:1080px;margin-inline:auto}
h1,h2{font-family:'Space Grotesk',Inter,sans-serif;font-weight:600;line-height:1.05;margin:0}
h1{font-size:clamp(34px,5vw,52px)}h2{font-size:clamp(26px,3.4vw,36px)}
h3{font-family:'Space Grotesk',Inter,sans-serif;font-weight:600;font-size:20px;margin:28px 0 8px}
p,li{max-width:70ch}a{color:var(--accent)}
code{font:0.92em 'JetBrains Mono',ui-monospace,monospace;overflow-wrap:anywhere;font-variant-ligatures:none;font-feature-settings:'calt' 0,'liga' 0}
.hero{background:#06222e;color:#dff1f7}
.hero .wrap{display:grid;gap:28px;grid-template-columns:minmax(0,1fr)}
@media(min-width:960px){.hero .wrap{grid-template-columns:minmax(0,5fr) minmax(0,7fr);align-items:center}}
.hero p{font-size:17px;color:#b5d3dd}
.hero .lede{font-size:19px;color:#dff1f7}
.hero code,.hero .mark-r{color:#ff5c99}.hero .mark-b{color:#8fd3ff}
.hero figure{margin:0;border-radius:12px;overflow:hidden}
nav.toc{position:relative;background:var(--paper);border-bottom:1px solid var(--line)}
@media(min-width:900px){nav.toc{position:sticky;top:0;z-index:5}}
nav.toc .scroll{display:flex;gap:6px;padding:10px max(5vw,16px)}
nav.toc a{flex:none;text-decoration:none;color:var(--ink);font-size:14px;padding:8px 12px;border-radius:999px;border:1px solid var(--line);background:var(--bg)}
nav.toc a:hover,nav.toc a:focus-visible{border-color:var(--accent);color:var(--accent)}
.scroll{overflow-x:auto}
.guide{background:var(--paper)}
.ex:nth-of-type(odd){background:var(--bg)}.ex:nth-of-type(even){background:var(--paper)}
.ex header{display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 20px;align-items:baseline;margin-bottom:12px}
.ex .num{font:600 clamp(40px,6vw,64px)/1 'Space Grotesk',sans-serif;color:var(--accent);grid-row:span 2}
.ex .meta{font-size:15px;color:var(--muted)}
.ex .meta b{color:var(--ink);font-weight:600}
figure.wfig{margin:20px 0;max-width:900px}
svg.wf{display:block;width:100%;height:auto;border-radius:10px;border:1px solid var(--line)}
${STYLE_PAGE}
.code{position:relative;margin:14px 0;max-width:1080px}
.code pre{margin:0;padding:16px 18px;background:var(--codebg);border:1px solid var(--line);border-radius:10px;overflow-x:auto;font:13.5px/1.55 'JetBrains Mono',ui-monospace,monospace;tab-size:2}
.code pre code{font:inherit;overflow-wrap:normal;font-variant-ligatures:none;font-feature-settings:'calt' 0,'liga' 0}
.copy{position:absolute;top:8px;right:8px;min-height:32px;padding:4px 12px;font:600 13px Inter,sans-serif;color:var(--ink);background:var(--paper);border:1px solid var(--line);border-radius:8px;cursor:pointer}
.copy:hover,.copy:focus-visible{border-color:var(--accent);color:var(--accent);outline:none}
.hljs-keyword,.hljs-built_in,.hljs-literal{color:var(--kw);font-weight:600}.hljs-string,.hljs-template-string{color:var(--str)}
.hljs-number{color:var(--kw)}.hljs-comment{color:var(--muted);font-style:italic}.hljs-title{font-weight:600}
.hljs-comment.c-build{color:var(--kw);font-style:normal}.hljs-comment.c-run{color:var(--accent);font-style:normal}
table{border-collapse:collapse;width:100%;font-size:15px;background:var(--paper);border-radius:8px}
th,td{text-align:left;padding:8px 10px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-weight:600;background:light-dark(#eef7fa,#123b4b)}
.mark-b{color:var(--kw);font-weight:600}.mark-r{color:var(--accent);font-weight:600}
footer{background:#06222e;color:#dff1f7;font-size:14px}
footer code{color:#ff5c99}
@media(max-width:600px){table{font-size:13px}.code pre{font-size:12.5px}}
@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto!important}}
</style>
</head>
<body>
<header class="band hero">
  <div class="wrap">
    <div>
      <h1>Tap's JS API, by example</h1>
      <p class="lede">Agents push arbitrary JSON into one event log. Boards are programs over that log. The builder agent edits the same programs, or patches a live board by id.</p>
      <p>Nineteen examples, from <code>slop tap push</code> to an agent-built board that compares two boots. Read them in order; each adds one idea. Lambdas marked <span class="mark-b">⚙</span> run once at build time, and those marked <span class="mark-r">▶</span> run on live data.</p>
      <p>Step 1 is events + JSON. Typed tables made at runtime (SLOP3-051) appear only in the last example.</p>
    </div>
    <figure>${inlineSvg('00-overview.svg', '00')}</figure>
  </div>
</header>
<nav class="toc" aria-label="Examples"><div class="scroll">${nav}</div></nav>
<section class="band guide" id="reading"><div class="wrap"><h2>How to read the examples</h2>${guide}</div></section>
${examples.map((e) => `<section class="band ex" id="${e.id}"><div class="wrap">
<header><span class="num">${+e.n}</span><h2>${esc(e.title)}</h2><div class="meta"><b>${levels[e.level] || e.level}</b> · ${e.showsHtml}</div></header>
${e.html}</div></section>`).join('\n')}
<section class="band guide" id="summary"><div class="wrap"><h2>What the examples add up to</h2>${closing}</div></section>
<footer class="band"><div class="wrap"><p>Ticket SLOP3-052 in slop-computer: <code>examples/*.md</code> and their SVG wireframes are the source; <code>scripts/02-build-artifact.mjs</code> builds this page. Runtime tables are SLOP3-051.</p></div></footer>
<script src="https://cdnjs.cloudflare.com/ajax/libs/highlight.js/11.9.0/highlight.min.js"></script>
<script>
{
  if (window.hljs) {
    document.querySelectorAll('pre code').forEach((el) => { try { hljs.highlightElement(el); } catch (e) {} });
    document.querySelectorAll('.hljs-comment').forEach((c) => {
      const t = c.textContent;
      if (/^\\/\\/\\s*⚙/.test(t)) c.classList.add('c-build'); else if (/^\\/\\/\\s*▶/.test(t)) c.classList.add('c-run');
    });
  }
  document.addEventListener('click', async (ev) => {
    const b = ev.target.closest('.copy'); if (!b) return;
    const code = b.parentElement.querySelector('code');
    try { await navigator.clipboard.writeText(code.textContent); b.textContent = 'Copied'; }
    catch (e) { b.textContent = 'Copy blocked'; }
    setTimeout(() => { b.textContent = 'Copy'; }, 1600);
  });
}
</script>
</body>
</html>
`;
writeFileSync(join(OUT, 'index.html'), page);
console.log('wrote artifact/index.html: ' + examples.length + ' examples, ' + Math.round(page.length / 1024) + ' KiB');
