/**
 * Seguiment de ja.cat.
 * - Captura automàtica: llegeix els recomptes de l'API de ja.cat (activador diari).
 * - Captura manual: importa la còpia enganxada a la pestanya «Buidat».
 * Totes dues vies escriuen a «Historial» amb el mateix format.
 */
const CONFIG = {
  spreadsheetId: '13-HXfDKeUGmptFUqbsXikiX2MUKEE6UTRVO4TatkL-M',
  rawSheet: 'Buidat',
  historySheet: 'Historial',
  eventsSheet: 'Esdeveniments',
  detailsSheet: 'Detalls API',
  timeZone: 'Europe/Madrid',
  baseHeaders: ['Nom de l’app', 'Nom de l’enllaç', 'Enllaç escurçat', 'URL de destinació', 'Estat'],
  eventHeaders: ['Data', 'Àlies (opcional)', 'Descripció'],
  detailHeaders: ['Enllaç escurçat', 'Id', 'Creat', 'Últim clic', 'Actiu', 'Consultat'],
  api: { base: 'https://servei.ja.cat', shortBase: 'https://ja.cat/', keyProperty: 'JACAT_API_KEY', pageSize: 100, perSecond: 4 },
  captureHour: 23,
  summaryHour: 8,
  dormantDays: 30
};

/* ------------------------------------------------------------------ */
/* Web app                                                              */
/* ------------------------------------------------------------------ */

/** Serveix el dashboard privat des del mateix full de seguiment. */
function doGet() {
  const page = HtmlService.createHtmlOutputFromFile('Dashboard')
    .setTitle('Seguiment de ja.cat')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
  try {
    page.setFaviconUrl('https://felipsarroca.github.io/index/SeguimentJaCat/favicon.png?v=atelier-20261019');
  } catch (error) {
    console.warn('El favicon no està disponible; es mostra el dashboard igualment.');
  }
  return page;
}

/** Retorna captures, esdeveniments i detalls de l'API per al dashboard. */
function getDashboardData() {
  const spreadsheet = full_();
  const history = spreadsheet.getSheetByName(CONFIG.historySheet);
  const data = history && history.getLastRow() >= 2 && history.getLastColumn() > CONFIG.baseHeaders.length
    ? dashboardFromValues_(history.getDataRange().getValues())
    : { dates: [], links: [], warnings: [], updatedAt: new Date().toISOString() };
  const preferences = PropertiesService.getUserProperties().getProperties();
  data.labels = {};
  data.views = [];
  Object.keys(preferences).forEach(function (key) {
    if (key.startsWith('labels:')) data.labels[key.slice(7)] = JSON.parse(preferences[key]);
    if (key.startsWith('view:')) data.views.push(JSON.parse(preferences[key]));
  });
  data.events = llegeixEsdeveniments_(spreadsheet);
  data.details = llegeixDetalls_(spreadsheet);
  data.automation = estatAutomatitzacions_();
  return data;
}

// Cada enllaç i cada vista tenen una clau pròpia per preservar les edicions independents.
function textFiltre_(value, limit) {
  const text = String(value || '').trim();
  if (text.length > limit) throw new Error('El text és massa llarg.');
  return text;
}

function campsDocents_(input) {
  const fields = {};
  ['subject', 'course', 'project'].forEach(function (key) {
    fields[key] = textFiltre_(input && input[key], 64);
  });
  return fields;
}

function desaEtiquetes(id, input) {
  if (!id || id !== clauEnllac_(id) || id.length > 200) throw new Error('Enllaç desconegut.');
  const fields = campsDocents_(input);
  const props = PropertiesService.getUserProperties();
  if (Object.values(fields).some(Boolean)) props.setProperty('labels:' + id, JSON.stringify(fields));
  else props.deleteProperty('labels:' + id);
  return fields;
}

function desaVista(input) {
  const name = textFiltre_(input.name, 60);
  if (!name) throw new Error('Posa un nom a la vista.');
  const cats = ['edu', 'util', 'jocs', 'web', 'altres'].filter(c => input.cats.includes(c));
  if (!cats.length) throw new Error('Tria una categoria.');
  const preset = String(input.preset);
  if (!['all','7','30','90','365','custom'].includes(preset)) throw new Error('Període desconegut.');
  const from = dataISO_(input.from), to = dataISO_(input.to);
  if (!from || !to || from > to) throw new Error('Revisa el període.');
  const view = {name, cats, preset, from, to, fields: campsDocents_(input.fields)};
  PropertiesService.getUserProperties().setProperty('view:' + name, JSON.stringify(view));
  return view;
}

function eliminaVista(name) {
  PropertiesService.getUserProperties().deleteProperty('view:' + textFiltre_(name, 60));
  return true;
}

/** Captura des del dashboard i retorna les dades actualitzades. */
function capturaDesDelDashboard() {
  capturaAPI();
  return getDashboardData();
}

/** Desa un esdeveniment des del dashboard. */
function afegeixEsdeveniment(event) {
  const clean = validaEsdeveniment_(event);
  const spreadsheet = full_();
  const sheet = fullEsdeveniments_(spreadsheet);
  const row = sheet.getLastRow() + 1;
  sheet.getRange(row, 1, 1, 3).setNumberFormat('@')
    .setValues([[isoACatala_(clean.date), clean.alias, clean.text]]);
  return llegeixEsdeveniments_(spreadsheet);
}

/** Elimina l'esdeveniment que coincideix exactament amb data, àlies i text. */
function eliminaEsdeveniment(event) {
  const clean = validaEsdeveniment_(event);
  const spreadsheet = full_();
  const sheet = spreadsheet.getSheetByName(CONFIG.eventsSheet);
  if (sheet && sheet.getLastRow() >= 2) {
    const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getValues();
    for (let i = rows.length - 1; i >= 0; i--) {
      if (dataISO_(rows[i][0]) === clean.date && String(rows[i][1] || '').trim() === clean.alias &&
          String(rows[i][2] || '').trim() === clean.text) {
        sheet.deleteRow(i + 2);
        break;
      }
    }
  }
  return llegeixEsdeveniments_(spreadsheet);
}

/* ------------------------------------------------------------------ */
/* Lectura de l'historial                                               */
/* ------------------------------------------------------------------ */

/** Accepta dates natives, ISO, catalanes i els textos Date.toString de l'importador antic. */
function dataISO_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) return Utilities.formatDate(value, CONFIG.timeZone, 'yyyy-MM-dd');
  const s = String(value || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return validaData_(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return validaData_(+m[3], +m[2], +m[1]);
  m = s.match(/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2}) (\d{4})\b/);
  return m ? validaData_(+m[3], 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').indexOf(m[1]) + 1, +m[2]) : null;
}

function validaData_(y, m, d) {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
    ? String(y).padStart(4, '0') + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0') : null;
}

function isoACatala_(iso) {
  return iso.slice(8) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4);
}

function dashboardFromValues_(values) {
  const warnings = [];
  const columns = values[0].slice(CONFIG.baseHeaders.length).map(function (v, i) {
    const date = dataISO_(v);
    if (!date) warnings.push('Columna ' + (i + 6) + ': data no reconeguda.');
    return { date: date, index: i + CONFIG.baseHeaders.length };
  }).filter(function (c) { return c.date; }).sort(function (a, b) { return a.date.localeCompare(b.date) || a.index - b.index; });
  const dates = Array.from(new Set(columns.map(function (c) { return c.date; })));
  if (dates.length < columns.length) warnings.push('Hi ha dates duplicades: es pren l’últim valor no buit de cada dia.');
  const seen = new Set();
  const links = values.slice(1).filter(function (row) { return row[2]; }).map(function (row) {
    const id = clauEnllac_(row[2]);
    if (seen.has(id)) throw new Error('Historial conté un enllaç duplicat: ' + row[2]);
    seen.add(id);
    const snapshots = dates.map(function (date) {
      let result = null;
      columns.filter(function (c) { return c.date === date; }).forEach(function (c) {
        const raw = row[c.index];
        if (raw === '' || raw == null) return;
        const n = nombreClics_(raw);
        if (n === null) warnings.push('Recompte invàlid: ' + row[1] + ', ' + date + '.');
        else result = n;
      });
      return result;
    });
    const destination = netejaUrl_(row[3]);
    return {
      id: id, app: nomApp_(destination, row[1]), alias: String(row[1] || ''),
      shortUrl: String(row[2] || ''), destination: destination,
      state: String(row[4] || ''), snapshots: snapshots
    };
  });
  return { dates: dates, links: links, warnings: warnings, updatedAt: new Date().toISOString() };
}

function llegeixEsdeveniments_(spreadsheet) {
  const sheet = spreadsheet.getSheetByName(CONFIG.eventsSheet);
  if (!sheet || sheet.getLastRow() < 2) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getValues().map(function (row) {
    return { date: dataISO_(row[0]), alias: String(row[1] || '').trim(), text: String(row[2] || '').trim() };
  }).filter(function (e) { return e.date && e.text; })
    .sort(function (a, b) { return a.date.localeCompare(b.date); });
}

function llegeixDetalls_(spreadsheet) {
  const sheet = spreadsheet.getSheetByName(CONFIG.detailsSheet);
  const result = {};
  if (!sheet || sheet.getLastRow() < 2) return result;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, CONFIG.detailHeaders.length).getDisplayValues().forEach(function (row) {
    const key = clauEnllac_(row[0]);
    if (key) result[key] = { createdAt: row[2] || null, lastClick: row[3] || null, enabled: row[4] !== 'No', checkedAt: row[5] || null };
  });
  return result;
}

function validaEsdeveniment_(event) {
  const date = dataISO_(event && event.date);
  const text = String((event && event.text) || '').replace(/\s+/g, ' ').trim();
  const alias = String((event && event.alias) || '').trim();
  if (!date) throw new Error('La data de l’esdeveniment no és vàlida.');
  if (!text || text.length > 140) throw new Error('La descripció ha de tenir entre 1 i 140 caràcters.');
  if (!/^[\w.-]{0,64}$/.test(alias)) throw new Error('L’àlies no és vàlid.');
  return { date: date, alias: alias, text: text };
}

/* ------------------------------------------------------------------ */
/* Menú i captura manual                                                */
/* ------------------------------------------------------------------ */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Seguiment ja.cat')
    .addItem('Captura ara des de l’API', 'capturaAPI')
    .addItem('Processa la còpia de Buidat', 'processaBuidat')
    .addSeparator()
    .addItem('Configura la clau de ja.cat…', 'configuraClau')
    .addItem('Activa la captura diària', 'activaCapturaDiaria')
    .addItem('Activa el resum setmanal per correu', 'activaResumSetmanal')
    .addItem('Envia el resum setmanal ara', 'enviaResumSetmanal')
    .addItem('Desactiva les automatitzacions', 'desactivaAutomatitzacions')
    .addToUi();
}

/** S’executa automàticament quan s’enganxa una captura nova començant a A1. */
function onEdit(e) {
  if (!e || !e.range) return;
  const range = e.range;
  const sheet = range.getSheet();
  if (sheet.getName() !== CONFIG.rawSheet) return;
  if (range.getRow() !== 1 || range.getColumn() !== 1) return;
  if (normalitza_(sheet.getRange(1, 1).getDisplayValue()) !== 'enllac escurcat') return;
  processaBuidat();
}

/** Importació manual de la captura que hi ha a «Buidat». */
function processaBuidat() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  ambBloqueig_(function () {
    const raw = spreadsheet.getSheetByName(CONFIG.rawSheet);
    if (!raw) throw new Error('No existeix la pestanya «Buidat».');
    const imported = importaCaptura_(spreadsheet, raw);
    avisa_(spreadsheet, 'Captura guardada: ' + imported + ' enllaços. La pestanya Buidat s’ha buidat.');
  }, function (error) {
    avisa_(spreadsheet, 'No s’ha pogut importar. Les dades de Buidat es conserven. ' + error.message, true);
  });
}

function importaCaptura_(spreadsheet, raw) {
  const input = raw.getDataRange().getDisplayValues();
  if (input.length < 2) throw new Error('Buidat no conté cap fila de dades.');

  const columns = indexaCapcaleres_(input[0]);
  ['enllac escurcat', 'enllac', 'clics'].forEach(function (name) {
    if (columns[name] === undefined) throw new Error('Falta la columna «' + name + '».');
  });

  const incoming = [];
  for (let i = 1; i < input.length; i++) {
    const row = input[i];
    const shortUrl = valor_(row, columns['enllac escurcat']);
    if (!shortUrl) continue;
    const clicks = nombreClics_(valor_(row, columns['clics']));
    if (clicks === null) throw new Error('El recompte de clics de la fila ' + (i + 1) + ' no és numèric.');
    incoming.push(element_(shortUrl, valor_(row, columns['enllac']),
      columns['estat'] === undefined ? '' : valor_(row, columns['estat']), clicks, 'la fila ' + (i + 1)));
  }
  desaCaptura_(spreadsheet, incoming);
  // Només esborrem la còpia un cop l’historial s’ha escrit correctament.
  raw.getDataRange().clearContent();
  return incoming.length;
}

/** Normalitza un enllaç d'entrada, vingui de Buidat o de l'API. */
function element_(shortUrl, destination, state, clicks, origin) {
  return {
    key: clauEnllac_(shortUrl), shortUrl: shortUrl, alias: aliasDe_(shortUrl),
    destination: netejaUrl_(destination), state: state,
    app: nomApp_(destination, aliasDe_(shortUrl)), clicks: clicks, origin: origin
  };
}

/** Escriu una captura a l'Historial: una columna per dia, files ordenades per app i àlies. */
function desaCaptura_(spreadsheet, incoming) {
  if (!incoming.length) throw new Error('No he trobat cap enllaç per importar.');
  const incomingKeys = new Set();
  incoming.forEach(function (item) {
    if (incomingKeys.has(item.key)) {
      throw new Error('L’enllaç escurçat de ' + item.origin + ' està duplicat: ' + item.shortUrl);
    }
    incomingKeys.add(item.key);
  });

  const history = spreadsheet.getSheetByName(CONFIG.historySheet) || spreadsheet.insertSheet(CONFIG.historySheet);
  const existing = history.getDataRange().getValues();
  const headers = existing.length && existing[0].some(function (v) { return v !== ''; })
    ? existing[0].map(function (v, i) {
      if (i < CONFIG.baseHeaders.length) return String(v);
      const iso = dataISO_(v);
      if (!iso) throw new Error('Data no reconeguda a la columna ' + (i + 1) + '. No s’ha desat res.');
      return isoACatala_(iso);
    })
    : CONFIG.baseHeaders.slice();
  if (headers.length < CONFIG.baseHeaders.length ||
      CONFIG.baseHeaders.some(function (header, i) { return headers[i] !== header; })) {
    throw new Error('Les capçaleres de Historial no coincideixen amb l’estructura esperada.');
  }

  const today = Utilities.formatDate(new Date(), CONFIG.timeZone, 'dd/MM/yyyy');
  let dateColumn = headers.indexOf(today);
  const newColumn = dateColumn < 0;
  if (newColumn) {
    headers.push(today);
    dateColumn = headers.length - 1;
  }

  const rowsByKey = new Map();
  for (let i = 1; i < existing.length; i++) {
    const previous = existing[i].slice();
    while (previous.length < headers.length) previous.push('');
    const key = clauEnllac_(String(previous[2] || ''));
    if (!key) continue;
    if (rowsByKey.has(key)) {
      throw new Error('Historial conté més d’una fila per a l’enllaç ' + String(previous[2] || '') + '. No s’ha desat res.');
    }
    rowsByKey.set(key, previous);
  }

  // Només es canvien els enllaços presents; les files omeses conserven el valor del dia.
  incoming.forEach(function (item) {
    let row = rowsByKey.get(item.key);
    if (!row) {
      row = new Array(headers.length).fill('');
      rowsByKey.set(item.key, row);
    }
    while (row.length < headers.length) row.push('');
    row[0] = item.app;
    row[1] = item.alias;
    row[2] = item.shortUrl;
    row[3] = item.destination;
    row[4] = item.state;
    row[dateColumn] = item.clicks;
  });

  const orderedRows = Array.from(rowsByKey.values()).sort(function (a, b) {
    return String(a[0] || '').localeCompare(String(b[0] || ''), 'ca') ||
      String(a[1] || '').localeCompare(String(b[1] || ''), 'ca');
  });
  const output = [headers].concat(orderedRows);
  const dataColumns = headers.length - CONFIG.baseHeaders.length;
  history.getRange(1, CONFIG.baseHeaders.length + 1, 1, dataColumns).setNumberFormat('@');
  history.getRange(1, 1, output.length, headers.length).setValues(output);
  history.getRange(2, CONFIG.baseHeaders.length + 1, Math.max(output.length - 1, 1), dataColumns).setNumberFormat('#,##0');
  if (existing.length <= 1 || newColumn) formataHistorial_(history, headers.length);
  SpreadsheetApp.flush();
  return incoming.length;
}

/** El format només s'aplica en crear el full o afegir una columna de dia. */
function formataHistorial_(history, width) {
  history.setFrozenRows(1);
  history.setFrozenColumns(CONFIG.baseHeaders.length);
  history.getRange(1, 1, 1, width)
    .setFontWeight('bold').setBackground('#17324D').setFontColor('#FFFFFF').setWrap(true);
  [190, 170, 210, 320, 85].forEach(function (w, i) { history.setColumnWidth(i + 1, w); });
  if (width > CONFIG.baseHeaders.length) {
    history.setColumnWidths(CONFIG.baseHeaders.length + 1, width - CONFIG.baseHeaders.length, 100);
    history.getRange(1, CONFIG.baseHeaders.length + 1, 1, width - CONFIG.baseHeaders.length).setHorizontalAlignment('center');
  }
}

/* ------------------------------------------------------------------ */
/* Captura automàtica des de l'API de ja.cat                            */
/* ------------------------------------------------------------------ */

/** Llegeix tots els enllaços i els seus clics i en desa la captura del dia. */
function capturaAPI() {
  const spreadsheet = full_();
  let count = 0;
  ambBloqueig_(function () {
    const key = clauAPI_();
    const links = llistaEnllacosAPI_(key);
    const infos = infoEnllacosAPI_(key, links);
    const incoming = links.map(function (link, i) {
      return element_(CONFIG.api.shortBase + link.alias, link.url, link.enabled ? 'Actiu' : 'Inactiu',
        infos[i].clicks, 'l’API (' + link.alias + ')');
    });
    desaCaptura_(spreadsheet, incoming);
    desaDetalls_(spreadsheet, links, infos);
    count = incoming.length;
    avisa_(spreadsheet, 'Captura de l’API guardada: ' + count + ' enllaços.');
  }, function (error) {
    avisa_(spreadsheet, 'No s’ha pogut capturar des de l’API. ' + error.message, true);
  });
  return count;
}

function clauAPI_() {
  const key = PropertiesService.getScriptProperties().getProperty(CONFIG.api.keyProperty);
  if (!key) throw new Error('ja.cat no està connectat: configura la clau des del menú «Seguiment ja.cat».');
  return key;
}

function opcionsAPI_(key) {
  return { method: 'get', muteHttpExceptions: true, headers: { 'X-API-Key': key, Accept: 'application/json' } };
}

/** Petició per a UrlFetchApp.fetchAll (inclou la URL). */
function peticioAPI_(key, path) {
  const request = opcionsAPI_(key);
  request.url = CONFIG.api.base + path;
  return request;
}

function obteAPI_(key, path) {
  return UrlFetchApp.fetch(CONFIG.api.base + path, opcionsAPI_(key));
}

function respostaAPI_(response, what) {
  const code = response.getResponseCode();
  if (code === 401 || code === 403) throw new Error('ja.cat no està connectat (' + code + '). Revisa la clau.');
  if (code === 429) return null;
  if (code < 200 || code >= 300) throw new Error('L’API de ja.cat ha respost ' + code + ' en llegir ' + what + '.');
  return JSON.parse(response.getContentText());
}

function llistaEnllacosAPI_(key) {
  const all = [];
  for (let skip = 0; skip < 5000; skip += CONFIG.api.pageSize) {
    let page = null;
    for (let attempt = 0; attempt < 3 && page === null; attempt++) {
      if (attempt) Utilities.sleep(1500 * attempt);
      page = respostaAPI_(obteAPI_(key, '/urls?skip=' + skip + '&limit=' + CONFIG.api.pageSize), 'la llista d’enllaços');
    }
    if (page === null) throw new Error('L’API de ja.cat limita les peticions (429). Torna-ho a provar més tard.');
    if (!Array.isArray(page)) throw new Error('L’API de ja.cat ha retornat una llista inesperada.');
    page.forEach(function (link) {
      if (link && link.id != null && link.alias) all.push({
        id: link.id, alias: String(link.alias), url: String(link.url || ''),
        enabled: link.enabled !== false, createdAt: link.created_at || ''
      });
    });
    if (page.length < CONFIG.api.pageSize) break;
    Utilities.sleep(250);
  }
  if (!all.length) throw new Error('L’API de ja.cat no ha retornat cap enllaç.');
  return all;
}

/** Consulta /info/{id} en lots que respecten el límit de 5 peticions per segon. */
function infoEnllacosAPI_(key, links) {
  const results = new Array(links.length).fill(null);
  let pending = links.map(function (_, i) { return i; });
  for (let round = 0; round < 4 && pending.length; round++) {
    if (round) Utilities.sleep(2000 * round);
    const retry = [];
    for (let start = 0; start < pending.length; start += CONFIG.api.perSecond) {
      const batch = pending.slice(start, start + CONFIG.api.perSecond);
      const responses = UrlFetchApp.fetchAll(batch.map(function (i) {
        return peticioAPI_(key, '/info/' + encodeURIComponent(links[i].id));
      }));
      responses.forEach(function (response, j) {
        const i = batch[j];
        const info = respostaAPI_(response, 'els clics de ' + links[i].alias);
        if (info === null) { retry.push(i); return; }
        const clicks = nombreClics_(info.clicks);
        if (clicks === null) throw new Error('Recompte invàlid per a ' + links[i].alias + '.');
        results[i] = { clicks: clicks, lastClick: info.last_click || '' };
      });
      if (start + CONFIG.api.perSecond < pending.length) Utilities.sleep(1100);
    }
    pending = retry;
  }
  if (pending.length) throw new Error('L’API de ja.cat limita les peticions (429). No s’ha desat res.');
  return results;
}

function desaDetalls_(spreadsheet, links, infos) {
  const sheet = spreadsheet.getSheetByName(CONFIG.detailsSheet) || spreadsheet.insertSheet(CONFIG.detailsSheet);
  const now = Utilities.formatDate(new Date(), CONFIG.timeZone, 'yyyy-MM-dd HH:mm');
  const rows = links.map(function (link, i) {
    return [CONFIG.api.shortBase + link.alias, String(link.id), dataHoraAPI_(link.createdAt),
      dataHoraAPI_(infos[i].lastClick), link.enabled ? 'Sí' : 'No', now];
  });
  sheet.clearContents();
  sheet.getRange(1, 1, rows.length + 1, CONFIG.detailHeaders.length).setNumberFormat('@')
    .setValues([CONFIG.detailHeaders].concat(rows));
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, CONFIG.detailHeaders.length).setFontWeight('bold');
}

/** L'API retorna dates UTC sense zona («2026-11-02T11:37:23.09»): es converteixen a hora local. */
function dataHoraAPI_(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  const date = new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : s + 'Z');
  return isNaN(date.getTime()) ? '' : Utilities.formatDate(date, CONFIG.timeZone, 'yyyy-MM-dd HH:mm');
}

/** Demana la clau en un diàleg, la valida i la desa a les propietats de l'script. */
function configuraClau() {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.prompt('Clau de l’API de ja.cat',
    'Enganxa la clau. Es desarà a les propietats privades de l’script, no al full.', ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  const key = answer.getResponseText().trim();
  if (!key) return;
  const response = obteAPI_(key, '/urls?skip=0&limit=1');
  const code = response.getResponseCode();
  if (code < 200 || code >= 300) {
    ui.alert('La clau no és vàlida (resposta ' + code + '). No s’ha desat.');
    return;
  }
  PropertiesService.getScriptProperties().setProperty(CONFIG.api.keyProperty, key);
  ui.alert('Clau desada. Ara pots fer «Captura ara des de l’API» i activar la captura diària.');
}

/* ------------------------------------------------------------------ */
/* Activadors                                                           */
/* ------------------------------------------------------------------ */

function activaCapturaDiaria() {
  clauAPI_();
  substitueixActivador_('capturaAPI', function (builder) {
    return builder.timeBased().everyDays(1).atHour(CONFIG.captureHour).nearMinute(30);
  });
  avisa_(full_(), 'Captura diària activada cap a les ' + CONFIG.captureHour + ':30.');
}

function activaResumSetmanal() {
  substitueixActivador_('enviaResumSetmanal', function (builder) {
    return builder.timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(CONFIG.summaryHour);
  });
  avisa_(full_(), 'Resum setmanal activat: dilluns cap a les ' + CONFIG.summaryHour + ' h.');
}

function desactivaAutomatitzacions() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['capturaAPI', 'enviaResumSetmanal'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  avisa_(full_(), 'Automatitzacions desactivades.');
}

function substitueixActivador_(handler, configure) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === handler) ScriptApp.deleteTrigger(t);
  });
  configure(ScriptApp.newTrigger(handler)).create();
}

function estatAutomatitzacions_() {
  const handlers = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  return {
    connected: !!PropertiesService.getScriptProperties().getProperty(CONFIG.api.keyProperty),
    dailyCapture: handlers.indexOf('capturaAPI') >= 0,
    weeklySummary: handlers.indexOf('enviaResumSetmanal') >= 0
  };
}

/* ------------------------------------------------------------------ */
/* Resum setmanal                                                       */
/* ------------------------------------------------------------------ */

function enviaResumSetmanal() {
  const data = getDashboardData();
  const summary = resumSetmanal_(data, Utilities.formatDate(new Date(), CONFIG.timeZone, 'yyyy-MM-dd'));
  if (!summary) return;
  let url = '';
  try { url = ScriptApp.getService().getUrl() || ''; } catch (e) { url = ''; }
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: 'Seguiment ja.cat: ' + (summary.measured ? '+' + summary.growth : 'sense dades') + ' clics la darrera setmana',
    htmlBody: correuResum_(summary, url),
    name: 'Seguiment ja.cat'
  });
}

/** Calcula el resum dels últims 7 dies amb el mateix criteri que el dashboard. */
function resumSetmanal_(data, today) {
  if (!data.dates || !data.dates.length) return null;
  const to = data.dates[data.dates.length - 1];
  const from = sumaDies_(to, -6);
  let total = 0, growth = 0, measured = false;
  const rows = data.links.map(function (link) {
    const obs = [];
    data.dates.forEach(function (d, i) { if (link.snapshots[i] !== null && link.snapshots[i] !== '') obs.push({ d: d, v: Number(link.snapshots[i]) }); });
    let g = 0, has = false;
    for (let i = 1; i < obs.length; i++) {
      const dv = obs[i].v - obs[i - 1].v;
      if (dv >= 0 && obs[i].d >= from && obs[i].d <= to) { g += dv; has = true; }
    }
    const last = obs.length ? obs[obs.length - 1].v : 0;
    total += last; growth += g; measured = measured || has;
    return { app: link.app, alias: link.alias, growth: g, total: last, id: link.id };
  });
  const limit = sumaDies_(today, -CONFIG.dormantDays);
  const dormant = rows.filter(function (row) {
    const detail = data.details && data.details[row.id];
    if (!detail) return false;
    const last = String(detail.lastClick || '').slice(0, 10);
    return last ? last < limit : String(detail.createdAt || '').slice(0, 10) < limit;
  });
  return {
    from: from, to: to, total: total, growth: growth, measured: measured,
    top: rows.filter(function (r) { return r.growth > 0; })
      .sort(function (a, b) { return b.growth - a.growth || a.app.localeCompare(b.app, 'ca'); }).slice(0, 5),
    dormant: dormant.map(function (r) { return r.app; }).sort(function (a, b) { return a.localeCompare(b, 'ca'); }),
    events: (data.events || []).filter(function (e) { return e.date >= from && e.date <= to; })
  };
}

function correuResum_(s, url) {
  const e = function (v) { return String(v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  const n = function (v) { return Number(v).toLocaleString('ca-ES'); };
  const li = function (items) { return '<ul style="padding-left:18px;margin:6px 0 18px">' + items.join('') + '</ul>'; };
  let html = '<div style="font-family:Arial,sans-serif;color:#172d3c;max-width:560px">' +
    '<h2 style="margin:0 0 4px">Seguiment de ja.cat</h2>' +
    '<p style="color:#607482;margin:0 0 18px">Del ' + e(isoACatala_(s.from)) + ' al ' + e(isoACatala_(s.to)) + '</p>' +
    '<p style="font-size:16px;margin:0 0 18px"><b>' + (s.measured ? '+' + n(s.growth) : '—') + '</b> clics nous · <b>' + n(s.total) + '</b> acumulats</p>';
  if (s.top.length) html += '<h3 style="margin:0">Més creixement</h3>' + li(s.top.map(function (r) { return '<li>' + e(r.app) + ': +' + n(r.growth) + '</li>'; }));
  if (s.events.length) html += '<h3 style="margin:0">Esdeveniments</h3>' + li(s.events.map(function (ev) { return '<li>' + e(isoACatala_(ev.date)) + ' · ' + e(ev.text) + '</li>'; }));
  if (s.dormant.length) html += '<h3 style="margin:0">Sense clics en ' + CONFIG.dormantDays + ' dies</h3><p style="margin:6px 0 18px">' + s.dormant.map(e).join(', ') + '</p>';
  if (url) html += '<p><a href="' + e(url) + '" style="color:#087f83">Obre el dashboard</a></p>';
  return html + '</div>';
}

/* ------------------------------------------------------------------ */
/* Utilitats                                                            */
/* ------------------------------------------------------------------ */

function full_() {
  return SpreadsheetApp.openById(CONFIG.spreadsheetId);
}

function fullEsdeveniments_(spreadsheet) {
  let sheet = spreadsheet.getSheetByName(CONFIG.eventsSheet);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(CONFIG.eventsSheet);
    sheet.getRange(1, 1, 1, 3).setValues([CONFIG.eventHeaders]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(1, 100);
    sheet.setColumnWidth(2, 150);
    sheet.setColumnWidth(3, 420);
  }
  return sheet;
}

function ambBloqueig_(work, onError) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) {
    const busy = new Error('Ja hi ha una captura en curs. Torna-ho a provar d’aquí a un moment.');
    onError(busy);
    throw busy;
  }
  try {
    work();
  } catch (error) {
    onError(error);
    console.error(error);
    throw error;
  } finally {
    lock.releaseLock();
  }
}

function avisa_(spreadsheet, text, error) {
  try { spreadsheet.toast(text, error ? 'Error de seguiment' : 'Seguiment ja.cat', error ? 10 : 6); } catch (e) { /* sense interfície */ }
}

function sumaDies_(iso, days) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function indexaCapcaleres_(headerRow) {
  const result = {};
  headerRow.forEach(function (value, index) { result[normalitza_(value)] = index; });
  return result;
}

function normalitza_(value) {
  return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().trim().replace(/\s+/g, ' ');
}

function valor_(row, index) {
  return index === undefined ? '' : String(row[index] || '').trim();
}

function nombreClics_(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null;
  const text = String(value == null ? '' : value).trim();
  if (!/^\d+$/.test(text) && !/^\d{1,3}(?:[.,\s ]\d{3})+$/.test(text)) return null;
  const parsed = Number(text.replace(/[.,\s ]/g, ''));
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function clauEnllac_(shortUrl) {
  return String(shortUrl || '').trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

function aliasDe_(shortUrl) {
  const match = String(shortUrl || '').trim().replace(/\/$/, '').match(/([^/]+)$/);
  return match ? match[1] : String(shortUrl || '').trim();
}

function netejaUrl_(url) {
  return String(url || '').trim().replace(/(?:\/|\s)*Edita\s*$/i, '').replace(/\/+$/, '');
}

function nomApp_(destination, alias) {
  const source = netejaUrl_(destination);
  let host = '';
  let path = '';
  const match = source.match(/^https?:\/\/([^/?#]+)([^?#]*)/i);
  if (match) { host = match[1].toLowerCase(); path = match[2] || ''; }
  const parts = path.split('/').filter(Boolean).map(function (part) {
    try { return decodeURIComponent(part); } catch (e) { return part; }
  });
  while (parts.length && /^(edita|index\.html|index\.htm|default\.html)$/i.test(parts[parts.length - 1])) parts.pop();

  const aliasKey = String(alias || '').toLowerCase();
  if (aliasKey === 'web-apps') return 'Pàgines web';
  const categories = {
    'edu-apps': 'Aplicacions educatives',
    'util-apps': 'Aplicacions d’utilitats',
    'jocs': 'Jocs',
    'web': 'Pàgines web'
  };
  if (parts.length === 1 && categories[parts[0].toLowerCase()]) return categories[parts[0].toLowerCase()];

  const leaf = parts.length ? parts[parts.length - 1] : '';
  if (host === 'github.com' && parts.indexOf('releases') >= 0) return títol_(String(alias || '').replace(/^app-/i, ''));
  if (leaf && !/\.(apk|exe|zip|pdf|png|jpg|jpeg)$/i.test(leaf)) return títol_(leaf);
  if (host && !/(?:\.github\.io|\.github\.com|\.run\.app)$/i.test(host)) return títol_(host.split('.')[0]);
  return títol_(String(alias || '').replace(/^(app-)/i, '')) || 'Sense nom';
}

function títol_(value) {
  return String(value || '').replace(/([a-zà-ÿ])([A-ZÀ-Þ])/g, '$1 $2')
    .replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\b\p{L}/gu, function (letter) { return letter.toLocaleUpperCase('ca'); });
}
