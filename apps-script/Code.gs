/**
 * Aloha ʻĪlio Rescue — adoption app backend (Google Apps Script, bound to the "Aloha ʻĪlio App" sheet)
 *
 *  - Dogs come straight from ShelterLuv (read-only), using an API key kept in
 *    Project Settings › Script properties as SHELTERLUV_API_KEY. It is never in the public app.
 *  - Spotlight tab (optional): pick Dog of the Day dogs and add a short catchy line.
 *  - Events and News tabs: the rescue's adoption events and news posts.
 *  - Inquiries tab: every "I'm interested" message from the app, also emailed to the team.
 *  - Every hour it checks for dogs that left ShelterLuv's adoptable list as adopted and posts
 *    "NAME found a home! 🎉" on the News tab.
 */

// ===== SETTINGS =====
const NOTIFY_EMAIL = 'officeteam@alohailiorescue.com'; // where inquiry emails go (comma-separate for several)
const APP_URL = 'https://lewisdiwinslio.github.io/aloha-ilio-adopt/'; // the app's address (used in emails)
const TZ = 'Pacific/Honolulu';
const AUTO_ADOPTED_NEWS = true; // post "NAME found a home!" automatically
const LONG_STAY_DAYS = 120;     // dogs in care this long get a "Waiting longest" tag (2 longest at most)
const MAX_INQUIRIES_PER_PERSON_PER_HOUR = 4;
const MAX_INQUIRIES_PER_DAY = 60;  // free Gmail can send about 100 emails a day
// ====================

const SL_BASE = 'https://www.shelterluv.com/api/v1/';
const SPOT_HEADERS = ['Dog name', 'Dog of the Day', 'Catchy line', 'Waiting longest'];
const SPOT_KEYS = { 'dog name': 'name', 'dog of the day': 'feature', 'catchy line': 'tagline', 'waiting longest': 'urgent' };
const EVENT_HEADERS = ['Title', 'Date', 'Start time', 'End time', 'Place', 'Address', 'Details', 'Link'];
const EVENT_KEYS = { 'title': 'title', 'date': 'date', 'start time': 'start', 'end time': 'end', 'place': 'place',
  'address': 'address', 'details': 'details', 'link': 'link' };
const NEWS_HEADERS = ['Date', 'Kind', 'Title', 'Text', 'Photo', 'Dog', 'Link', 'Pin'];
const NEWS_KEYS = { 'date': 'date', 'kind': 'kind', 'title': 'title', 'text': 'text', 'photo': 'photo', 'dog': 'dog', 'link': 'link', 'pin': 'pin' };
const INQ_HEADERS = ['Received', 'Dog', 'Name', 'Email', 'Phone', 'Lives in', 'Home', 'Other pets', 'Message', 'Follow-up'];
const CACHE_KEY = 'appdata-v2';

/* ---------- menu ---------- */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('🐶 Adoption app')
    .addItem('Show changes in the app now', 'refreshNow')
    .addItem('Check for adoptions now', 'checkAdoptions')
    .addSeparator()
    .addItem('First-time setup', 'setup')
    .addToUi();
}
function refreshNow() { CacheService.getScriptCache().remove(CACHE_KEY + '_n'); }
function cachePut_(key, str, ttl) {
  const size = 24000, n = Math.ceil(str.length / size) || 1, obj = {};
  for (let i = 0; i < n; i++) obj[key + '_' + i] = str.substr(i * size, size);
  obj[key + '_n'] = String(n);
  try { CacheService.getScriptCache().putAll(obj, ttl); } catch (e) {}
}
function cacheGet_(key) {
  const c = CacheService.getScriptCache(), n = Number(c.get(key + '_n'));
  if (!n) return null;
  const keys = []; for (let i = 0; i < n; i++) keys.push(key + '_' + i);
  const got = c.getAll(keys); let out = '';
  for (const k of keys) { if (got[k] == null) return null; out += got[k]; }
  return out;
}
/** The app's data, from the cache when fresh (15 min), otherwise rebuilt. */
function getDataJson_() {
  let json = cacheGet_(CACHE_KEY);
  if (!json) { json = JSON.stringify(buildData_()); cachePut_(CACHE_KEY, json, 900); }
  return json;
}
function onEdit() { refreshNow(); }

/* ---------- one-time setup ---------- */
function setup() {
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(TZ);
  const spot = sheet_(ss, 'Spotlight', SPOT_HEADERS);
  const events = sheet_(ss, 'Events', EVENT_HEADERS);
  const news = sheet_(ss, 'News', NEWS_HEADERS);
  sheet_(ss, 'Inquiries', INQ_HEADERS);
  const first = ss.getSheets()[0];
  if (['Sheet1', 'Feuille 1', 'Hoja 1'].indexOf(first.getName()) >= 0 && first.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(first);

  const n = 300;
  const box = SpreadsheetApp.newDataValidation().requireCheckbox().build(); // blank until ticked
  const list = vals => SpreadsheetApp.newDataValidation().requireValueInList(vals, true).setAllowInvalid(true).build();
  spot.getRange(2, 2, n).setDataValidation(box);
  spot.getRange(2, 4, n).setDataValidation(box);
  spot.setColumnWidth(1, 160); spot.setColumnWidth(3, 340);
  events.getRange(2, 2, n).setNumberFormat('ddd mmm d, yyyy');
  events.getRange(2, 3, n, 2).setNumberFormat('h:mm am/pm');
  events.setColumnWidth(1, 240); events.setColumnWidth(7, 340);
  news.getRange(2, 1, n).setNumberFormat('ddd mmm d, yyyy');
  news.getRange(2, 2, n).setDataValidation(list(['Adopted', 'Volunteer', 'Wish list', 'Announcement']));
  news.getRange(2, 8, n).setDataValidation(box);
  news.setColumnWidth(3, 260); news.setColumnWidth(4, 380);
  news.getRange(2, 4, n).setWrap(true);

  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'checkAdoptions').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkAdoptions').timeBased().everyHours(1).create();
  rememberDogs_(slDogs_());
  updateSpotlightNames_();
  refreshNow();
}
function sheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) sh.appendRow(headers);
  sh.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#e3f3f1');
  sh.setFrozenRows(1);
  return sh;
}

/* ---------- ShelterLuv ---------- */
function apiKey_() { return PropertiesService.getScriptProperties().getProperty('SHELTERLUV_API_KEY') || ''; }
function slGet_(path) {
  const r = UrlFetchApp.fetch(SL_BASE + path, { headers: { 'X-Api-Key': apiKey_() }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('ShelterLuv ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
  return JSON.parse(r.getContentText());
}
/** Adoptable (publishable) dogs from ShelterLuv, in the app's format. Returns null when no key yet. */
function slDogs_() {
  if (!apiKey_()) return null;
  const out = [];
  for (let offset = 0, more = true; more && offset < 2000; offset += 100) {
    const j = slGet_('animals?status_type=publishable&limit=100&offset=' + offset);
    (j.animals || []).forEach(a => { if (/dog/i.test(a.Type || 'Dog')) out.push(mapDog_(a)); });
    more = !!j.has_more;
  }
  return out;
}
function mapDog_(a) {
  const attrList = (a.Attributes || []).filter(x => !x || x.Publish === undefined || !/^no$/i.test(String(x.Publish)))
    .map(x => String((x && (x.AttributeName || x.Name)) || x).trim()).filter(Boolean);
  const attrs = attrList.map(x => x.toLowerCase());
  const gw = what => {
    const re = what === 'kids' ? '(kids|children)' : what;
    if (attrs.some(s => new RegExp('(no|not good with|not ok with) ' + re).test(s))) return 'No';
    if (what === 'kids' && attrs.some(s => /(older|teen|\d+\+).*(kids|children)|(kids|children).*(older|over \d+|\d+\+)/.test(s))) return 'Older kids';
    if (attrs.some(s => new RegExp('(good|ok|great) with ' + re).test(s))) return 'Yes';
    return '';
  };
  const months = Number(a.Age);
  let age = '';
  if (!isNaN(months) && a.Age !== '' && a.Age != null) {
    age = months < 1 ? 'Under 1 month' : months < 12 ? months + (months === 1 ? ' month' : ' months')
      : Math.floor(months / 12) + (Math.floor(months / 12) === 1 ? ' year' : ' years');
  }
  const sizeTxt = String(a.Size || a.CurrentSize || (String(a.Breed || '').match(/\((x-?large|extra large|large|medium|small|toy)\)/i) || [])[1] || '');
  const size = /x-?large|extra/i.test(sizeTxt) ? 'X-Large' : /large/i.test(sizeTxt) ? 'Large' : /med/i.test(sizeTxt) ? 'Medium' : /small|toy/i.test(sizeTxt) ? 'Small' : sizeTxt;
  const photos = [].concat(a.CoverPhoto ? [a.CoverPhoto] : [], a.Photos || [])
    .map(p => typeof p === 'string' ? p : (p && (p.url || p.Url || p.URL)) || '')
    .filter((p, i, arr) => p && arr.indexOf(p) === i);
  const intake = Number(a.LastIntakeUnixTime) || 0;
  const fee = a.AdoptionFeeGroup && a.AdoptionFeeGroup.Price ? '$' + a.AdoptionFeeGroup.Price : '';
  const w = parseFloat(String(a.CurrentWeightPounds || '').replace(/[^\d.]/g, ''));
  const weight = w > 0 ? Math.round(w) + ' lbs' : '';
  return {
    id: String(a['Internal-ID'] || a.ID),
    slId: String(a.ID || ''),
    name: String(a.Name || '').trim(),
    status: /pending|hold/i.test(a.Status || '') ? 'Adoption pending' : 'Available',
    sex: a.Sex || '', age: age, size: size, breed: a.Breed || '', weight: weight, fee: fee,
    kids: gw('kids'), dogs: gw('dogs'), cats: gw('cats'),
    story: cleanText_(a.Description || ''),
    where: a.InFoster || /foster/i.test(JSON.stringify(a.CurrentLocation || '')) ? 'In foster' : '',
    photos: photos,
    added: intake ? Utilities.formatDate(new Date(intake * 1000), TZ, 'yyyy-MM-dd') : '',
    intake: intake, tagline: '', feature: '', urgent: '',
    tags: attrList.slice(0, 8),
    fosterToAdopt: attrs.some(s => /foster.to.adopt/.test(s)) ? 'yes' : ''
  };
}
function cleanText_(s) {
  return String(s).replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n{3,}/g, '\n\n').trim();
}

/* ---------- adoption check (runs every hour) ---------- */
function rememberDogs_(dogs) {
  if (!dogs) return;
  const m = {};
  dogs.forEach(d => { m[d.id] = d.name.slice(0, 40); });
  try { PropertiesService.getScriptProperties().setProperty('LAST_DOGS', JSON.stringify(m)); }
  catch (e) { // very large lists: keep the newest 250
    const ids = Object.keys(m).slice(-250), small = {}; ids.forEach(id => small[id] = m[id]);
    PropertiesService.getScriptProperties().setProperty('LAST_DOGS', JSON.stringify(small));
  }
}
/* Spotlight tab: a dropdown of the dogs currently listed, so names always match ShelterLuv */
function updateSpotlightNames_(dogs) {
  dogs = dogs || slDogs_();
  const sh = SpreadsheetApp.getActive().getSheetByName('Spotlight');
  if (!sh || !dogs || !dogs.length) return;
  const names = dogs.map(d => d.name).filter(Boolean).sort().slice(0, 450);
  sh.getRange(2, 1, 300).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(names, true).setAllowInvalid(true).build());
}
function checkAdoptions() {
  const dogs = slDogs_();
  if (!dogs) return;
  let prev = {};
  try { prev = JSON.parse(PropertiesService.getScriptProperties().getProperty('LAST_DOGS') || '{}'); } catch (e) {}
  const now = {};
  dogs.forEach(d => now[d.id] = true);
  Object.keys(prev).filter(id => !now[id]).forEach(id => {
    let status = '', photo = '';
    try { const j = slGet_('animals/' + encodeURIComponent(id)); const a = j.animal || j; status = String(a.Status || ''); photo = a.CoverPhoto || ((a.Photos || [])[0]) || ''; } catch (e) {}
    const name = Array.isArray(prev[id]) ? prev[id][0] : prev[id];
    if (AUTO_ADOPTED_NEWS && name && /adopt|in home/i.test(status)) addAdoptedNews_(name, typeof photo === 'string' ? photo : '');
  });
  rememberDogs_(dogs);
  updateSpotlightNames_(dogs);
  refreshNow();
  getDataJson_(); // warm the cache so the next visitor gets a fast answer
}
function addAdoptedNews_(name, photo) {
  const ss = SpreadsheetApp.getActive();
  const news = ss.getSheetByName('News') || sheet_(ss, 'News', NEWS_HEADERS);
  const last = lastFilledRow_(news);
  if (last > 1) {
    const rows = news.getRange(2, 1, last - 1, 6).getValues();
    const twoWeeks = Date.now() - 14 * 864e5;
    if (rows.some(r => /adopted/i.test(r[1]) && String(r[5]).trim().toLowerCase() === name.toLowerCase()
        && (!(r[0] instanceof Date) || r[0].getTime() > twoWeeks))) return; // already posted
  }
  news.getRange(last + 1, 1, 1, 6).setValues([[new Date(), 'Adopted', name + ' found a home! 🎉', '', photo || '', name]]);
}
function lastFilledRow_(sh) {
  const v = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), 3).getValues();
  for (let i = v.length - 1; i >= 0; i--) if (v[i].some(x => x !== '' && x !== false)) return i + 1;
  return 0;
}

/* ---------- the app reads from here ---------- */
function doGet(e) {
  const photo = e && e.parameter && e.parameter.photo;
  if (photo) return photoData_(photo);
  return ContentService.createTextOutput(getDataJson_()).setMimeType(ContentService.MimeType.JSON);
}

function buildData_() {
  const ss = SpreadsheetApp.getActive();
  let dogs = null, error = '';
  try { dogs = slDogs_(); } catch (e) { error = String(e); }
  const connected = dogs !== null;
  dogs = dogs || [];

  // Spotlight tab: Dog of the Day picks, catchy lines, manual "waiting longest"
  const spot = {};
  rows_(ss.getSheetByName('Spotlight'), SPOT_KEYS).filter(s => s.name).forEach(s => spot[String(s.name).trim().toLowerCase()] = s);
  let anyUrgent = false;
  dogs.forEach(d => {
    const s = spot[d.name.toLowerCase()] || spot[d.slId.toLowerCase()];
    if (s) {
      if (s.feature === true) d.feature = 'yes';
      if (s.urgent === true) { d.urgent = 'yes'; anyUrgent = true; }
      if (s.tagline) d.tagline = String(s.tagline);
    }
  });
  if (!anyUrgent) {
    const cutoff = Date.now() / 1000 - LONG_STAY_DAYS * 86400;
    dogs.filter(d => d.intake && d.intake < cutoff).sort((a, b) => a.intake - b.intake).slice(0, 2).forEach(d => d.urgent = 'yes');
  }
  dogs.forEach(d => { delete d.intake; d.sl = d.slId; delete d.slId; });

  const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const events = rows_(ss.getSheetByName('Events'), EVENT_KEYS, ['start', 'end']).filter(e => e.title && e.date).map(e => {
    e.date = e.date instanceof Date ? Utilities.formatDate(e.date, TZ, 'yyyy-MM-dd') : String(e.date);
    ['start', 'end'].forEach(k => { e[k] = String(e[k] || '').trim(); });
    ['title', 'place', 'address', 'details', 'link'].forEach(k => e[k] = String(e[k] || ''));
    return e;
  }).filter(e => e.date >= today);

  const byName = {};
  dogs.forEach(d => byName[d.name.toLowerCase()] = d);
  const news = rows_(ss.getSheetByName('News'), NEWS_KEYS).filter(n => n.title).map(n => {
    n.date = n.date instanceof Date ? Utilities.formatDate(n.date, TZ, 'yyyy-MM-dd') : String(n.date || '');
    n.pin = n.pin === true ? 'yes' : '';
    ['kind', 'title', 'text', 'dog', 'link'].forEach(k => n[k] = String(n[k] || ''));
    let photo = driveLink_(String(n.photo || '').trim());
    if (!photo && n.dog && byName[n.dog.toLowerCase()]) photo = byName[n.dog.toLowerCase()].photos[0] || '';
    n.photo = photo;
    return n;
  }).sort((a, b) => (b.pin === 'yes') - (a.pin === 'yes') || b.date.localeCompare(a.date)).slice(0, 40);

  return { dogs: dogs, events: events, news: news, connected: connected, error: error ? 'dogs unavailable' : '', updated: new Date().toISOString() };
}

function rows_(sh, keys, shownKeys) {
  if (!sh || sh.getLastRow() < 2) return [];
  const range = sh.getDataRange(), v = range.getValues(), shown = shownKeys ? range.getDisplayValues() : null;
  const hdr = v[0].map(h => keys[String(h).trim().toLowerCase()] || null);
  return v.slice(1).map((r, ri) => { const o = {}; hdr.forEach((k, i) => { if (k) o[k] = shown && shownKeys.indexOf(k) >= 0 ? shown[ri + 1][i] : r[i]; }); return o; });
}
function driveLink_(u) {
  const m = String(u).match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?.*id=)([\w-]+)/);
  return m ? 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w1200' : u;
}

/* Share cards: the app draws dog photos onto a picture, which browsers only allow
   for images served with permission. This returns a dog photo as data, for ShelterLuv
   and Google photo addresses only. */
function photoData_(url) {
  try {
    const data = JSON.parse(getDataJson_());
    const listed = {};
    (data.dogs || []).forEach(d => (d.photos || []).forEach(p => listed[p] = true));
    (data.news || []).forEach(n => { if (n.photo) listed[n.photo] = true; });
    if (!listed[url] || !/^https:\/\//.test(url)) return json_({ ok: false });
    const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
    const type = String(r.getHeaders()['Content-Type'] || 'image/jpeg').split(';')[0];
    if (r.getResponseCode() !== 200 || !/^image\//.test(type) || r.getBlob().getBytes().length > 6e6) return json_({ ok: false });
    return json_({ ok: true, data: 'data:' + type + ';base64,' + Utilities.base64Encode(r.getBlob().getBytes()) });
  } catch (err) { return json_({ ok: false }); }
}

/* ---------- inquiries come in here ---------- */
function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents || '{}');
    const clip = (s, n) => String(s || '').slice(0, n || 200);
    if (d.website) return json_({ ok: true }); // spam trap
    if (!d.name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email || '')) return json_({ ok: false, error: 'missing' });

    const cache = CacheService.getScriptCache();
    const who = 'inq_' + String(d.email).toLowerCase().replace(/[^a-z0-9@._-]/g, '').slice(0, 200);
    const today = 'inq_day_' + Utilities.formatDate(new Date(), TZ, 'yyyyMMdd');
    const mine = Number(cache.get(who) || 0), all = Number(cache.get(today) || 0);
    if (mine >= MAX_INQUIRIES_PER_PERSON_PER_HOUR || all >= MAX_INQUIRIES_PER_DAY) return json_({ ok: false, error: 'busy' });
    cache.put(who, String(mine + 1), 3600); cache.put(today, String(all + 1), 21600);
    const kind = /foster/i.test(d.kind || '') ? 'Foster' : 'Question';
    const row = [new Date(), clip(d.dogName, 120), clip(d.name), clip(d.email), clip(d.phone, 40), clip(d.town),
      clip(d.home, 60), clip(d.pets), clip(d.message, 3000), '', kind];
    const ss = SpreadsheetApp.getActive();
    const ish = ss.getSheetByName('Inquiries') || sheet_(ss, 'Inquiries', INQ_HEADERS);
    if (!ish.getRange(1, 11).getValue()) ish.getRange(1, 11).setValue('Type').setFontWeight('bold').setBackground('#e3f3f1');
    ish.appendRow(row);

    const link = APP_URL && d.dogId ? APP_URL.replace(/\/?$/, '/') + '#/dog/' + encodeURIComponent(d.dogId) : '';
    const body = [
      kind === 'Foster' ? 'New FOSTER inquiry from the app' : 'New question from the adoption app', '',
      'Dog: ' + row[1] + (link ? '  (' + link + ')' : ''),
      'Name: ' + row[2], 'Email: ' + row[3], 'Phone: ' + row[4], 'Lives in: ' + row[5],
      'Home: ' + row[6], 'Other pets: ' + row[7], '', 'Message:', row[8], '',
      'Reply to this email to answer them directly. All inquiries are also saved on the Inquiries tab.'
    ].join('\n');
    MailApp.sendEmail({ to: NOTIFY_EMAIL, replyTo: row[3], name: 'Aloha ʻĪlio Adoption App',
      subject: (kind === 'Foster' ? '🏡 Foster inquiry: ' : '🐶 Question about ') + row[1] + ' from ' + row[2], body: body });
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: 'server' });
  }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
