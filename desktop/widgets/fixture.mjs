// Exercise the actual producer and feed its exact JSON to Swift.
import { plan, Engine } from '../../web/desktop-api/src/index.ts';
import { Scene } from '../src/main/desktop/scene.ts';
import { widgetCatalog } from '../src/main/desktop/widgets.ts';

const sink = {publish: json => process.stdout.write(json)};
const catalog = widgetCatalog(sink, () => true, error => { throw new Error(error); });
const scene = new Scene({ widget: catalog.adapter }, {});
const p = plan(d => d.widget('unread').title('Notes').content(w => {
  w.metric(d.state('unread', 0));
  w.list(['café', '東京']);
  w.link('Open', '/');
}));
const engine = new Engine(p, { sync: true, patch: ops => scene.patch('notes', ops) });
scene.apply('notes', p.ir.nodes, engine.start());
engine.setBase('state:unread', 3);
