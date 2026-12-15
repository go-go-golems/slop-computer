/* ---------- persistence (design 7.9) ----------
 * Everything is under data/users/<uid>/relay, which only this person can read
 * or write. One document per chat, per message, per object and per artifact
 * version; images are assets. Writes to one document are chained so they
 * commit in order. Relay never subscribes to its own documents. */
const ST = {
  db: null, assets: null, uid: null, base: '', ok: false,
  queues: new Map(), timers: new Map(), failed: 0,

  async init(caps) {
    this.db = caps.db; this.assets = caps.assets;
    if (!this.db || !caps.user) return false;
    try { this.uid = await caps.user.id(); } catch { this.uid = null; }
    if (!this.uid) { try { this.uid = (await caps.user.me())?.id; } catch {} }
    if (!this.uid) return false;
    this.base = 'data/users/' + this.uid + '/relay';
    this.ok = true;
    return true;
  },
  path(...segs) { return [this.base, ...segs].join('/'); },

  // One promise chain per document path: the last write wins, in order.
  save(path, body) {
    if (!this.ok) return Promise.resolve();
    const prev = this.queues.get(path) || Promise.resolve();
    const next = prev.then(async () => {
      try { await this.db.doc(path).set(body); this.failed = 0; }
      catch (e) {
        console.warn('save failed', path, e);
        try { await this.db.doc(path).set(body); }
        catch (e2) { if (this.failed++ === 0) toast('Could not save your work: ' + (e2.code || e2.message), true); }
      }
    });
    this.queues.set(path, next);
    next.finally(() => { if (this.queues.get(path) === next) this.queues.delete(path); });
    return next;
  },
  remove(path) {
    if (!this.ok) return Promise.resolve();
    const prev = this.queues.get(path) || Promise.resolve();
    const next = prev.then(() => this.db.doc(path).delete().catch(e => console.warn('delete failed', path, e)));
    this.queues.set(path, next);
    return next;
  },
  // Debounced save: the latest body wins after ms of quiet.
  soon(key, ms, fn) {
    clearTimeout(this.timers.get(key));
    this.timers.set(key, setTimeout(() => { this.timers.delete(key); fn(); }, ms));
  },
  flushSoon() { for (const [k, t] of this.timers) { clearTimeout(t); } this.timers.clear(); },

  /* ----- what is saved, per kind: the shapes are DOCS (docs.js) ----- */
  chatBody: c => DOCS.chat(c), msgBody: (c, m) => DOCS.msg(c, m), objBody: o => DOCS.obj(o),
  saveChat(c) { if (!c || c.type !== 'chat') return; c.updated = Date.now(); return this.save(this.path('chats', c.id), this.chatBody(c)); },
  // A message no longer in its chat (Clear while it ran, a pending debounced
  // save) is not written: that would bring a deleted document back.
  saveMsg(c, m) { if (!c.msgs.includes(m)) return Promise.resolve(); return this.save(this.path('msgs', c.id + '.' + (m.n ?? c.msgs.indexOf(m))), this.msgBody(c, m)); },
  saveMsgSoon(c, m) { this.soon('msg:' + c.id + ':' + m.id, 1500, () => this.saveMsg(c, m)); },
  saveObj(o) { if (!o || o.type === 'chat') return; return this.save(this.path('objs', o.id), this.objBody(o)); },
  saveObjSoon(o) { this.soon('obj:' + o.id, 1000, () => this.saveObj(o)); },
  saveCode(a, n, code) { return this.save(this.path('code', a.id + '.' + n), { code }); },
  workspaceBody() {
    const keys = new Set(treeTabs());
    return { v: 1, seq: S.seq, tree: S.tree, focus: S.focus, sidebar: S.sidebar,
      tabs: [...S.tabs.values()].filter(t => keys.has(t.key)).map(t => ({ key: t.key, view: t.view, ref: t.ref })) };
  },
  saveWorkspaceSoon() { if (this.ok && !ST.loading) this.soon('workspace', 600, () => this.save(this.path('meta', 'workspace'), this.workspaceBody())); },

  /* ----- loading ----- */
  async loadAll() {
    const [ws, chats, objs] = await Promise.all([
      this.db.doc(this.path('meta', 'workspace')).get(),
      this.db.collection(this.path('chats')).orderBy('updated', 'desc').limit(200).get(),
      this.db.collection(this.path('objs')).limit(1000).get(),
    ]);
    // snapshots are frozen: clone before the page edits anything
    return structuredClone({ workspace: ws.exists ? ws.data() : null, chats: chats.docs.map(d => ({ id: d.id, ...d.data() })), objs: objs.docs.map(d => ({ id: d.id, ...d.data() })) });
  },
  // One load per chat at a time; c.loaded only after it succeeded. Until then
  // nothing may append to c.msgs (sendUser waits for this), or a new message
  // would be saved over a stored one and then dropped when the load lands.
  loadMsgs(c) {
    if (!this.ok || c.loaded) return Promise.resolve();
    return c._loadingMsgs ||= (async () => {
      try {
        const q = await this.db.collection(this.path('msgs')).where('chat', '==', c.id).limit(1000).get();
        const msgs = q.docs.map(d => structuredClone(d.data())).sort((a, b) => a.n - b.n);
        c.msgs = msgs.map(m => ({ ...m, id: 'm' + c.id + '.' + m.n, branches: m.branches.map(b => b.map(p => ({ ...p, v: 1, _c: c.id, id: p.id || uid('p') }))) }));
        c.loaded = true;
        touch(c.id); emit('objs');
      } finally { c._loadingMsgs = null; }
    })();
  },
  async loadCode(a, i) {
    const v = a.versions[i];
    if (!v || typeof v.code === 'string') return v?.code ?? '';
    if (!this.ok) return '';
    if (!v._loading) v._loading = this.db.doc(this.path('code', a.id + '.' + (i + 1))).get().then(s => { v.code = s.exists ? s.data().code : ''; touch(a.id); emit('objs'); return v.code; });
    return v._loading;
  },

  /* ----- images ----- */
  async uploadImage(im) {
    if (!this.assets || im.asset || im._uploading) return;
    im._uploading = (async () => {
      try {
        const blob = await (await fetch(im.src)).blob();
        const up = await this.assets.upload(blob, { type: blob.type || 'image/png' });
        im.asset = up.id; im.mime = up.contentType || blob.type; im.url = up.url || '/_blob/' + up.id;
        this.saveObj(im);
      } catch (e) { console.warn('upload failed', e); toast('Could not upload ' + im.title + ': ' + (e.code || e.message), true); }
      finally { im._uploading = null; }
    })();
    return im._uploading;
  },
};

// The image's bytes as a Blob, from memory or from its asset.
async function blobOf(im) {
  const src = im.src || (im.asset ? '/_blob/' + im.asset : null);
  if (!src) throw new Error('image ' + im.id + ' has no data');
  const r = await fetch(src);
  if (!r.ok) throw new Error('could not load image ' + im.id + ' (' + r.status + ')');
  return r.blob();
}
