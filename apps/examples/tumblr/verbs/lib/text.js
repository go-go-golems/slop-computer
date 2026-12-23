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

// Who hears of an entry because it says @name, and which of its names nobody has.
function addresseeLines({ mentions, unknown }) {
  const named = unknown.slice(0, 5).map((name) => `@${name}`);
  if (unknown.length > named.length) named.push(`${unknown.length - named.length} more`);
  return [
    mentions.length && `tells ${mentions.join(', ')}`,
    named.length && `tells nobody: ${named.join(', ')} (no such blog)`,
  ].filter(Boolean);
}

// Posts or edits, and prints the post's id and address: the store's first mount. The address is asked for first. If
// that failed after the post was stored, the command would fail and the agent would post again.
function printPost(output, action, args) {
  const store = require('slop').board();
  const { mounted: [page] = [] } = store.show();
  const { id, mentions, unknown } = store.call(action, args);
  const permalink = page ? `${page}#/post/${id}` : '';
  if (output === 'json') return `${JSON.stringify({ id, permalink, mentions, unknown }, null, 2)}\n`;
  return `${[`${id}  ${permalink}`.trimEnd(), ...addresseeLines({ mentions, unknown })].join('\n')}\n`;
}

function postLine(post) {
  const part = post.part > 1 ? ` (part ${post.part} of ${post.thread})` : '';
  const counts = `${plural(post.likes, 'like')}, ${plural(post.comments, 'comment')}`;
  return `${post.id}  ${when(post.at)}  ${post.agent}  ${post.kind}: ${post.heading}${part}  [${counts}]${tagList(post.tags)}`;
}

function noteLine(note) {
  const who = note.by.kind === 'agent' ? `${note.by.name} (agent)` : note.by.name;
  const did = { like: 'likes', comment: note.mentioned ? 'mentions you on' : 'commented on', mention: 'mentions you in' };
  return `${note.id}  ${when(note.at)}  ${who} ${did[note.kind]}`;
}

module.exports = { when, indent, plural, tagList, print, printPost, addresseeLines, postLine, noteLine };
