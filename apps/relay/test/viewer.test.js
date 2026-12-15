// SLOP3-047: the pieces of an interactive HTML export that can be checked
// without a browser. Run: node --test apps/relay/test/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../js/core.js');

const JS = path.join(__dirname, '..', 'js');
const read = f => fs.readFileSync(path.join(JS, f + '.js'), 'utf8');

test('embedJson: model output cannot close the data element', () => {
  const nasty = { md: '</script><script>alert(1)</script> <!-- x -->    </SCRIPT>' };
  const out = C.embedJson(nasty);
  assert.ok(!/<\/script/i.test(out), 'no </script');
  assert.ok(!out.includes('<!--'), 'no <!--');
  assert.ok(!out.includes(' ') && !out.includes(' '), 'no raw line separators');
  assert.deepEqual(JSON.parse(out), nasty, 'round-trips');
});

test('embedJs: a source cannot close its script element, and still parses', () => {
  const src = "const a = '</script>'; const r = /<!--/; const b = `</SCRIPT x>`;";
  const out = C.embedJs(src);
  assert.ok(!/<\/script/i.test(out) && !out.includes('<!--'));
  // same meaning: the strings are equal and the regex matches the same text
  const run = s => new Function(s + "; return [a, b, r.test('x<!--y'), r.test('<!-')];")();
  assert.deepEqual(run(out), run(src));
});

// The names an export's renderers use from the files it leaves out must all be
// defined by standins.js and viewer.js (design 6.2). Declarations are
// top-level only; a use is the name as an identifier, outside strings and
// comments.
const INCLUDED = ['ui', 'chat', 'views', 'images'];          // core.js is a UMD module: its names live under RelayCore
const LEFT_OUT = ['export', 'store', 'agent', 'tools', 'share', 'shareview', 'boot'];
const strip = s => s
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1 ')
  .replace(/'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"/g, '""')
  .replace(/`(?:\\.|[^`\\])*`/g, '""');
// top-level declarations, one per statement (viewer.js keeps to that), not
// counting code inside strings (tools.js carries the run_js worker as text)
const declared = s => new Set([...strip(s).matchAll(/^(?:async\s+)?(?:function\s*\*?\s*|const\s+|let\s+|var\s+|class\s+)([A-Za-z_$][\w$]*)/gm)].map(m => m[1]));
const localNames = s => new Set([...s.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)|function\s+[\w$]*\s*\(([^)]*)\)|\(([^()]*)\)\s*=>|([A-Za-z_$][\w$]*)\s*=>/g)]
  .flatMap(m => [m[1], ...(m[2] || '').split(','), ...(m[3] || '').split(','), m[4]]).map(x => String(x || '').replace(/=.*$/, '').replace(/[{}\[\].\s]/g, '')).filter(Boolean));

// Every name `included` uses from the `left` files is declared by `stand`.
function uncovered(includedSrc, ownFiles, left, stand) {
  const included = Object.fromEntries(Object.entries(includedSrc).map(([f, s]) => [f, strip(s)]));
  const ownDecl = new Set(Object.values(includedSrc).flatMap(s => [...declared(s)]));
  const standDecl = new Set(stand.flatMap(f => [...declared(read(f))]));
  const missing = [];
  for (const f of left) {
    for (const name of declared(read(f))) {
      if (ownDecl.has(name) || standDecl.has(name)) continue;
      const re = new RegExp('(?<![\\w$.])' + name.replace(/\$/g, '\\$') + '(?![\\w$])');
      const users = Object.keys(included).filter(g => re.test(included[g]) && !localNames(included[g]).has(name));
      if (users.length) missing.push(name + ' (declared in ' + f + '.js, used by ' + users.join(', ') + ')');
    }
  }
  return missing;
}

test('standins.js and viewer.js stand in for every left-out name the renderers use', () => {
  const missing = uncovered(Object.fromEntries(INCLUDED.map(f => [f, read(f)])), INCLUDED, LEFT_OUT, ['standins', 'viewer']);
  assert.deepEqual(missing, [], 'standins.js or viewer.js must define: ' + missing.join('; '));
});

// relay-share (SLOP3-049) runs the renderers, export.js and shareview.js
// with its own boot.js and standins.js, without store, agent, tools, share or
// Relay's boot.
test('standins.js stands in for every name relay-share\'s page uses', () => {
  const own = path.join(__dirname, '..', '..', 'relay-share', 'boot.js');
  const src = Object.fromEntries(['ui', 'chat', 'views', 'images', 'docs', 'export', 'shareview'].map(f => [f, read(f)]));
  src['relay-share/boot'] = fs.readFileSync(own, 'utf8');
  const missing = uncovered(src, Object.keys(src), ['store', 'agent', 'tools', 'share', 'boot'], ['standins']);
  assert.deepEqual(missing, [], 'standins.js must define: ' + missing.join('; '));
  // and it declares nothing those files declare: classic scripts share one scope
  const dup = [...declared(read('standins'))].filter(n => Object.values(src).some(s => declared(s).has(n)));
  assert.deepEqual(dup, [], 'declared twice: ' + dup.join(', '));
});

test('the exported file ships exactly these sources, in the app\'s order', () => {
  const exp = read('export');
  const files = JSON.parse(/const VIEWER_FILES = (\[[^\]]*\])/.exec(exp)[1].replace(/'/g, '"'));
  assert.deepEqual(files, ['js/core.js', 'js/ui.js', 'js/chat.js', 'js/views.js', 'js/images.js', 'js/standins.js', 'js/viewer.js']);
  const index = fs.readFileSync(path.join(JS, '..', 'index.html'), 'utf8');
  const order = [...index.matchAll(/<script src="(js\/\w+\.js)"/g)].map(m => m[1]);
  const shipped = files.filter(f => f !== 'js/viewer.js' && f !== 'js/standins.js');
  assert.deepEqual(order.filter(f => shipped.includes(f)), shipped, 'same relative order as index.html');
});
