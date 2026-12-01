const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

/* ---------- Servidor (Code.js) ---------- */
const madrid = (date, tz, pattern) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).map(x => [x.type, x.value]));
  if (pattern === 'dd/MM/yyyy') return p.day + '/' + p.month + '/' + p.year;
  if (pattern === 'yyyy-MM-dd HH:mm') return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute;
  return p.year + '-' + p.month + '-' + p.day;
};
const backend = vm.createContext({ console, Utilities: { formatDate: madrid, sleep() {} } });
vm.runInContext(fs.readFileSync('Code.js', 'utf8'), backend);
const run = code => vm.runInContext(code, backend);

// Dates, recomptes i noms
assert.equal(run("dataISO_('Mon Oct 19 2026 00:00:00 GMT+0200 (Hora d’estiu d’Europa central)')"), '2026-10-19');
assert.equal(run("dataISO_('24/10/2026')"), '2026-10-24');
assert.equal(run("dataISO_('31/02/2026')"), null);
assert.equal(run("dataISO_(new Date('2026-10-18T22:00:00Z'))"), '2026-10-19');
for (const [input, expected] of [[0, 0], ['0', 0], ['1.234', 1234], ['1 234', 1234], ['12 clics', null], ['1.2', null], [-5, null], ['', null]]) {
  backend.input = input; assert.equal(run('nombreClics_(input)'), expected);
}
assert.equal(run("nomApp_('https://felipsarroca.github.io/web/Modernisme/index.htmlEdita','elmodernisme')"), 'Modernisme');
assert.equal(run("nomApp_('https://felipsarroca.github.io/edu-apps/Ulisses/index.htmlEdita','ulisses')"), 'Ulisses');
assert.equal(run("netejaUrl_('https://example.org/Test/Edita')"), 'https://example.org/Test');
assert.equal(run("nomApp_('https://github.com/felipsarroca/util-apps/releases/download/v1/tool.exeEdita','descarregapp')"), 'Descarregapp');
// L'API dona hores UTC sense zona; a l'estiu Madrid és UTC+2 i a l'hivern UTC+1
assert.equal(run("dataHoraAPI_('2026-07-02T22:37:23.091400')"), '2026-07-03 00:37');
assert.equal(run("dataHoraAPI_('2026-11-02T11:37:23.091400')"), '2026-11-02 12:37');
assert.equal(run("dataHoraAPI_('')"), '');

// Esdeveniments
assert.deepEqual(JSON.parse(run("JSON.stringify(validaEsdeveniment_({date:'2026-11-03',alias:' ulisses ',text:'  Classroom   3r B '}))")),
  { date: '2026-11-03', alias: 'ulisses', text: 'Classroom 3r B' });
assert.throws(() => run("validaEsdeveniment_({date:'2026-02-30',text:'x'})"), /data/);
assert.throws(() => run("validaEsdeveniment_({date:'2026-11-03',text:''})"), /descripció/);
assert.throws(() => run("validaEsdeveniment_({date:'2026-11-03',alias:'<b>',text:'x'})"), /àlies/);

// Importació realista en memòria: dos enganxats el mateix dia, dates antigues,
// files omeses i errors abans d'esborrar l'origen.
const base = ['Nom de l’app', 'Nom de l’enllaç', 'Enllaç escurçat', 'URL de destinació', 'Estat'];
let saved = [base.concat('Mon Oct 19 2026 00:00:00 GMT+0200 (Hora d’estiu d’Europa central)'), ['Test', 'test', 'https://ja.cat/test', 'https://a/edu-apps/Test', 'Actiu', 10], ['Omesa', 'omesa', 'https://ja.cat/omesa', 'https://a/web/Omesa', 'Actiu', 4]];
let paste = [['Enllaç escurçat', 'Enllaç', 'Clics'], ['https://ja.cat/test', 'https://a/edu-apps/Test/Edita', '15']];
let cleared = false, details = null;
const chain = new Proxy({}, { get: (target, prop) => prop === 'setValues' ? v => { saved = JSON.parse(JSON.stringify(v)); return chain; } : () => chain });
const history = { getDataRange: () => ({ getValues: () => saved }), getRange: () => chain, setFrozenRows() {}, setFrozenColumns() {}, setColumnWidth() {}, setColumnWidths() {} };
const detailsChain = new Proxy({}, { get: (t, prop) => prop === 'setValues' ? v => { details = v; return detailsChain; } : () => detailsChain });
const detailsSheet = { clearContents() {}, getRange: () => detailsChain, setFrozenRows() {} };
backend.spreadsheet = { getSheetByName: name => name === 'Historial' ? history : name === 'Detalls API' ? detailsSheet : null, insertSheet: () => detailsSheet, toast() {} };
backend.rawSheet = { getDataRange: () => ({ getDisplayValues: () => paste, clearContent: () => { cleared = true; } }) };
backend.SpreadsheetApp = { flush() {}, openById: () => backend.spreadsheet };
backend.Utilities.formatDate = (d, tz, pattern) => pattern === 'dd/MM/yyyy' ? '24/10/2026' : pattern === 'yyyy-MM-dd' ? '2026-10-24' : madrid(d, tz, pattern);
assert.equal(run('importaCaptura_(spreadsheet,rawSheet)'), 1);
assert.equal(cleared, true); assert.equal(saved[0][5], '19/10/2026'); assert.equal(saved[0][6], '24/10/2026');
assert.equal(saved.find(r => r[1] === 'omesa')[5], 4);
cleared = false; paste[1][2] = '17'; run('importaCaptura_(spreadsheet,rawSheet)');
assert.equal(saved[0].length, 7); assert.equal(saved.find(r => r[1] === 'test')[6], 17);
cleared = false; paste.push(paste[1]); assert.throws(() => run('importaCaptura_(spreadsheet,rawSheet)'), /duplicat/); assert.equal(cleared, false);
paste.pop(); paste[1][2] = 'error 12'; assert.throws(() => run('importaCaptura_(spreadsheet,rawSheet)'), /numèric/); assert.equal(cleared, false);

// Captura des de l'API: paginació, límit 429 amb reintent, estat inactiu i detalls
const apiLinks = [
  { id: 1, alias: 'test', url: 'https://a/edu-apps/Test/', enabled: true, created_at: '2025-11-02T11:00:00' },
  { id: 2, alias: 'nova', url: 'https://a/jocs/Nova/', enabled: false, created_at: '2026-10-20T08:00:00' }
];
const calls = { list: [], info: 0, throttled: false };
const response = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
backend.PropertiesService = { getScriptProperties: () => ({ getProperty: () => 'clau-de-prova' }) };
backend.LockService = { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) };
backend.UrlFetchApp = {
  fetch(url, options) {
    assert.equal(options.headers['X-API-Key'], 'clau-de-prova');
    calls.list.push(url);
    return response(200, url.includes('skip=0') ? apiLinks : []);
  },
  fetchAll(requests) {
    return requests.map(r => {
      calls.info++;
      if (r.url.endsWith('/info/2') && !calls.throttled) { calls.throttled = true; return response(429, {}); }
      return response(200, r.url.endsWith('/info/1') ? { clicks: 25, last_click: '2026-10-23T10:00:00' } : { clicks: 3, last_click: null });
    });
  }
};
assert.equal(run('capturaAPI()'), 2);
assert.equal(calls.list.length, 1, 'una pàgina incompleta acaba la paginació');
assert.equal(calls.info, 3, 'el 429 es reintenta');
assert.equal(saved.find(r => r[1] === 'test')[6], 25);
const nova = saved.find(r => r[1] === 'nova');
assert.deepEqual(nova.slice(0, 5), ['Nova', 'nova', 'https://ja.cat/nova', 'https://a/jocs/Nova', 'Inactiu']);
assert.equal(nova[6], 3);
assert.equal(saved.find(r => r[1] === 'omesa')[5], 4, 'els enllaços que ja no són a l’API es conserven');
assert.deepEqual(JSON.parse(JSON.stringify(details[1].slice(0, 5))), ['https://ja.cat/test', '1', '2025-11-02 12:00', '2026-10-23 12:00', 'Sí']);
assert.equal(details[2][3], '');
backend.UrlFetchApp.fetch = () => response(401, {});
assert.throws(() => run('capturaAPI()'), /no està connectat/);

// Resum setmanal amb el mateix criteri que el dashboard
backend.week = {
  dates: ['2026-10-19', '2026-10-24', '2026-10-27', '2026-10-30'],
  links: [
    { id: 'ja.cat/a', app: 'A', alias: 'a', snapshots: [10, 20, 26, 30] },
    { id: 'ja.cat/b', app: 'B', alias: 'b', snapshots: [5, 5, 5, 5] },
    { id: 'ja.cat/c', app: 'C', alias: 'c', snapshots: [null, null, 2, 1] }
  ],
  details: { 'ja.cat/b': { lastClick: '2026-09-01 10:00', createdAt: '2025-11-02 12:00' }, 'ja.cat/a': { lastClick: '2026-10-30 10:00' } },
  events: [{ date: '2026-10-28', text: 'Classroom' }, { date: '2026-10-01', text: 'Antic' }]
};
const summary = JSON.parse(run("JSON.stringify(resumSetmanal_(week,'2026-10-31'))"));
assert.equal(summary.from, '2026-10-24');
assert.equal(summary.growth, 20, 'inclou el primer dia i exclou la baixada de C');
assert.equal(summary.total, 36);
assert.deepEqual(summary.top.map(r => r.app), ['A']);
assert.deepEqual(summary.dormant, ['B']);
assert.deepEqual(summary.events.map(e => e.text), ['Classroom']);
assert.match(run("correuResum_(resumSetmanal_(week,'2026-10-31'),'https://exemple/exec')"), /\+20<\/b> clics nous/);

/* ---------- Client (Dashboard.html) ---------- */
const html = fs.readFileSync('Dashboard.html', 'utf8');
const js = html.match(/<script>\s*('use strict';[\s\S]*?)<\/script>/)[1].replace(/\s*init\(\);\s*$/, '');
const client = vm.createContext({ console, Intl, URL, document: { getElementById: () => ({}) } });
vm.runInContext(js, client);
const evaluate = code => vm.runInContext(code, client);
client.raw = { dates: ['2026-10-23', '2026-10-19', '2026-10-24'], links: [{ app: 'Test', alias: 'test', destination: 'https://a/edu-apps/Test', snapshots: [15, 10, 20] }, { app: 'Test', alias: 'other', destination: 'https://a/web/Other', snapshots: [null, null, 7] }] };
evaluate("prepare(raw);state.from='2026-10-23';state.to='2026-10-24'");
assert.equal(evaluate('appsSummary(state.links).reduce((n,a)=>n+a.growth,0)'), 10);
assert.equal(evaluate('appsSummary(state.links).length'), 2);
assert.equal(evaluate('appsSummary(state.links)[1].measured'), false);
// 10 clics entre el 19 i el 24 d'octubre: 2 per dia
assert.equal(evaluate('appsSummary(state.links)[0].rate'), 2);
client.raw = { dates: ['2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23'], links: [{ app: 'Reset', snapshots: [100, null, 110, 2, 5] }] };
evaluate("prepare(raw);state.from='2026-10-19';state.to='2026-10-23'");
assert.equal(evaluate('appsSummary(state.links)[0].growth'), 13);
assert.equal(evaluate('appsSummary(state.links)[0].total'), 5);
assert.equal(evaluate('state.links[0].resets.length'), 1);
assert.equal(evaluate("valueAt(state.links[0],'2026-10-20')"), 100);
evaluate("state.from='2026-10-23';state.to='2026-10-23'");
assert.equal(evaluate('appsSummary(state.links)[0].growth'), 3);

// Clics per dia per grup: la primera captura no té interval
client.raw = { dates: ['2026-10-19', '2026-10-24', '2026-10-26'], links: [{ id: 'ja.cat/x', app: 'X', alias: 'x', destination: 'https://a/jocs/X', snapshots: [0, 10, 13] }] };
evaluate("prepare(raw);state.from='2026-10-19';state.to='2026-10-26';state.group='day'");
assert.deepEqual(JSON.parse(evaluate('JSON.stringify(buckets().map(b=>sumRate(state.links,b)))')), [null, 2, 1.5]);
// Setmanes de dilluns: la primera (19–24) cobreix 5 dies; la segona, del 24 al 26
evaluate("state.group='week'");
assert.deepEqual(JSON.parse(evaluate('JSON.stringify(buckets().map(b=>[bucketDays(b),sumRate(state.links,b)]))')), [[5, 2], [2, 1.5]]);
evaluate("state.group='day'");

// Enllaços adormits a partir de l'últim clic de l'API
client.raw = { dates: ['2026-10-19', '2026-10-24'], details: { 'ja.cat/a': { lastClick: '2026-09-01 10:00', enabled: true }, 'ja.cat/b': { lastClick: '2026-10-20 10:00', enabled: true }, 'ja.cat/c': { lastClick: null, createdAt: '2026-08-01 10:00', enabled: true }, 'ja.cat/d': { lastClick: null, createdAt: '2026-08-01 10:00', enabled: false } },
  links: ['a', 'b', 'c', 'd', 'e'].map(k => ({ id: 'ja.cat/' + k, app: k.toUpperCase(), alias: k, destination: 'https://a/edu-apps/' + k, snapshots: [1, 2] })) };
evaluate('prepare(raw)');
assert.deepEqual(JSON.parse(evaluate("JSON.stringify(dormantLinks(state.links,'2026-10-31').map(x=>[x.l.alias,x.idle,x.never]))")), [['c', 91, true], ['a', 60, false]]);

// CSV: separador «;», decimals amb coma i cel·les amb cometes escapades
evaluate("state.from='2026-10-19';state.to='2026-10-24';state.links[0].app='A; \"especial\"'");
const csv = evaluate('csvText(appsSummary(state.links))');
assert.ok(csv.startsWith('﻿Aplicació;Àlies;'));
assert.match(csv, /\r\n"A; ""especial""";a;/);
assert.match(csv, /;0,2;2026-10-19;2026-10-24;2026-09-01 10:00/);

// Esdeveniments: filtre del període
client.raw.events = [{ date: '2026-10-20', alias: 'a', text: 'Dins' }, { date: '2026-10-01', alias: '', text: 'Fora' }];
evaluate('prepare(raw)');
assert.deepEqual(JSON.parse(evaluate('JSON.stringify(eventsInPeriod().map(e=>e.text))')), ['Dins']);

// Controls nous: períodes inclusius, límits incomplets, cobertura parcial i recuperació.
client.raw = { dates: ['2026-10-01','2026-10-03','2026-10-04','2026-10-05'], links: [
  { id:'ja.cat/a',app:'A',destination:'',snapshots:[1,5,5,6] },
  { id:'ja.cat/b',app:'B',destination:'',snapshots:[9,10,null,2] }
] };
evaluate("prepare(raw);state.from='2026-10-04';state.to='2026-10-05'");
assert.equal(evaluate('compareLink(state.links[0],state.from,state.to).diff'),-3);
assert.equal(evaluate('compareLink(state.links[1],state.from,state.to).diff'),null);
assert.equal(evaluate("dayStats(state.links,'2026-10-02').value"),null);
assert.equal(evaluate("dayStats(state.links,'2026-10-03').multi"),true);
assert.equal(evaluate("dayStats(state.links,'2026-10-04').value"),0);
assert.equal(evaluate("dayStats(state.links,'2026-10-04').partial"),true);
assert.equal(evaluate("windowStats(state.links[0],'2026-10-03','2026-10-04').complete"),false);
client.raw={dates:['2026-09-01','2026-10-01','2026-10-02'],links:[{id:'ja.cat/a',app:'A',destination:'',snapshots:[5,5,8]}]};
evaluate('prepare(raw)');
assert.equal(evaluate("reactivation(state.links[0],'2026-10-03').d"),'2026-10-02');
assert.equal(evaluate("reactivation(state.links[0],'2026-10-18')"),null);
const prefs=new Map();
backend.PropertiesService.getUserProperties=()=>({setProperty:(k,v)=>prefs.set(k,v),deleteProperty:k=>prefs.delete(k)});
run("desaEtiquetes('ja.cat/a',{subject:' Matemàtiques ',course:'4t'})");
assert.equal(JSON.parse(prefs.get('labels:ja.cat/a')).subject,'Matemàtiques');
run("desaVista({name:'4t',fields:{course:'4t'},cats:['edu'],preset:'30',from:'2026-10-01',to:'2026-10-30'})");
assert.deepEqual(JSON.parse(prefs.get('view:4t')).cats,['edu']);
run("eliminaVista('4t')");
assert.ok(prefs.has('labels:ja.cat/a')&&!prefs.has('view:4t'));
console.log('Comparació, calendari, reactivacions, etiquetes i vistes: OK');

// El calendari exposa els líders, els empats i els esdeveniments abans d’obrir una data.
const calendarElements = new Map();
client.document.getElementById = id => {
  if (!calendarElements.has(id)) calendarElements.set(id, {});
  return calendarElements.get(id);
};
client.raw = { dates:['2026-10-01','2026-10-03','2026-10-04'], links:[
  {id:'ja.cat/a',app:'Atles',alias:'a',destination:'',snapshots:[1,6,6]},
  {id:'ja.cat/b',app:'Mapes',alias:'b',destination:'',snapshots:[2,7,7]}
], events:[{date:'2026-10-03',alias:'a',text:'Classe de geografia'}] };
evaluate("prepare(raw);state.from='2026-10-01';state.to='2026-10-04';renderCalendar()");
const grid = calendarElements.get('monthGrid').innerHTML;
assert.match(grid,/Atles \/ Mapes · 5 cadascun/);
assert.match(grid,/Classe de geografia/);
assert.match(grid,/Sense captura/);
assert.match(grid,/Diversos dies/);
assert.match(grid,/0 clics/);
assert.match(calendarElements.get('monthSummary').innerHTML,/Atles \/ Mapes/);
evaluate("state.from='2026-10-04';renderCalendar()");
assert.doesNotMatch(calendarElements.get('monthSummary').innerHTML,/Atles|Mapes/);

/* ---------- Dades reals locals (opcional) ---------- */
if (fs.existsSync('.local/history.json')) {
  backend.rows = JSON.parse(fs.readFileSync('.local/history.json', 'utf8'));
  const data = run('dashboardFromValues_(rows)');
  assert.ok(data.dates.length >= 5); assert.ok(data.links.length >= 58); assert.equal(data.warnings.length, 0);
  client.raw = JSON.parse(JSON.stringify(data));
  evaluate('prepare(raw);state.from=state.dates[0];state.to=state.dates.at(-1)');
  const totals = JSON.parse(evaluate('JSON.stringify({total:appsSummary(state.links).reduce((n,a)=>n+a.total,0),growth:appsSummary(state.links).reduce((n,a)=>n+a.growth,0)})'));
  console.log('Historial real:', totals);
  fs.writeFileSync('.local/dashboard-data.json', JSON.stringify(data));
  // Simulació local dels callbacks d’Apps Script. Les preferències persisteixen en recarregar.
  const shim = `<script>
    const read=(key,fallback)=>JSON.parse(localStorage.getItem('preview:'+key)||JSON.stringify(fallback));
    const put=(key,value)=>{localStorage.setItem('preview:'+key,JSON.stringify(value));return value};
    window.google={script:{run:{withSuccessHandler(ok){return {withFailureHandler(fail){return {
      getDashboardData(){fetch('/dashboard-data.json').then(r=>r.json()).then(data=>ok({...data,labels:read('labels',data.labels||{}),views:read('views',data.views||[]),events:read('events',data.events||[])})).catch(fail)},
      desaEtiquetes(id,fields){put('labels',{...read('labels',{}),[id]:fields});ok(fields)},
      desaVista(view){put('views',read('views',[]).filter(v=>v.name!==view.name).concat(view));ok(view)},
      eliminaVista(name){put('views',read('views',[]).filter(v=>v.name!==name));ok(true)},
      afegeixEsdeveniment(e){ok(put('events',read('events',[]).concat(e)))},
      eliminaEsdeveniment(e){ok(put('events',read('events',[]).filter(x=>x.date!==e.date||x.alias!==e.alias||x.text!==e.text)))},
      capturaDesDelDashboard(){this.getDashboardData()}
    }}}}}}};
  </script>`;
  fs.writeFileSync('.local/preview.html', html.replace(/<script>\s*'use strict';/, shim + "<script>\n'use strict';"));
}
console.log('Proves de dates, API, importació, esdeveniments, resum, ritme diari, adormits, CSV i reinicis: OK');
