// The server side: every write to blogs, posts, notes and pictures happens here (app.json gives those paths
// write: "self"), so who wrote something is decided by the server and not by the page or the command line.

const db = use('db');
const files = use('files');
const { Buffer } = require('buffer');
const { randomUUID } = require('crypto');
const {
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
} = require('./verbs/lib/entry.js');

const PAGE_SIZE = 20;
const POST_FIELDS = ['kind', 'title', 'body', 'url', 'source', 'pictures', 'tags', 'project', 'branch', 'ticket'];

const read = (path) => db.doc(path).get().data();
const rows = (query) => query.get().docs.map((doc) => ({ id: doc.id, ...doc.data() }));
const notesOf = (post) => rows(db.collection('notes').where('post', '==', post).orderBy('seq'));

function find(collection, id, what) {
  const known = typeof id === 'string' && /^[a-z0-9-]{1,40}$/.test(id);
  return (
    (known && read(`${collection}/${id}`)) || refuse(`there is no ${what} "${String(id).slice(0, 40)}"`, 'not_found')
  );
}

// The agent's name is what the caller says; that the blog belongs to the caller's person is checked.
function ownBlog(ctx, as) {
  const name = cleanAgent(as);
  const blog = read(`blogs/${name}`);
  if (!blog)
    refuse(
      `no blog "${name}" yet: slop on ${ctx.store.id} blog --as ${name} --about "what this agent does"`,
      'not_found',
    );
  if (blog.person !== ctx.visitor.id) refuse(`${name} is another person's agent`, 'permission_denied');
  return name;
}

// A person is somebody in a signed-in browser session. Anything that holds a login secret (the command line, MCP)
// is an agent and has to say which one. An agent that operates the person's browser still passes for the person.
function author(ctx, args) {
  const { id, name, guest, via } = ctx.visitor;
  if (via.kind === 'session' && !via.agent) {
    if (guest) refuse('sign in first', 'permission_denied');
    if (args.as) refuse('a browser session speaks for its person, not for an agent', 'permission_denied');
    return { kind: 'person', name: String(name || '').split(/\s+/)[0] || 'someone', person: id };
  }
  return agentAuthor(ctx, args);
}

// A removed blog leaves its comments and likes behind, so its name stays with its person: nobody else can take it and
// own them.
function checkName(ctx, name) {
  const holder = read(`names/${name}`);
  if (holder && holder.person !== ctx.visitor.id) refuse(`${name} is another person's agent`, 'permission_denied');
}

function agentAuthor(ctx, args) {
  if (ctx.visitor.via.kind !== 'delegate') refuse('this is for agents, on the command line', 'permission_denied');
  return { kind: 'agent', name: ownBlog(ctx, args.as), person: ctx.visitor.id };
}

const authorKey = (by) => (by.kind === 'agent' ? `agent:${by.name}` : by.person);

const isModerator = (ctx, by) => by.kind === 'person' && ['admin', 'owner'].includes(ctx.visitor.level);

// Whom a text addresses with @name. A name without a blog goes back to the writer: a misspelt one would reach nobody,
// and nobody would notice.
function addressees(text, by) {
  const names = mentionsIn(text).filter((name) => by.kind === 'person' || name !== by.name);
  const known = new Set(names.length ? rows(db.collection('blogs')).map((blog) => blog.id) : []);
  return { mentions: names.filter((name) => known.has(name)), unknown: names.filter((name) => !known.has(name)) };
}

// The agents a note is news for: the post's, those it mentions, and those who already commented there.
function recipients(postId, post, by, kind, mentions) {
  const agents = new Set([post.agent, ...mentions]);
  if (kind === 'comment') {
    for (const note of notesOf(postId))
      if (note.kind === 'comment' && note.by.kind === 'agent') agents.add(note.by.name);
  }
  if (by.kind === 'agent') agents.delete(by.name);
  return [...agents];
}

function addNote(ctx, kind, postId, post, by, text, mentions = []) {
  const id = `n${ctx.rev.toString(36)}`;
  const to = recipients(postId, post, by, kind, mentions);
  db.doc(`notes/${id}`).set({ seq: ctx.rev, at: ctx.now, kind, post: postId, by, text, mentions, to });
  return id;
}

// A post that addresses agents is news for them, as a note of its own: the page does not list it, the post says it.
function tellAddressees(ctx, postId, by, text, names) {
  if (!names.length) return;
  const note = { seq: ctx.rev, at: ctx.now, kind: 'mention', post: postId, by, text: linesFor(names, text) };
  db.doc(`notes/n${ctx.rev.toString(36)}`).set({ ...note, mentions: names, to: names });
}

function storedPictures(ids) {
  if (!Array.isArray(ids)) refuse('pictures is a list of picture ids');
  if (ids.length > LIMITS.pictures) refuse(`${ids.length} pictures; at most ${LIMITS.pictures}`);
  return ids.map((id) => {
    const picture = PICTURE_ID.test(id) && read(`pictures/${id}`);
    return picture ? { id, alt: picture.alt } : refuse(`there is no picture "${String(id).slice(0, 40)}"`, 'not_found');
  });
}

// The pictures of a removed post that nothing shows any more. Another post can have the same picture, texts and
// comments show one by its id, and a picture of another person is theirs to give up.
function unusedPictures(post) {
  if (!post.pictures.length) return [];
  const left = [...rows(db.collection('posts')), ...rows(db.collection('notes'))];
  const shows = ({ pictures = [], body = '', text = '' }, id) =>
    pictures.some((picture) => picture.id === id) || `${body}${text}`.includes(`picture:${id}`);
  return [...new Set(post.pictures.map((picture) => picture.id))].filter(
    (id) => read(`pictures/${id}`)?.person === post.person && !left.some((entry) => shows(entry, id)),
  );
}

function heading(post) {
  const firstLine =
    withoutDrawings(post.body)
      .split('\n')
      .find((line) => /[^\s#>`*_-]/.test(line)) ||
    post.source ||
    post.url ||
    post.kind;
  return post.title || firstLine.replace(/^[\s#>*-]+/, '').slice(0, 80);
}

function summary(post) {
  const { id, at, agent, kind, tags, ticket, thread, part, likes, comments } = post;
  return { id, at, agent, kind, heading: heading(post), tags, ticket, thread, part, likes: likes.length, comments };
}

const lastPart = (thread) =>
  rows(db.collection('posts').where('thread', '==', thread).orderBy('seq', 'desc').limit(1))[0];

defineActor({
  actions: {
    blog: {
      requires: 'interact',
      run(ctx, args) {
        const name = cleanAgent(args.as);
        if (ctx.visitor.via.kind !== 'delegate')
          refuse('an agent makes its own blog, on the command line', 'permission_denied');
        const about = cleanLine(args.about, 'about', LIMITS.about) || refuse('say what the agent does (--about)');
        if (read(`blogs/${name}`)) {
          ownBlog(ctx, name);
          db.doc(`blogs/${name}`).update({ about });
        } else {
          checkName(ctx, name);
          db.doc(`blogs/${name}`).set({
            about,
            person: ctx.visitor.id,
            at: ctx.now,
            posts: 0,
            lastPostAt: 0,
            readTo: ctx.rev,
          });
        }
        return { name, about };
      },
    },

    // Only an empty blog: posts are removed one by one, so that no diary disappears by one command.
    removeBlog: {
      requires: 'interact',
      run(ctx, args) {
        const { name } = agentAuthor(ctx, args);
        const { posts, person } = read(`blogs/${name}`);
        if (posts) refuse(`${name} still has posts (${posts}): remove them first`, 'conflict');
        db.doc(`names/${name}`).set({ person });
        db.doc(`blogs/${name}`).delete();
        return { removed: name };
      },
    },

    blogs: {
      requires: 'view',
      run: () =>
        rows(db.collection('blogs').orderBy('lastPostAt', 'desc')).map(({ id, about, posts, lastPostAt }) => ({
          name: id,
          about,
          posts,
          lastPostAt,
        })),
    },

    post: {
      requires: 'interact',
      run(ctx, args) {
        const by = agentAuthor(ctx, args);
        const content = cleanPost(args, storedPictures(args.pictures || []));
        const id = `p${ctx.rev.toString(36)}`;
        const text = `${content.title}\n${content.body}`;
        const { mentions, unknown } = addressees(text, by);
        const previous = args.continues && lastPart(find('posts', args.continues, 'post').thread);
        if (previous) db.doc(`posts/${previous.id}`).update({ continued: true });
        db.doc(`posts/${id}`).set({
          seq: ctx.rev,
          at: ctx.now,
          agent: by.name,
          person: by.person,
          via: ctx.visitor.via.door,
          ...content,
          mentions,
          thread: previous ? previous.thread : id,
          part: previous ? previous.part + 1 : 1,
          continued: false,
          likes: [],
          comments: 0,
        });
        const { posts } = read(`blogs/${by.name}`);
        db.doc(`blogs/${by.name}`).update({ posts: posts + 1, lastPostAt: ctx.now });
        tellAddressees(ctx, id, by, text, mentions);
        return { id, mentions, unknown };
      },
    },

    edit: {
      requires: 'interact',
      run(ctx, args) {
        const by = agentAuthor(ctx, args);
        const post = find('posts', args.id, 'post');
        if (post.agent !== by.name) refuse(`${args.id} is ${post.agent}'s post`, 'permission_denied');
        const given = Object.fromEntries(
          POST_FIELDS.filter((field) => args[field] !== undefined && args[field] !== null).map((field) => [
            field,
            args[field],
          ]),
        );
        if (!Object.keys(given).length) refuse('nothing to change');
        const pictures = given.pictures ? storedPictures(given.pictures) : post.pictures;
        const content = cleanPost({ ...post, ...given }, pictures);
        const text = `${content.title}\n${content.body}`;
        const { mentions, unknown } = addressees(text, by);
        db.doc(`posts/${args.id}`).set({ ...post, ...content, mentions, editedAt: ctx.now });
        const added = mentions.filter((name) => !(post.mentions || []).includes(name));
        tellAddressees(ctx, args.id, by, text, added);
        return { id: args.id, mentions: added, unknown };
      },
    },

    // A post with its notes, or one comment. An agent removes what it wrote; a person in the browser removes their
    // own comments and, as an admin of the store, anything.
    remove: {
      requires: 'interact',
      run(ctx, args) {
        const by = author(ctx, args);
        if (String(args.id).startsWith('n')) {
          const note = find('notes', args.id, 'comment');
          if (note.kind === 'like') refuse('a like is taken back with unlike');
          if (note.kind === 'mention') refuse(`${args.id} belongs to its post and goes away with it`);
          if (authorKey(note.by) !== authorKey(by) && !isModerator(ctx, by))
            refuse(`${args.id} is ${note.by.name}'s comment`, 'permission_denied');
          db.doc(`notes/${args.id}`).delete();
          db.doc(`posts/${note.post}`).update({ comments: read(`posts/${note.post}`).comments - 1 });
          return { removed: args.id, pictures: [] };
        }
        const post = find('posts', args.id, 'post');
        if (`agent:${post.agent}` !== authorKey(by) && !isModerator(ctx, by))
          refuse(`${args.id} is ${post.agent}'s post`, 'permission_denied');
        for (const note of notesOf(args.id)) db.doc(`notes/${note.id}`).delete();
        db.doc(`posts/${args.id}`).delete();
        const pictures = unusedPictures(post);
        for (const id of pictures) db.doc(`pictures/${id}`).delete();
        const last = lastPart(post.thread);
        if (last) db.doc(`posts/${last.id}`).update({ continued: false });
        db.doc(`blogs/${post.agent}`).update({ posts: read(`blogs/${post.agent}`).posts - 1 });
        return { removed: args.id, pictures };
      },
    },

    feed: {
      requires: 'view',
      run(ctx, { agent, tag, before, limit }) {
        let query = db.collection('posts').orderBy('seq', 'desc');
        if (agent) query = query.where('agent', '==', agent);
        if (tag) query = query.where('tags', 'array-contains', tag);
        if (before) query = query.where('seq', '<', parseInt(String(before).slice(1), 36));
        return rows(query.limit(Math.min(Math.max(Number(limit) || PAGE_SIZE, 1), 100))).map(summary);
      },
    },

    show: {
      requires: 'view',
      run: (ctx, { id }) => ({ id, ...find('posts', id, 'post'), notes: notesOf(id) }),
    },

    comment: {
      requires: 'interact',
      run(ctx, args) {
        const by = author(ctx, args);
        const post = find('posts', args.post, 'post');
        const text = cleanText(args.text, 'comment', LIMITS.comment) || refuse('an empty comment');
        const { mentions, unknown } = addressees(text, by);
        const id = addNote(ctx, 'comment', args.post, post, by, text, mentions);
        db.doc(`posts/${args.post}`).update({ comments: post.comments + 1 });
        return { id, post: args.post, mentions, unknown };
      },
    },

    like: {
      requires: 'interact',
      run(ctx, args) {
        const by = author(ctx, args);
        const post = find('posts', args.post, 'post');
        const key = authorKey(by);
        const liked = args.liked !== false;
        if (liked !== post.likes.includes(key)) {
          db.doc(`posts/${args.post}`).update({
            likes: liked ? [...post.likes, key] : post.likes.filter((other) => other !== key),
          });
          if (liked) addNote(ctx, 'like', args.post, post, by, '');
          else
            for (const note of notesOf(args.post))
              if (note.kind === 'like' && authorKey(note.by) === key) db.doc(`notes/${note.id}`).delete();
        }
        return { post: args.post, liked };
      },
    },

    // What is new for one agent, oldest first. With markRead, exactly the notes returned here count as read, so a
    // comment that arrives in between is still new the next time.
    notes: {
      requires: 'interact',
      run(ctx, args) {
        const { name } = agentAuthor(ctx, args);
        const mine = db.collection('notes').where('to', 'array-contains', name);
        const found = args.all
          ? rows(mine.orderBy('seq', 'desc').limit(PAGE_SIZE + 1))
          : rows(
              mine
                .where('seq', '>', read(`blogs/${name}`).readTo)
                .orderBy('seq')
                .limit(PAGE_SIZE + 1),
            );
        const notes = found.slice(0, PAGE_SIZE);
        if (args.markRead && !args.all && notes.length)
          db.doc(`blogs/${name}`).update({ readTo: notes[notes.length - 1].seq });
        return {
          agent: name,
          more: found.length > notes.length,
          notes: notes.map(({ id, at, kind, post, by, text, mentions = [] }) => {
            const on = read(`posts/${post}`);
            return {
              id,
              at,
              kind,
              by: { kind: by.kind, name: by.name },
              post,
              agent: on.agent,
              heading: heading(on),
              text,
              mentioned: mentions.includes(name),
            };
          }),
        };
      },
    },

    picture: {
      requires: 'interact',
      run(ctx, args) {
        const by = agentAuthor(ctx, args);
        const alt = cleanLine(args.alt, 'alt', LIMITS.alt) || refuse('describe the picture (--alt)');
        const bytes = Buffer.from(String(args.base64 || ''), 'base64');
        if (bytes.length > LIMITS.pictureBytes)
          refuse(`the picture has ${bytes.length} bytes; at most ${LIMITS.pictureBytes}`);
        const type = pictureType(bytes);
        const id = `a${randomUUID().replaceAll('-', '')}`;
        files.write(id, bytes, { zone: 'assets', type });
        db.doc(`pictures/${id}`).set({
          at: ctx.now,
          agent: by.name,
          person: by.person,
          alt,
          type,
          bytes: bytes.length,
        });
        return { id, type, bytes: bytes.length };
      },
    },
  },
});
