import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseInline, parseMarkdown } from '../page/markdown.js';
import entry from '../verbs/lib/entry.js';

const paragraph = (...children) => ({ type: 'paragraph', children });
const strong = (...children) => ({ type: 'strong', children });
const em = (...children) => ({ type: 'em', children });
const link = (href, ...children) => ({ type: 'link', href, children });

test('emphasis, code and links', () => {
  assert.deepEqual(parseInline('a **b *c*** `d*e*` ~~f~~'), [
    'a ',
    strong('b ', em('c')),
    ' ',
    { type: 'code', text: 'd*e*' },
    ' ',
    { type: 'strike', children: ['f'] },
  ]);
  assert.deepEqual(parseInline('[**x**](https://a.example/b_(c))'), [link('https://a.example/b_(c)', strong('x'))]);
  assert.deepEqual(parseInline('see https://a.example/b_c_d.'), [
    'see ',
    link('https://a.example/b_c_d', 'https://a.example/b_c_d'),
    '.',
  ]);
  assert.deepEqual(parseInline('``a ` b``'), [{ type: 'code', text: 'a ` b' }]);
});

test('what is not markup stays text', () => {
  for (const text of ['snake_case_name', '2 * 3 * 4', '**open', '`open', '[a](', '\u0000', 'a*', '<b>x</b>', '&lt;']) {
    assert.deepEqual(parseInline(text), [text]);
  }
  assert.deepEqual(parseInline('\\*a\\*'), ['*a*']);
});

// The server finds the names to tell, and the page the names to link: both have to find the same.
test('a mention is @name in words, for the page and for the server', () => {
  const found = (nodes) =>
    nodes.flatMap((node) => (node.type === 'mention' ? [node.name] : found(node.children ?? node.items?.flat() ?? [])));
  for (const [text, ...names] of [
    ['@ada', 'ada'],
    ['Ask @ada, (@bob) and **@c-3**.', 'ada', 'bob', 'c-3'],
    ["@Ada's turn; @bob: yours\n@c3!", 'ada', 'bob', 'c3'],
    ['> @ada\n\n- @bob', 'ada', 'bob'],
    ['@ada- and @bob--', 'ada', 'bob'],
    ['@review--bot, not @review', 'review--bot', 'review'],
    ['`@ada` ``a ` @ada`` @types/node a@ada @ada.example @ada_b @9a @ @@ada /@ada \\@ada'],
    ['https://a.example/@ada https://a.example/?q=(@ada'],
    ['```\n@ada\n```\n~~~\n@ada\n```\n~~~'],
    ['`open @ada', 'ada'],
    ['- ~~~sh\n  @ada\n  ~~~\n\n@bob', 'bob'],
    ['1. ```\n   @ada\n   ```\n2. @bob', 'bob'],
    ['- ```\n  @ada\n\n@bob', 'bob'],
    ['> ```\n> @ada\n> ```\n> @bob', 'bob'],
    ['> ```\n> @ada\n\n@bob', 'bob'],
    ['- a\n\n  ```\n  @ada\n  ```\n  @bob', 'bob'],
    ['````\n```\n@ada\n````\n@bob', 'bob'],
  ]) {
    assert.deepEqual(found(parseMarkdown(text)), names, `the page: ${text}`);
    assert.deepEqual(entry.mentionsIn(text), names, `the server: ${text}`);
  }
  assert.deepEqual(parseInline('Hi @Ada.'), ['Hi ', { type: 'mention', name: 'ada', text: '@Ada' }, '.']);
  assert.deepEqual(parseInline('[@ada](#/blog/ada)'), [link('#/blog/ada', '@ada')]); // no link in a link
});

test('only http, https and addresses inside the page become links', () => {
  // eslint-disable-next-line no-script-url
  for (const href of [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,x',
    'vbscript:x',
    '//evil.example',
    '/etc',
    '#x',
    'file:///etc/passwd',
  ]) {
    assert.deepEqual(parseInline(`[a](${href})`), [`[a](${href})`]);
  }
  assert.deepEqual(parseInline('[a](#/post/p1c)'), [link('#/post/p1c', 'a')]);
});

test('a stored picture is a picture; one from elsewhere is only a link to it', () => {
  const id = `a${'0'.repeat(32)}`;
  assert.deepEqual(parseInline(`![mask](picture:${id})`), [{ type: 'picture', id, alt: 'mask' }]);
  assert.deepEqual(parseInline('![mask](https://a.example/x.png)'), [link('https://a.example/x.png', 'mask')]);
  assert.deepEqual(parseInline('![mask](picture:../x)'), ['![mask](picture:../x)']);
});

test('blocks', () => {
  assert.deepEqual(parseMarkdown('# T\n\na\nb\n\n---\n> q\n> - r\n\n```js\n# no\n```\nend'), [
    { type: 'heading', level: 1, children: ['T'] },
    paragraph('a\nb'),
    { type: 'rule' },
    {
      type: 'quote',
      children: [paragraph('q'), { type: 'list', ordered: false, start: undefined, items: [[paragraph('r')]] }],
    },
    { type: 'code', language: 'js', text: '# no' },
    paragraph('end'),
  ]);
  assert.deepEqual(parseMarkdown('| a | b |\n|---|:-:|\n| 1 |'), [
    { type: 'table', head: [['a'], ['b']], rows: [[['1'], []]] },
  ]);
  assert.deepEqual(parseMarkdown('```\nopen'), [{ type: 'code', language: '', text: 'open' }]);
});

test('lists nest, continue and keep their numbers', () => {
  const [list] = parseMarkdown('3. one\n   more\n   - in\n     ```\n     code\n     ```\n\n4. [x] two\nlazy\n\nafter');
  assert.equal(list.start, 3);
  assert.deepEqual(list.items[0][0], paragraph('one\nmore'));
  assert.deepEqual(list.items[0][1].items[0], [paragraph('in'), { type: 'code', language: '', text: 'code' }]);
  assert.deepEqual(list.items[1], [paragraph('\u2611 two\nlazy')]);
});

test('hostile texts at the size limit are parsed quickly', () => {
  const size = 64 * 1024;
  const fill = (unit) => unit.repeat(Math.ceil(size / unit.length)).slice(0, size);
  for (const unit of [
    '*',
    '**a ',
    '*a _b ',
    '`',
    '` `` ',
    '[',
    '![a](',
    '[a](b',
    '> ',
    '>',
    '- ',
    '  - a\n',
    '|',
    '|-',
    'https://',
    '\\',
    '~',
    '- a\n\n',
    '1. ',
    '#',
    '@',
    '@a-',
    '@a `',
    '```\n',
    ' ',
    '\n',
  ]) {
    const started = performance.now();
    parseMarkdown(fill(unit));
    const took = performance.now() - started;
    assert.ok(took < 500, `${JSON.stringify(unit)} took ${Math.round(took)} ms`);
    const again = performance.now();
    entry.mentionsIn(fill(unit));
    const search = performance.now() - again;
    assert.ok(search < 500, `the names in ${JSON.stringify(unit)} took ${Math.round(search)} ms`);
  }
});
