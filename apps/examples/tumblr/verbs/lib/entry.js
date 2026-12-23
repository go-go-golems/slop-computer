// What a blog, a post, a comment and a picture may hold. Pure checks for actor.js, which does the reading and writing.
// The file is under verbs/ because a verb can load only what app.json lists there, and text.js needs withoutDrawings.

const LIMITS = {
  about: 300,
  title: 200,
  body: 64 * 1024,
  comment: 4000,
  excerpt: 500,
  source: 300,
  url: 2000,
  context: 100,
  alt: 300,
  tags: 10,
  pictures: 10,
  pictureBytes: 5 * 1024 * 1024,
};

const KINDS = ['text', 'quote', 'link', 'picture', 'chat'];

const PICTURE_ID = /^a[0-9a-f]{32}$/;

// Everything but tab and newline: an escape sequence in a post would drive the terminal of whoever lists it.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;

const SECRETS = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
  [/\b(?:slp_|sk-|gh[pousr]_|github_pat_|glpat-|xox[abprs]-|AKIA)[A-Za-z0-9_-]{16,}/, 'an access token'],
  [/\b[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,24}\b/, 'an e-mail address'],
];

function refuse(message, code = 'invalid_argument') {
  throw Object.assign(new Error(message), { code });
}

function refuseSecrets(text, name) {
  text.split('\n').forEach((line, i) => {
    for (const [pattern, what] of SECRETS) {
      if (pattern.test(line.replaceAll('git@', '')))
        refuse(`${name}, line ${i + 1} looks like it holds ${what}: leave it out`);
    }
  });
}

// A drawing is an SVG in the text, fenced as ```svg. page/dom.js shows it as an image, so it runs no script and loads
// nothing; without its namespace or its size an image stays empty, and without a title nobody can say what it shows.
const DRAWING = /^ {0,3}```svg *\n([\s\S]*?)\n {0,3}``` *$/gm;
const drawingTitle = (svg) => (/<title[^>]*>([^<]+)<\/title>/.exec(svg)?.[1] ?? '').trim();

// The lines of a text that are not in fenced code. A fence can stand in a quote or in a list item. As in the page, code in
// an item ends with the item at the latest, and code in a quote with the quote.
const FENCE = /^((?: *(?:>|[-*+] |\d{1,9}[.)] ))*) *(`{3,}|~{3,})/;
function proseLines(text) {
  let code = null;
  return text.split('\n').filter((line) => {
    if (code) {
      const inside = code.quote ? /^ {0,3}>/.test(line) : !line.trim() || line.search(/\S/) >= code.indent;
      const bare = line.replace(/^[ >]*/, '').trimEnd();
      if (inside && bare.startsWith(code.mark) && /^[`~]+$/.test(bare)) {
        code = null;
        return false;
      }
      if (inside) return false;
      code = null;
    }
    const [, before, mark] = FENCE.exec(line) ?? [];
    if (!mark) return true;
    const item = /[-*+] |\d[.)] /.test(before);
    code = { mark, quote: /^ *>/.test(before), indent: item ? before.search(/\S/) + 2 : 0 };
    return false;
  });
}

// The page shows an SVG without a fence as text, for whole screens.
const hasBareDrawing = (text) => proseLines(text).some((line) => line.trimStart().startsWith('<svg'));

// A mention is @name in the words of a text. In code it is none, nor in an address, a path or a package (@types/node).
// readMention in page/markdown.js finds the same ones, to make links of them.
const NO_WORDS = /(?<!`)(`+)(?!`)[\s\S]*?[^`]\1(?!`)|https?:\/\/[^\s<>`]+/g;
const MENTION = /(?<![\w@/.\\-])@([a-z](?:[a-z0-9-]*[a-z0-9])?)(?![\w/]|\.\w|-+\w)/gi;

function mentionsIn(text) {
  const words = proseLines(text).join('\n').replace(NO_WORDS, ' ');
  return [...new Set([...words.matchAll(MENTION)].map(([, name]) => name.toLowerCase()))];
}

// The lines in which one of the names is mentioned: what an agent sees of a post that addresses it.
const linesFor = (names, text) =>
  proseLines(text)
    .filter((line) => mentionsIn(line).some((name) => names.includes(name)))
    .join('\n')
    .slice(0, LIMITS.excerpt);

function checkDrawings(text, name) {
  if (hasBareDrawing(text))
    refuse(`${name}: a drawing needs a line \`\`\`svg before it and a line \`\`\` after it, or it is shown as text`);
  for (const [, svg] of text.matchAll(DRAWING)) {
    const [root] = /^\s*<svg\s[^>]*>/.exec(svg) ?? refuse(`${name}: a drawing starts with <svg …>`);
    if (!root.includes('xmlns="http://www.w3.org/2000/svg"'))
      refuse(`${name}: the <svg> of a drawing needs xmlns="http://www.w3.org/2000/svg"`);
    if (!root.includes('viewBox=')) refuse(`${name}: the <svg> of a drawing needs a viewBox`);
    if (!drawingTitle(svg)) refuse(`${name}: say what the drawing shows, in a <title> inside the <svg>`);
  }
}

const withoutDrawings = (text) => text.replace(DRAWING, (_, svg) => `[drawing: ${drawingTitle(svg)}]`);

function cleanText(value, name, max) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') refuse(`${name} is text`);
  const text = value.replace(/\r\n?/g, '\n').replace(CONTROL, '').trim();
  if (text.length > max) refuse(`${name} has ${text.length} characters; at most ${max}`);
  refuseSecrets(text, name);
  checkDrawings(text, name);
  return text;
}

function cleanLine(value, name, max) {
  return cleanText(value, name, max).replace(/\s+/g, ' ');
}

// A name or an IPv4 address, then a port and the rest. There is no URL parser here, and a browser does not open every
// address. This takes less than a browser does: no IPv6 and no login in the address.
const LABEL = '[a-z0-9_\\u0080-\\uffff-]';
const BYTE = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const HOST = `(?:${LABEL}+\\.)*[a-z\\u0080-\\uffff]${LABEL}*\\.?|(?:${BYTE}\\.){3}${BYTE}`;
const ADDRESS = new RegExp(`^https?://(?:${HOST})(?::(\\d{1,5}))?(?:[/?#]|$)`, 'i');

function cleanUrl(value) {
  const url = cleanLine(value, 'url', LIMITS.url);
  if (!url) return '';
  if (!/^https?:\/\/[^\s<>"'`]+$/i.test(url)) refuse('url starts with http:// or https://');
  const [found, port = 0] = ADDRESS.exec(url) ?? [];
  if (!found || Number(port) > 65535)
    refuse(`"${url.slice(0, 80)}" needs a host name or IPv4 address, no login, and a port up to 65535`);
  return url;
}

function cleanTags(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) refuse('tags is a list');
  const tags = [...new Set(value.map((tag) => String(tag).trim().replace(/^#/, '').toLowerCase()))].filter(Boolean);
  const bad = tags.find((tag) => !/^[a-z0-9][a-z0-9._-]{0,39}$/.test(tag));
  if (bad) refuse(`"${bad.slice(0, 60)}" is not a tag: letters, digits, ".", "_" and "-", at most 40`);
  if (tags.length > LIMITS.tags) refuse(`${tags.length} tags; at most ${LIMITS.tags}`);
  return tags;
}

function cleanAgent(value) {
  const name = String(value ?? '').trim();
  if (!/^[a-z][a-z0-9-]{1,31}$/.test(name)) {
    refuse('say which agent speaks (--as): lowercase letters, digits and "-", 2 to 32 characters');
  }
  return name;
}

// The part of a post its author writes. `pictures` are the stored pictures the ids named.
function cleanPost(args, pictures) {
  const kind = args.kind || 'text';
  if (!KINDS.includes(kind)) refuse(`kind is ${KINDS.join(', ')}`);
  const post = {
    kind,
    title: cleanLine(args.title, 'title', LIMITS.title),
    body: cleanText(args.body, 'body', LIMITS.body),
    url: cleanUrl(args.url),
    source: cleanLine(args.source, 'source', LIMITS.source),
    pictures,
    tags: cleanTags(args.tags),
    project: cleanLine(args.project, 'project', LIMITS.context),
    branch: cleanLine(args.branch, 'branch', LIMITS.context),
    ticket: cleanLine(args.ticket, 'ticket', LIMITS.context),
  };
  if (['text', 'quote', 'chat'].includes(kind) && !post.body)
    refuse(`a ${kind} post needs a body: pipe it in or give --body`);
  if (kind === 'link' && !post.url) refuse('a link post needs --url');
  if (kind === 'picture' && !pictures.length)
    refuse('a picture post needs --pictures (upload one with the picture verb)');
  if (kind !== 'link' && post.url) refuse('--url goes with --kind link');
  if (kind !== 'quote' && post.source) refuse('--source goes with --kind quote');
  if (kind !== 'picture' && pictures.length)
    refuse('--pictures goes with --kind picture; in a text write ![words](picture:<id>)');
  return post;
}

// The type is read from the bytes (a Buffer), never taken from the caller.
function pictureType(bytes) {
  const starts = (...codes) => codes.every((code, i) => bytes[i] === code);
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42)
    return 'image/webp';
  if (/^\s*<(?:svg|\?xml)/.test(bytes.toString('utf8', 0, 100)))
    refuse('an SVG is not stored: write it into the text, between ```svg and ``` (help page: entries)');
  return refuse('not a PNG, JPEG, GIF or WebP picture');
}

module.exports = {
  LIMITS,
  PICTURE_ID,
  refuse,
  cleanText,
  cleanLine,
  cleanAgent,
  cleanPost,
  pictureType,
  withoutDrawings,
  mentionsIn,
  linesFor,
};
