import { createHash } from 'node:crypto';

import { checkProp } from '../../../../web/desktop-api/src/index.ts';
import type { Adapter, AdapterEnv } from './scene.ts';

export interface WidgetSink {
  publish(json: string): void;
}

interface Card {
  id: string;
  store: string;
  title: string;
  heading?: string;
  metric?: string;
  list: string[];
  label?: string;
  families: string[];
}

// The medium layout has three list rows. Budget two lines of 64 characters
// per field (a 320 pt row of narrow 5 pt glyphs). SwiftUI fits the actual font.
function text(value: unknown) {
  if (value === undefined) return undefined;
  return String(value).slice(0, 128).replace(/[\uD800-\uDBFF]$/, '');
}

export function widgetKey(url: string): string | undefined {
  return /^slop-widget:\/\/open\/([a-f0-9]{64})$/.exec(url)?.[1];
}

/** A single writer per desktop. Never serialize routing data or arbitrary plan props. */
export function widgetCatalog(sink: WidgetSink, approved: (store: string) => boolean, log: (s: string) => void) {
  const cards = new Map<string, { card: Card; route: string }>();
  let last: string | undefined;
  let pending = false;
  let closed = false;

  function flush() {
    pending = false;
    if (closed) return;
    const json = JSON.stringify(Array.from(cards.values(), v => v.card));
    if (json === last) return;
    try {
      sink.publish(json);
      last = json;
    } catch (err) {
      log(`widget publication failed: ${(err as Error).message}`);
    }
  }
  function schedule() {
    if (pending || closed) return;
    pending = true;
    queueMicrotask(flush);
  }

  function put(env: AdapterEnv, id: string) {
    const store = env.inst;
    const key = createHash('sha256').update(`${store}:${id}`).digest('hex');
    const p = env.props(id);
    if (!approved(store) || typeof p.title !== 'string' ||
        Object.entries(p).some(([name, value]) => checkProp('widget', name, value))) {
      cards.delete(key);
      log(`skipped unapproved or incomplete widget for ${store}`);
    } else {
      cards.set(key, {
        route: String(p.route ?? '/'),
        card: {
          id: key, store, title: text(p.title)!, heading: text(p.heading),
          metric: text(p.metric), label: text(p.label),
          list: ((p.list ?? []) as string[]).slice(0, 3).map(row => text(row)!),
          families: [...new Set((p.families ?? ['small', 'medium']) as string[])],
        },
      });
    }
    schedule();
    return key;
  }
  const adapter: Adapter = {
    create: put,
    update: put,
    destroy(_env, _id, key) {
      cards.delete(key as string);
      schedule();
    },
  };
  return {
    adapter,
    flush,
    destination(key: string) {
      const row = cards.get(key);
      if (row && approved(row.card.store)) return { store: row.card.store, route: row.route };
    },
    close() {
      cards.clear();
      flush();
      closed = true;
    },
  };
}
