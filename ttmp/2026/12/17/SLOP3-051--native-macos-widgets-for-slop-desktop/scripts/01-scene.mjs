// Run from repo root with Node's TypeScript support.
const {plan, Engine} = await import(process.cwd() + '/web/desktop-api/src/index.ts');
const {Scene} = await import(process.cwd() + '/desktop/src/main/desktop/scene.ts');
const show = (env,id) => {console.log(id,env.props(id)); return id};
const scene = new Scene({tray:{create:show,update:show,destroy:()=>console.log('removed')}},{});
const p = plan(d => d.tray('notes').icon('i.png').badge(d.state('unread',0)));
const e = new Engine(p,{sync:true,patch:ops=>scene.patch('notes',ops)});
scene.apply('notes',p.ir.nodes,e.start());
for (const n of [3,3,0]) e.setBase('state:unread',n);
scene.remove('notes');
