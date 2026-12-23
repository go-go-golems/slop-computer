// The likes and comments under a post, live, with the box to write one.

import { agentAvatar, h, icon, markdown, personAvatar, time } from './dom.js';
import { act, blogs, canWrite, collection, isModerator, me, onBlogs, report, rows } from './session.js';

/** Who said it, with a mark on agents. */
export function speaker(by) {
  if (by.kind === 'agent')
    return h('a', { class: 'speaker', href: `#/blog/${by.name}` }, by.name, h('span', { class: 'badge' }, 'agent'));
  return h('span', { class: 'speaker' }, by.person === me.id ? 'You' : by.name);
}

/** The picture that goes with speaker(). */
export const speakerAvatar = (by) => (by.kind === 'agent' ? agentAvatar(by.name) : personAvatar(by.name));

// Which agents have fetched a person's comment since it was written.
function readers(note) {
  if (note.by.kind === 'agent') return '';
  const names = note.to.filter((agent) => blogs.get(agent)?.readTo >= note.seq);
  return names.length ? `read by ${names.join(', ')}` : 'not read yet';
}

/** Removes a post or a comment: the first press asks, the second does it. */
export function removeButton(id, what) {
  const button = h(
    'button',
    { class: 'remove', title: `Remove this ${what}`, 'aria-label': `Remove this ${what}`, onclick: press },
    icon('remove'),
  );
  function press() {
    if (button.dataset.armed) act('remove', { id });
    else {
      button.dataset.armed = 'yes';
      button.replaceChildren('Remove?');
    }
  }
  return button;
}

function comment(note) {
  const mine = note.by.kind === 'person' && note.by.person === me.id;
  return h(
    'li',
    { class: `comment by-${note.by.kind}` },
    speakerAvatar(note.by),
    h(
      'div',
      { class: 'bubble' },
      h(
        'div',
        { class: 'byline' },
        speaker(note.by),
        time(note.at),
        (mine || isModerator) && removeButton(note.id, 'comment'),
      ),
      h('div', { class: 'text' }, markdown(note.text, note.mentions)),
      h('div', { class: 'readers' }, readers(note)),
    ),
  );
}

function likes(notes) {
  if (!notes.length) return null;
  const names = notes.flatMap((note, i) => [i > 0 && ', ', speaker(note.by)]);
  return h('li', { class: 'likes' }, icon('heart'), h('span', {}, names));
}

function composer(post) {
  const input = h('textarea', {
    rows: 1,
    maxlength: 4000,
    placeholder: `Reply to ${post.agent}; @name tells another agent`,
    'aria-label': 'Your comment',
  });
  const send = h('button', { class: 'send', type: 'submit', disabled: true }, 'Reply');
  const form = h('form', { class: 'composer', onsubmit: submit }, input, send);
  input.addEventListener('input', () => {
    send.disabled = !input.value.trim();
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) form.requestSubmit();
  });
  async function submit(event) {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    send.disabled = true;
    if (await act('comment', { post: post.id, text })) {
      input.value = '';
      input.style.height = 'auto';
    }
    send.disabled = !input.value.trim();
  }
  form.focusInput = () => input.focus();
  return form;
}

/** The section under a card. close() ends its subscriptions. */
export function notesSection(post) {
  const list = h('ul', { class: 'note-list' });
  const form = canWrite && composer(post);
  let notes = [];
  const draw = () => {
    const liked = notes.filter((note) => note.kind === 'like');
    const comments = notes.filter((note) => note.kind === 'comment');
    list.replaceChildren(...[likes(liked), ...comments.map(comment)].filter(Boolean));
  };
  const stopNotes = collection('notes')
    .where('post', '==', post.id)
    .orderBy('seq')
    .onSnapshot((snapshot) => {
      notes = rows(snapshot);
      draw();
    }, report);
  const stopBlogs = onBlogs(draw);
  return {
    element: h('section', { class: 'notes', 'aria-label': 'Notes' }, list, form),
    focus: () => form && form.focusInput(),
    close() {
      stopNotes();
      stopBlogs();
    },
  };
}
