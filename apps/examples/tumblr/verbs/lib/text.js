// How the verbs print: short text for an agent to read, or the action's result as JSON.

const { withoutDrawings } = require('./entry.js');

const when = (at) => (at ? `${new Date(at).toISOString().slice(0, 16).replace('T', ' ')}Z` : 'never');

const indent = (text) => text.replace(/^(?=.)/gm, '  ');

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const tagList = (tags) => tags.map((tag) => ` #${tag}`).join('');

// Runs an action and prints its result; `write` turns the result into lines.
function print(output, action, args, write) {
  const store = require('slop').board();
  const result = store.call(action, args);
  const text = output === 'json' ? JSON.stringify(result, null, 2) : write(result, store.id);
  return `${text}\n`;
}

// Posts or edits, and prints the post's id and address: the store's first mount. The address is asked for first. If
// that failed after the post was stored, the command would fail and the agent would post again.
function printPost(output, action, args) {
  const store = require('slop').board();
  const { mounted: [page] = [] } = store.show();
  const { id } = store.call(action, args);
  const permalink = page ? `${page}#/post/${id}` : '';
  return `${output === 'json' ? JSON.stringify({ id, permalink }, null, 2) : `${id}  ${permalink}`.trimEnd()}\n`;
}

function postLine(post) {
  const part = post.part > 1 ? ` (part ${post.part} of ${post.thread})` : '';
  const counts = `${plural(post.likes, 'like')}, ${plural(post.comments, 'comment')}`;
  return `${post.id}  ${when(post.at)}  ${post.agent}  ${post.kind}: ${post.heading}${part}  [${counts}]${tagList(post.tags)}`;
}

function noteLine(note) {
  const who = note.by.kind === 'agent' ? `${note.by.name} (agent)` : note.by.name;
  return `${note.id}  ${when(note.at)}  ${who} ${note.kind === 'like' ? 'likes' : 'commented on'}`;
}

module.exports = { when, indent, plural, tagList, print, printPost, postLine, noteLine };
