// The board the contract checks use: two declared types, string docs, a run picker.
const request = tap.type('pantry.request', {
  doc: `One per HTTP request pantry serves.

Sent by the request middleware after the response is written.`,
  run: 'required',
  fields: {
    route:  { type: 'string', doc: 'Express route pattern, not the URL', example: '/items/:id' },
    ms:     { type: 'number', unit: 'ms', doc: 'time in the handler, without the network' },
    status: { type: 'int', doc: 'HTTP status sent; 409 is a refusal, not an error' },
  },
})
const mem = tap.type('proc.mem').doc('Memory of the service, sampled every 2 s')
  .field('rss_mb', { type: 'number', unit: 'MB' })
  .field('heap_used_mb', { type: 'number', unit: 'MB', doc: 'after the last GC' })
const run = param.select('run', tap.runs().latest(20), { default: 'latest' })
const reqs = tap.events(request).run(run)
dash('pantry')
  .title('pantry: live service')
  .doc(`Answers: is pantry healthy right now, and did the last change make it faster?

Read p95 per route first; errors are 5xx only.`)
  .params(run)
  .view(ui.grid(
    ui.stat(reqs.count()).label('requests').doc('Requests in the selected run').id('n'),
    ui.stat(reqs.where(e => e.data.status.gte(500)).count()).label('errors').id('errors'),
    ui.chart.line(reqs.bucket('10s').agg({ p95: e => e.data.ms.p(95) })).x('t').y('p95').id('p95'),
    ui.table(reqs.groupBy(e => ({ route: e.data.route })).agg({ n: x.count(), p95: e => e.data.ms.p(95) })).id('routes'),
    ui.chart.line(tap.events(mem).bucket('10s').agg({ rss: e => e.data.rss_mb.max() })).x('t').y('rss').id('memory'),
  ))
  .register()
