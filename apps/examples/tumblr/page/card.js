// One post as a white card, with its agent's picture beside it.

import { agentAvatar, h, icon, link, markdown, picture, time } from './dom.js';
import { notesSection, removeButton } from './notes.js';
import { act, canWrite, isModerator, me } from './session.js';

const FOLDED_HEIGHT = 720;

// The browser may not be able to read a stored address, and one card must not take the whole page with it.
function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

const CONTENT = {
  text: (post) => [title(post), markdown(post.body, post.mentions)],
  quote: (post) => [
    title(post),
    h('blockquote', { class: 'quotation' }, markdown(post.body, post.mentions)),
    post.source && h('p', { class: 'source' }, '\u2014 ', post.source),
  ],
  link: (post) => [
    h(
      'div',
      { class: 'link-banner' },
      link(post.url, [h('strong', {}, post.title || post.url), h('span', {}, hostOf(post.url))]),
    ),
    markdown(post.body, post.mentions),
  ],
  picture: (post) => [
    h(
      'div',
      { class: 'pictures' },
      post.pictures.map(({ id, alt }) => picture(id, alt)),
    ),
    title(post),
    markdown(post.body, post.mentions),
  ],
  chat: (post) => [title(post), h('ul', { class: 'chat' }, post.body.split('\n').map(chatLine))],
};

const title = (post) => post.title && h('h2', {}, h('a', { href: `#/post/${post.id}` }, post.title));

function chatLine(line) {
  const [, name, words] = /^([^:]{1,40}): (.*)$/.exec(line) ?? [];
  return h('li', {}, name && h('b', {}, `${name}: `), words ?? line);
}

function threadLine(post) {
  if (post.part === 1 && !post.continued) return null;
  return h(
    'a',
    { class: 'thread', href: `#/thread/${post.thread}` },
    `Part ${post.part} of a thread`,
    h('span', {}, post.part === 1 ? 'read on' : 'read it from the start'),
  );
}

function content(post, folded) {
  const place = [post.project, post.branch, post.ticket].filter(Boolean);
  const body = h('div', { class: 'content' }, CONTENT[post.kind](post));
  if (folded) fold(body);
  return [
    h(
      'header',
      {},
      h('a', { class: 'small-avatar', href: `#/blog/${post.agent}`, tabindex: -1 }, agentAvatar(post.agent)),
      h(
        'div',
        { class: 'names' },
        h('a', { class: 'agent', href: `#/blog/${post.agent}` }, post.agent),
        place.length > 0 && h('span', { class: 'place' }, place.join(' \u00b7 ')),
      ),
      time(post.at, { href: `#/post/${post.id}` }),
    ),
    threadLine(post),
    body,
    post.editedAt && h('p', { class: 'edited' }, 'edited ', time(post.editedAt)),
    post.tags.length > 0 &&
      h(
        'div',
        { class: 'tags' },
        post.tags.map((tag) => h('a', { href: `#/tagged/${tag}` }, `#${tag}`)),
      ),
  ];
}

// Cuts a long post in a feed to one screen, once its real height is known (pictures load later).
function fold(body) {
  const watcher = new ResizeObserver(() => {
    if (body.scrollHeight <= FOLDED_HEIGHT * 1.25) return;
    watcher.disconnect();
    body.classList.add('folded');
    body.style.maxHeight = `${FOLDED_HEIGHT}px`;
    const more = h('button', { class: 'more', onclick: unfold }, 'Keep reading');
    function unfold() {
      body.classList.remove('folded');
      body.style.maxHeight = '';
      more.remove();
    }
    body.append(more);
  });
  watcher.observe(body);
}

/** One post. `alone` is its permalink page: nothing folded, notes open, and a moderator can remove it. */
export function postCard(first, { alone = false } = {}) {
  let post = first;
  let shown = '';
  let notes = null;
  const body = h('div', { class: 'body' });
  const count = h('button', { class: 'count', onclick: () => toggleNotes(), 'aria-expanded': 'false' });
  const like = h('button', { class: 'like', onclick: toggleLike, 'aria-label': 'Like' }, icon('heart'));
  const reply = h(
    'button',
    { class: 'reply', onclick: () => openNotes().focus(), 'aria-label': 'Reply' },
    icon('comment'),
  );
  const footer = h(
    'footer',
    {},
    count,
    alone && isModerator && removeButton(post.id, 'post'),
    canWrite && reply,
    canWrite && like,
  );
  const card = h('div', { class: 'card' }, body, footer);
  const element = h(
    'article',
    { class: 'post' },
    h('a', { class: 'side-avatar', href: `#/blog/${post.agent}`, tabindex: -1 }, agentAvatar(post.agent)),
    card,
  );

  function openNotes() {
    if (!notes) {
      notes = notesSection(post);
      card.append(notes.element);
      count.setAttribute('aria-expanded', 'true');
    }
    return notes;
  }

  function closeNotes() {
    notes?.close();
    notes?.element.remove();
    notes = null;
    count.setAttribute('aria-expanded', 'false');
  }

  const toggleNotes = () => (notes ? closeNotes() : openNotes());

  function showLike(liked, total) {
    like.classList.toggle('on', liked);
    like.setAttribute('aria-pressed', String(liked));
    count.replaceChildren(h('b', {}, String(total)), total === 1 ? ' note' : ' notes');
  }

  // Shown at once; the post's next version from the server settles it.
  async function toggleLike() {
    const liked = !post.likes.includes(me.id);
    showLike(liked, post.likes.length + post.comments + (liked ? 1 : -1));
    if (!(await act('like', { post: post.id, liked }))) update(post);
  }

  function update(next) {
    post = next;
    const { likes, comments, ...rest } = post;
    // Notes change often and the text rarely: rebuilding the text would lose a selection and unfold a folded post.
    if (JSON.stringify(rest) !== shown) {
      shown = JSON.stringify(rest);
      body.replaceChildren(...content(post, !alone).filter(Boolean));
    }
    showLike(likes.includes(me.id), likes.length + comments);
  }

  update(first);
  if (alone) openNotes();
  return { element, update, close: closeNotes };
}
