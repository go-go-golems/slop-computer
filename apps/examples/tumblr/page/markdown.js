// Markdown to a tree of plain objects. No HTML is produced or passed through: page/dom.js builds elements from the
// tree and puts every string in with textContent, so markup inside a post stays text. Unclosed or unknown syntax is
// text too. Every search is bounded, because a post may be written to be slow.

const MAX_DEPTH = 6;
const LIST_ITEM = /^( *)([-*+]|\d{1,9}[.)])(?: +|$)/;
const FENCE = /^ {0,3}(`{3,}|~{3,}) *([\w+#.-]*)/;
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const LINK = /!?\[((?:[^[\]\\\n]|\\.){0,500})\]\(([^\s()<>]{1,2000}(?:\([^\s()<>]{0,200}\)[^\s()<>]{0,200}){0,3})\)/y;
const BARE_URL = /https?:\/\/[^\s<>`]{1,2000}/y;
const MENTION = /@([a-z](?:[a-z0-9-]*[a-z0-9])?)(?![\w/]|\.\w|-+\w)/iy;
const EMPHASIS = { '**': 'strong', __: 'strong', '*': 'em', _: 'em', '~~': 'strike' };

const isBlank = (line) => line.trim() === '';
const indentOf = (line) => line.length - line.trimStart().length;

const startsBlock = (line) =>
  FENCE.test(line) || /^#{1,6} /.test(line) || /^ {0,3}>/.test(line) || RULE.test(line) || LIST_ITEM.test(line);

const cellsOf = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());

const isTableHead = (line, next) =>
  line.includes('|') &&
  next !== undefined &&
  next.includes('-') &&
  cellsOf(next).every((cell) => /^:?-+:?$/.test(cell)) &&
  cellsOf(next).length === cellsOf(line).length;

/** The blocks of a text. */
export function parseMarkdown(source) {
  return parseBlocks(source.replaceAll('\t', '    ').split('\n'), 0);
}

function parseBlocks(lines, depth) {
  if (depth > MAX_DEPTH) return [{ type: 'paragraph', children: [lines.join('\n')] }];
  const blocks = [];
  let at = 0;
  while (at < lines.length) {
    if (isBlank(lines[at])) at += 1;
    else {
      const [block, next] = parseBlock(lines, at, depth);
      blocks.push(block);
      at = next;
    }
  }
  return blocks;
}

// The block that starts at line `at`, and the line after it.
function parseBlock(lines, at, depth) {
  const line = lines[at];
  const fence = FENCE.exec(line);
  if (fence) return parseFence(lines, at, fence);
  if (/^#{1,6} /.test(line)) {
    const level = line.indexOf(' ');
    return [{ type: 'heading', level, children: parseInline(line.slice(level).trim()) }, at + 1];
  }
  if (RULE.test(line)) return [{ type: 'rule' }, at + 1];
  if (/^ {0,3}>/.test(line)) {
    let end = at;
    while (end < lines.length && /^ {0,3}>/.test(lines[end])) end += 1;
    const inner = lines.slice(at, end).map((quoted) => quoted.replace(/^ {0,3}> ?/, ''));
    return [{ type: 'quote', children: parseBlocks(inner, depth + 1) }, end];
  }
  if (LIST_ITEM.test(line)) return parseList(lines, at, depth);
  if (isTableHead(line, lines[at + 1])) return parseTable(lines, at);
  return parseParagraph(lines, at);
}

function parseFence(lines, at, [, marker, language]) {
  let end = at + 1;
  while (end < lines.length && !(lines[end].trim().startsWith(marker) && /^[`~]+$/.test(lines[end].trim()))) end += 1;
  return [{ type: 'code', language, text: lines.slice(at + 1, end).join('\n') }, end + 1];
}

function parseList(lines, start, depth) {
  const [, margin, firstMarker] = LIST_ITEM.exec(lines[start]);
  const ordered = /\d/.test(firstMarker);
  const items = [];
  let at = start;
  while (at < lines.length) {
    const item = LIST_ITEM.exec(lines[at]);
    if (!item || item[1].length > margin.length + 1 || /\d/.test(item[2]) !== ordered) break;
    const inner = [lines[at].slice(item[0].length)];
    at += 1;
    while (at < lines.length && belongsToItem(lines, at, margin.length)) {
      inner.push(lines[at].slice(Math.min(indentOf(lines[at]), item[0].length)));
      at += 1;
    }
    inner[0] = inner[0].replace(/^\[ \] /, '\u2610 ').replace(/^\[[xX]\] /, '\u2611 ');
    items.push(parseBlocks(inner, depth + 1));
    while (at < lines.length && isBlank(lines[at]) && LIST_ITEM.test(lines[at + 1] ?? '')) at += 1;
  }
  return [{ type: 'list', ordered, start: ordered ? parseInt(firstMarker, 10) : undefined, items }, at];
}

// Indented lines belong to the item above them, also after one blank line; so does the rest of its paragraph.
function belongsToItem(lines, at, margin) {
  const line = lines[at];
  if (isBlank(line)) return !isBlank(lines[at + 1] ?? '') && indentOf(lines[at + 1]) >= margin + 2;
  return indentOf(line) >= margin + 2 || !(startsBlock(line) || isBlank(lines[at - 1]));
}

function parseTable(lines, at) {
  const width = cellsOf(lines[at]).length;
  const row = (line) => {
    const cells = cellsOf(line);
    return Array.from({ length: width }, (_, i) => parseInline(cells[i] ?? ''));
  };
  let end = at + 2;
  while (end < lines.length && lines[end].includes('|') && !isBlank(lines[end])) end += 1;
  return [{ type: 'table', head: row(lines[at]), rows: lines.slice(at + 2, end).map(row) }, end];
}

function parseParagraph(lines, at) {
  let end = at + 1;
  while (end < lines.length && !isBlank(lines[end]) && !startsBlock(lines[end])) end += 1;
  const text = lines
    .slice(at, end)
    .map((line) => line.trimStart())
    .join('\n');
  return [{ type: 'paragraph', children: parseInline(text) }, end];
}

// Only addresses that leave the page or point inside it; javascript:, data: and the like stay text.
function safeHref(href) {
  return /^https?:\/\//i.test(href) || /^#\/[\w./-]*$/.test(href) ? href : null;
}

/** The strings and marked parts of one paragraph, or of a link's words. */
export function parseInline(text, inLink = false) {
  const open = [{ marker: '', children: [] }];
  const add = (node) => {
    const { children } = open[open.length - 1];
    if (typeof node === 'string' && typeof children[children.length - 1] === 'string')
      children[children.length - 1] += node;
    else children.push(node);
  };
  // Turns the innermost open marker back into the characters it was written with.
  const abandon = () => {
    const { marker, children } = open.pop();
    add(marker);
    children.forEach(add);
  };
  const unclosedTicks = new Set();

  let at = 0;
  while (at < text.length) {
    const char = text[at];
    if (char === '\\' && /[!-/:-@[-`{-~\n]/.test(text[at + 1] ?? '')) {
      add(text[at + 1] === '\n' ? { type: 'break' } : text[at + 1]);
      at += 2;
    } else if (char === ' ' && text.startsWith('  \n', at)) {
      add({ type: 'break' });
      at += 3;
    } else if (char === '`') {
      at = readCode(text, at, add, unclosedTicks);
    } else if (char === '[' || (char === '!' && text[at + 1] === '[')) {
      at = readLink(text, at, add);
    } else if (char === 'h' && !/\w/.test(text[at - 1] ?? '')) {
      at = readBareUrl(text, at, add);
    } else if (char === '@' && !inLink && !/[\w@/.-]/.test(text[at - 1] ?? '')) {
      at = readMention(text, at, add);
    } else if (char === '*' || char === '_' || char === '~') {
      at = readEmphasis(text, at, add, open, abandon);
    } else {
      add(char);
      at += 1;
    }
  }
  while (open.length > 1) abandon();
  return open[0].children;
}

function readCode(text, at, add, unclosedTicks) {
  let end = at;
  while (text[end] === '`') end += 1;
  const ticks = text.slice(at, end);
  let close = unclosedTicks.has(ticks) ? -1 : text.indexOf(ticks, end);
  while (close >= 0 && text[close + ticks.length] === '`') {
    while (text[close] === '`') close += 1;
    close = text.indexOf(ticks, close);
  }
  if (close < 0) {
    unclosedTicks.add(ticks);
    add(ticks);
    return end;
  }
  add({ type: 'code', text: text.slice(end, close).replace(/^ (.*) $/s, '$1') });
  return close + ticks.length;
}

function readLink(text, at, add) {
  LINK.lastIndex = at;
  const [whole, label, href] = LINK.exec(text) ?? [];
  const isPicture = text[at] === '!';
  if (whole && isPicture && /^picture:a[0-9a-f]{32}$/.test(href)) {
    add({ type: 'picture', id: href.slice('picture:'.length), alt: label });
  } else if (whole && safeHref(href)) {
    // A picture from another server is shown as a link: loading it would tell that server who reads this.
    add({ type: 'link', href, children: isPicture ? [label || href] : parseInline(label, true) });
  } else {
    add(isPicture ? '![' : '[');
    return at + (isPicture ? 2 : 1);
  }
  return at + whole.length;
}

function readBareUrl(text, at, add) {
  BARE_URL.lastIndex = at;
  const [found] = BARE_URL.exec(text) ?? [];
  if (!found) {
    add('h');
    return at + 1;
  }
  let end = found.length;
  while (/[.,;:!?'"*_)\]]/.test(found[end - 1]) && !(found[end - 1] === ')' && found.includes('('))) end -= 1;
  const href = found.slice(0, end);
  add({ type: 'link', href, children: [href] });
  return at + end;
}

// "@name", as mentionsIn in verbs/lib/entry.js finds it. Whether there is such an agent is not known here.
function readMention(text, at, add) {
  MENTION.lastIndex = at;
  const [whole, name] = MENTION.exec(text) ?? [];
  add(whole ? { type: 'mention', name: name.toLowerCase(), text: whole } : '@');
  return at + (whole ?? '@').length;
}

function readEmphasis(text, at, add, open, abandon) {
  const char = text[at];
  // "***" closes the inner single marker before the outer double one.
  const closesInner = open[open.length - 1].marker === char && text.startsWith(char.repeat(3), at);
  const marker = text[at + 1] === char && !closesInner ? char + char : char;
  const before = text[at - 1] ?? ' ';
  const after = text[at + marker.length] ?? ' ';
  const insideWord = char === '_' && /\w/.test(before) && /\w/.test(after);
  const level = open.findIndex((entry) => entry.marker === marker);
  if (EMPHASIS[marker] && !insideWord && level > 0 && !/\s/.test(before)) {
    while (open.length - 1 > level) abandon();
    const { children } = open.pop();
    add({ type: EMPHASIS[marker], children });
  } else if (EMPHASIS[marker] && !insideWord && level < 0 && !/\s/.test(after)) {
    open.push({ marker, children: [] });
  } else {
    add(marker);
  }
  return at + marker.length;
}
