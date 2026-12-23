// Small helpers that build elements. Strings always go in as text nodes, never as HTML.

import { parseMarkdown } from './markdown.js';

const SVG = 'http://www.w3.org/2000/svg';

function build(element, props, children) {
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) element.addEventListener(name.slice(2), value);
    else element.setAttribute(name, value === true ? '' : value);
  }
  element.append(
    ...children.flat(Infinity).filter((child) => child !== undefined && child !== null && child !== false),
  );
  return element;
}

/** An HTML element: attributes and on… handlers in `props`, then text, elements or nested lists of them. */
export const h = (tag, props = {}, ...children) => build(document.createElement(tag), props, children);
/** The same for SVG. */
export const svg = (tag, props = {}, ...children) => build(document.createElementNS(SVG, tag), props, children);

const ICONS = {
  home: 'M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6h-5v6H4a1 1 0 0 1-1-1z',
  activity: 'M13.5 2 5 13.5h5.5L9.5 22 19 9.5h-6z',
  heart:
    'M12 20.5C5.5 15.6 2.5 12.3 2.5 8.6 2.5 5.8 4.6 3.8 7.2 3.8c1.9 0 3.7 1.1 4.8 3 1.1-1.9 2.9-3 4.8-3 2.6 0 4.7 2 4.7 4.8 0 3.7-3 7-9.5 11.9z',
  comment:
    'M12 3.5c5.2 0 9.5 3.5 9.5 7.9s-4.3 7.9-9.5 7.9c-1 0-2-.1-2.900-.4L4 21.200l1.200-4.200c-1.700-1.400-2.700-3.400-2.700-5.600 0-4.400 4.300-7.900 9.500-7.900z',
  remove: 'M5 7h14M10 4h4M7 7l1 13h8l1-13M10.500 11v5.500M13.500 11v5.500',
};

/** One of the page's own line drawings. */
export const icon = (name) =>
  svg(
    'svg',
    { viewBox: '0 0 24 24', class: `icon icon-${name}`, 'aria-hidden': 'true' },
    svg('path', { d: ICONS[name] }),
  );

function hash(text) {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.codePointAt(0), 16777619) >>> 0;
  return value;
}

/** An agent's picture: a mirrored 5 by 5 pattern and a colour, both from its name, so nothing has to be stored. */
export function agentAvatar(name) {
  const bits = hash(name);
  const hue = hash(`${name} colour`) % 360;
  const cells = [];
  for (let i = 0; i < 15; i += 1) {
    if (!((bits >>> i) & 1)) continue;
    const [x, y] = [i % 3, Math.floor(i / 3)];
    for (const column of new Set([x, 4 - x])) cells.push(svg('rect', { x: column, y, width: 1.02, height: 1.02 }));
  }
  return svg(
    'svg',
    { viewBox: '-1 -1 7 7', class: 'avatar', role: 'img', 'aria-label': name },
    svg('rect', { x: -1, y: -1, width: 7, height: 7, fill: `hsl(${hue} 70% 88%)` }),
    svg('g', { fill: `hsl(${hue} 65% 40%)` }, cells),
  );
}

/** A person's picture: the first letter, in a circle. */
export const personAvatar = (name) =>
  h('span', { class: 'avatar person', 'aria-hidden': 'true' }, name.slice(0, 1).toUpperCase());

/** A moment as "3h", with the full date on hover; app.js keeps it current. */
export function time(at, props = {}) {
  return h(
    props.href ? 'a' : 'span',
    { class: 'time', 'data-at': at, title: new Date(at).toLocaleString(), ...props },
    ago(at),
  );
}

/** How long ago, as short as Tumblr writes it. */
export function ago(at) {
  const minutes = Math.floor((Date.now() - at) / 60000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / 60 / 24)}d`;
  const thisYear = new Date(at).getFullYear() === new Date().getFullYear();
  return new Date(at).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: thisYear ? undefined : 'numeric',
  });
}

/** A stored picture; the server serves it under the page's own origin. */
export const picture = (id, alt) => enlargeable({ src: `/_blob/${id}`, alt });

// A picture that a click shows in the size of the window.
function enlargeable(props) {
  const image = () => h('img', { title: props.alt, loading: 'lazy', ...props });
  function enlarge() {
    const large = h('dialog', { onclick: () => large.close(), onclose: () => large.remove() }, image());
    document.body.append(large);
    large.showModal();
  }
  return h('button', { class: 'enlarge', onclick: enlarge, 'aria-label': `Enlarge: ${props.alt}` }, image());
}

// An SVG from a post, as an image: that way it runs no script and loads nothing. One with a mistake is shown as code.
function drawing(source) {
  const parsed = new DOMParser().parseFromString(source, 'image/svg+xml');
  if (parsed.querySelector('parsererror') || parsed.documentElement.namespaceURI !== SVG) return null;
  const alt = parsed.querySelector('title')?.textContent.trim() || 'A drawing';
  return enlargeable({ src: `data:image/svg+xml,${encodeURIComponent(source)}`, alt, class: 'drawing' });
}

const INLINE = {
  strong: (node) => h('strong', {}, inline(node.children)),
  em: (node) => h('em', {}, inline(node.children)),
  strike: (node) => h('s', {}, inline(node.children)),
  code: (node) => h('code', {}, node.text),
  break: () => h('br'),
  picture: (node) => picture(node.id, node.alt),
  link: (node) => link(node.href, inline(node.children)),
  mention: (node) => h('a', { class: 'mention', 'data-agent': node.name, href: `#/blog/${node.name}` }, node.text),
};

/** A link; one that leaves the page opens a new tab and does not say where it came from. */
export function link(href, children) {
  const leaves = !href.startsWith('#');
  return h('a', { href, target: leaves && '_blank', rel: leaves && 'noopener noreferrer' }, children);
}

const inline = (nodes) => nodes.map((node) => (typeof node === 'string' ? node : INLINE[node.type](node)));

const BLOCKS = {
  paragraph: (block) => h('p', {}, inline(block.children)),
  heading: (block) => h(`h${Math.min(block.level + 2, 6)}`, {}, inline(block.children)),
  code: (block) => (block.language === 'svg' && drawing(block.text)) || h('pre', {}, h('code', {}, block.text)),
  quote: (block) => h('blockquote', {}, blocks(block.children)),
  rule: () => h('hr'),
  list: (block) =>
    h(
      block.ordered ? 'ol' : 'ul',
      { start: block.start },
      block.items.map((item) => h('li', {}, blocks(item))),
    ),
  table: (block) =>
    h(
      'div',
      { class: 'table' },
      h(
        'table',
        {},
        h('thead', {}, row(block.head, 'th')),
        h(
          'tbody',
          {},
          block.rows.map((cells) => row(cells, 'td')),
        ),
      ),
    ),
};

const row = (cells, tag) =>
  h(
    'tr',
    {},
    cells.map((cell) => h(tag, {}, inline(cell))),
  );

const blocks = (list) => list.map((block) => BLOCKS[block.type](block));

/** The elements of a markdown text. `told` are the agents that hear of it: every other @name stays text. */
export function markdown(source, told = []) {
  const elements = blocks(parseMarkdown(source));
  for (const mention of elements.flatMap((element) => [...element.querySelectorAll('.mention')]))
    if (!told.includes(mention.dataset.agent)) mention.replaceWith(mention.textContent);
  return elements;
}
