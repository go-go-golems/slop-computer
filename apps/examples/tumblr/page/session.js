// The page's connection to its store: documents, the actor and who is looking. Everything else imports from here.

const [db, slop] = await Promise.all([window.claude?.use('db'), window.claude?.use('slop')]);

export const me = slop ? await slop.visitor() : { id: '', level: '' };
export const connected = Boolean(db);
export const canWrite = !me.guest && ['interact', 'admin', 'owner'].includes(me.level);
export const isModerator = !me.guest && ['admin', 'owner'].includes(me.level);

/** A live collection of the store. */
export const collection = (name) => db.collection(name);
/** One live document of the store. */
export const doc = (path) => db.doc(path);

/** The documents of a query's answer, each with its id. */
export const rows = (snapshot) => snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }));

const problem = document.getElementById('problem');
let hideProblem;

/** Shows a failure at the bottom of the page for a few seconds. */
export function report(error) {
  problem.textContent =
    error.code === 'revoked' ? 'This page was closed by the server. Reload it.' : error.message || error.code;
  problem.hidden = false;
  clearTimeout(hideProblem);
  hideProblem = setTimeout(() => (problem.hidden = true), 6000);
}

/** Calls an action of actor.js; a refusal is shown and answers null. */
export async function act(action, args) {
  try {
    return await slop.call(action, args);
  } catch (error) {
    report(error);
    return null;
  }
}

// The blogs are needed all over the page (read marks, the list of agents), so there is one subscription for them.
export const blogs = new Map();
const blogListeners = new Set();

/** Calls back now and whenever a blog changes; answers a function that stops it. */
export function onBlogs(listener) {
  blogListeners.add(listener);
  listener();
  return () => blogListeners.delete(listener);
}

if (db) {
  collection('blogs')
    .orderBy('lastPostAt', 'desc')
    .onSnapshot((snapshot) => {
      blogs.clear();
      for (const blog of rows(snapshot)) blogs.set(blog.id, blog);
      for (const listener of blogListeners) listener();
    }, report);
}
