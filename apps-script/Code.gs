/**
 * Aloha ʻĪlio Rescue — adoption app backend
 * Paste this into the Google Sheet's Extensions › Apps Script, then follow README.md.
 *
 * What it does
 *  - Serves the Dogs and Events tabs to the app (doGet)
 *  - Receives "I'm interested" inquiries, saves them to the Inquiries tab and emails the team (doPost)
 *  - Serves the News tab (adoptions, volunteer calls, wish lists, announcements)
 *  - Posts "found a home!" news automatically when a dog is marked Adopted
 *  - Finds each dog's photos in a Google Drive folder named after the dog
 */

// ===== SETTINGS =====
const NOTIFY_EMAIL = 'officeteam@alohailiorescue.com'; // where inquiry emails go (comma-separate for several)
const PHOTOS_FOLDER_NAME = 'Aloha Ilio App – Dog Photos';  // Drive folder made by setup()
const APP_URL = '';                                         // your app's address, e.g. https://you.github.io/aloha-ilio-adopt/ (used in emails)
const TZ = 'Pacific/Honolulu';
// ====================

const DOG_HEADERS = ['Name', 'Status', 'Feature', 'Waiting longest', 'Sex', 'Age', 'Size', 'Breed', 'Weight',
  'Good with kids', 'Good with dogs', 'Good with cats', 'Tagline', 'Story', 'Where', 'Adoption fee', 'Photos', 'Date added', 'ID'];
const DOG_KEYS = {
  'name': 'name', 'status': 'status', 'feature': 'feature', 'waiting longest': 'urgent', 'sex': 'sex', 'age': 'age',
  'size': 'size', 'breed': 'breed', 'weight': 'weight', 'good with kids': 'kids', 'good with dogs': 'dogs',
  'good with cats': 'cats', 'tagline': 'tagline', 'story': 'story', 'where': 'where', 'adoption fee': 'fee',
  'photos': 'photos', 'date added': 'added', 'id': 'id'
};
const EVENT_HEADERS = ['Title', 'Date', 'Start time', 'End time', 'Place', 'Address', 'Details', 'Link'];
const EVENT_KEYS = { 'title': 'title', 'date': 'date', 'start time': 'start', 'end time': 'end', 'place': 'place',
  'address': 'address', 'details': 'details', 'link': 'link' };
const NEWS_HEADERS = ['Date', 'Kind', 'Title', 'Text', 'Photo', 'Dog', 'Link', 'Pin'];
const NEWS_KEYS = { 'date': 'date', 'kind': 'kind', 'title': 'title', 'text': 'text', 'photo': 'photo', 'dog': 'dog', 'link': 'link', 'pin': 'pin' };
const AUTO_ADOPTED_NEWS = true; // post "NAME found a home! 🎉" automatically when a dog's Status is set to Adopted
const INQ_HEADERS = ['Received', 'Dog', 'Name', 'Email', 'Phone', 'Lives in', 'Home', 'Other pets', 'Message', 'Follow-up'];
const CACHE_KEY = 'appdata-v1';

/* ---------- menu ---------- */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('🐶 Adoption app')
    .addItem('Show changes in the app now', 'refreshNow')
    .addItem('Open the dog photos folder', 'showPhotosFolder')
    .addSeparator()
    .addItem('First-time setup', 'setup')
    .addToUi();
}

/* ---------- one-time setup ---------- */
function setup() {
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(TZ);
  const dogs = sheet_(ss, 'Dogs', DOG_HEADERS);
  const events = sheet_(ss, 'Events', EVENT_HEADERS);
  const news = sheet_(ss, 'News', NEWS_HEADERS);
  sheet_(ss, 'Inquiries', INQ_HEADERS);

  const n = 500;
  const col = h => DOG_HEADERS.indexOf(h) + 1;
  const list = (vals) => SpreadsheetApp.newDataValidation().requireValueInList(vals, true).setAllowInvalid(true).build();
  dogs.getRange(2, col('Status'), n).setDataValidation(list(['Available', 'Adoption pending', 'Adopted', 'Hidden']));
  const box = SpreadsheetApp.newDataValidation().requireCheckbox().build(); // blank until ticked
  dogs.getRange(2, col('Feature'), n).setDataValidation(box);
  dogs.getRange(2, col('Waiting longest'), n).setDataValidation(box);
  dogs.getRange(2, col('Sex'), n).setDataValidation(list(['Female', 'Male']));
  dogs.getRange(2, col('Size'), n).setDataValidation(list(['Small', 'Medium', 'Large', 'X-Large']));
  ['Good with kids', 'Good with dogs', 'Good with cats'].forEach(h =>
    dogs.getRange(2, col(h), n).setDataValidation(list(h === 'Good with kids' ? ['Yes', 'Older kids', 'No', 'Not sure'] : ['Yes', 'No', 'Not sure'])));
  dogs.getRange(2, col('Date added'), n).setNumberFormat('yyyy-mm-dd');
  dogs.setColumnWidth(col('Story'), 380);
  dogs.getRange(2, col('Story'), n).setWrap(true);
  events.getRange(2, 2, n).setNumberFormat('ddd mmm d, yyyy');
  events.getRange(2, 3, n, 2).setNumberFormat('h:mm am/pm');
  news.getRange(2, 1, n).setNumberFormat('yyyy-mm-dd');
  news.getRange(2, 2, n).setDataValidation(list(['Adopted', 'Volunteer', 'Wish list', 'Announcement']));
  news.getRange(2, 8, n).setDataValidation(box);
  news.setColumnWidth(4, 380);
  news.getRange(2, 4, n).setWrap(true);

  photosFolder_();
  refreshNow();
  SpreadsheetApp.getUi().alert('All set! Add dogs on the Dogs tab and events on the Events tab.\n\n' +
    'Photos: in Google Drive, open the folder "' + PHOTOS_FOLDER_NAME + '", make a folder with the dog\'s name and put the pictures in it.');
}
function sheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) sh.appendRow(headers);
  sh.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#e3f3f1');
  sh.setFrozenRows(1);
  return sh;
}
function photosFolder_() {
  const it = DriveApp.getFoldersByName(PHOTOS_FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.createFolder(PHOTOS_FOLDER_NAME);
}
function showPhotosFolder() {
  const url = photosFolder_().getUrl();
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(
    '<p style="font-family:sans-serif">Open the photos folder:<br><a href="' + url + '" target="_blank">' + PHOTOS_FOLDER_NAME + '</a></p>').setWidth(360).setHeight(110), 'Dog photos');
}
function refreshNow() { CacheService.getScriptCache().remove(CACHE_KEY); }

/* Fill in "Date added" and "Status" automatically, and clear the cache so edits show up */
function onEdit(e) {
  CacheService.getScriptCache().remove(CACHE_KEY);
  const sh = e.range.getSheet();
  if (sh.getName() !== 'Dogs' || e.range.getRow() < 2) return;
  const hdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim().toLowerCase());
  const nameC = hdr.indexOf('name') + 1, addC = hdr.indexOf('date added') + 1, stC = hdr.indexOf('status') + 1;
  for (let r = e.range.getRow(); r < e.range.getRow() + e.range.getNumRows(); r++) {
    if (!nameC || !sh.getRange(r, nameC).getValue()) continue;
    if (AUTO_ADOPTED_NEWS && stC && e.range.getColumn() <= stC && stC < e.range.getColumn() + e.range.getNumColumns()
        && /^adopted$/i.test(String(sh.getRange(r, stC).getValue()).trim())) {
      addAdoptedNews_(String(sh.getRange(r, nameC).getValue()).trim());
    }
    if (addC && !sh.getRange(r, addC).getValue()) sh.getRange(r, addC).setValue(new Date());
    if (stC && !sh.getRange(r, stC).getValue()) sh.getRange(r, stC).setValue('Available');
  }
}

function addAdoptedNews_(name) {
  const ss = SpreadsheetApp.getActive();
  const news = ss.getSheetByName('News') || sheet_(ss, 'News', NEWS_HEADERS);
  const last = lastFilledRow_(news);
  if (last > 1) {
    const rows = news.getRange(2, 1, last - 1, 6).getValues();
    const twoWeeks = Date.now() - 14 * 864e5;
    if (rows.some(r => /adopted/i.test(r[1]) && String(r[5]).trim().toLowerCase() === name.toLowerCase()
        && (!(r[0] instanceof Date) || r[0].getTime() > twoWeeks))) return; // already posted
  }
  news.getRange(last + 1, 1, 1, 6).setValues([[new Date(), 'Adopted', name + ' found a home! 🎉', '', '', name]]);
}
function lastFilledRow_(sh) {
  const v = sh.getRange(1, 1, Math.max(sh.getLastRow(), 1), 3).getValues();
  for (let i = v.length - 1; i >= 0; i--) if (v[i].some(x => x !== '' && x !== false)) return i + 1;
  return 0;
}

/* ---------- the app reads from here ---------- */
function doGet() {
  const cache = CacheService.getScriptCache();
  let json = cache.get(CACHE_KEY);
  if (!json) {
    json = JSON.stringify(buildData_());
    try { cache.put(CACHE_KEY, json, 300); } catch (err) { /* too big to cache; fine */ }
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function buildData_() {
  const ss = SpreadsheetApp.getActive();
  const dogs = rows_(ss.getSheetByName('Dogs'), DOG_KEYS)
    .filter(d => d.name && !/^(adopted|hidden)$/i.test(String(d.status || '').trim()));
  const folders = photoFolderMap_();
  const seen = {};
  dogs.forEach(d => {
    d.feature = d.feature === true ? 'yes' : String(d.feature || '');
    d.urgent = d.urgent === true ? 'yes' : String(d.urgent || '');
    d.status = d.status || 'Available';
    d.added = d.added instanceof Date ? Utilities.formatDate(d.added, TZ, 'yyyy-MM-dd') : String(d.added || '');
    let id = String(d.id || '').trim() || slug_(d.name);
    while (seen[id]) id += '-2';
    seen[id] = true; d.id = id;
    // photos: links typed in the Photos column, plus any pictures in the dog's Drive folder
    let photos = String(d.photos || '').split(/[\s,]+/).filter(Boolean).map(driveLink_);
    const f = folders[slug_(d.name)] || folders[slug_(d.id)];
    if (f) photos = photos.concat(folderPhotos_(f));
    d.photos = photos;
  });
  const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const events = rows_(ss.getSheetByName('Events'), EVENT_KEYS).filter(e => e.title && e.date).map(e => {
    e.date = e.date instanceof Date ? Utilities.formatDate(e.date, TZ, 'yyyy-MM-dd') : String(e.date);
    ['start', 'end'].forEach(k => { if (e[k] instanceof Date) e[k] = Utilities.formatDate(e[k], ss.getSpreadsheetTimeZone(), 'HH:mm'); else e[k] = String(e[k] || ''); });
    return e;
  }).filter(e => e.date >= today);
  const news = rows_(ss.getSheetByName('News'), NEWS_KEYS).filter(n => n.title).map(n => {
    n.date = n.date instanceof Date ? Utilities.formatDate(n.date, TZ, 'yyyy-MM-dd') : String(n.date || '');
    n.pin = n.pin === true ? 'yes' : String(n.pin || '');
    n.dog = String(n.dog || '');
    let photo = String(n.photo || '').split(/[\s,]+/).filter(Boolean).map(driveLink_)[0] || '';
    if (!photo && n.dog) { const f = folders[slug_(n.dog)]; if (f) photo = folderPhotos_(f)[0] || ''; }
    n.photo = photo;
    return n;
  }).sort((a, b) => (b.pin === 'yes') - (a.pin === 'yes') || b.date.localeCompare(a.date)).slice(0, 40);
  return { dogs: dogs, events: events, news: news, updated: new Date().toISOString() };
}

function rows_(sh, keys) {
  if (!sh || sh.getLastRow() < 2) return [];
  const v = sh.getDataRange().getValues();
  const hdr = v[0].map(h => keys[String(h).trim().toLowerCase()] || null);
  return v.slice(1).map(r => { const o = {}; hdr.forEach((k, i) => { if (k) o[k] = r[i]; }); return o; });
}
function slug_(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f\u02bb\u2018\u2019']/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
function photoFolderMap_() {
  const map = {};
  const it = photosFolder_().getFolders();
  while (it.hasNext()) { const f = it.next(); map[slug_(f.getName())] = f; }
  return map;
}
function folderPhotos_(folder) {
  const files = [];
  const it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (!/^image\//.test(f.getMimeType())) continue;
    try { if (f.getSharingAccess() !== DriveApp.Access.ANYONE_WITH_LINK) f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
    files.push(f);
  }
  // put a photo with "main" or "1" in its name first, then by name
  files.sort((a, b) => rank_(a.getName()) - rank_(b.getName()) || a.getName().localeCompare(b.getName()));
  return files.map(f => 'https://drive.google.com/thumbnail?id=' + f.getId() + '&sz=w1200');
}
function rank_(n) { return /main|cover|^1\b|^01/i.test(n) ? 0 : 1; }
function driveLink_(u) {
  const m = String(u).match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?.*id=)([\w-]+)/);
  return m ? 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w1200' : u;
}

/* ---------- inquiries come in here ---------- */
function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents || '{}');
    const clip = (s, n) => String(s || '').slice(0, n || 200);
    if (d.website) return json_({ ok: true });                       // spam trap
    if (!d.name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email || '')) return json_({ ok: false, error: 'missing' });

    const row = [new Date(), clip(d.dogName, 80), clip(d.name), clip(d.email), clip(d.phone, 40), clip(d.town),
      clip(d.home, 60), clip(d.pets), clip(d.message, 3000), ''];
    const sh = SpreadsheetApp.getActive().getSheetByName('Inquiries') || sheet_(SpreadsheetApp.getActive(), 'Inquiries', INQ_HEADERS);
    sh.appendRow(row);

    const link = APP_URL && d.dogId ? APP_URL.replace(/\/?$/, '/') + '#/dog/' + encodeURIComponent(d.dogId) : '';
    const body = [
      'New adoption inquiry from the app', '',
      'Dog: ' + row[1] + (link ? '  (' + link + ')' : ''),
      'Name: ' + row[2], 'Email: ' + row[3], 'Phone: ' + row[4], 'Lives in: ' + row[5],
      'Home: ' + row[6], 'Other pets: ' + row[7], '', 'Message:', row[8], '',
      'Reply to this email to answer them directly. All inquiries are saved on the Inquiries tab.'
    ].join('\n');
    MailApp.sendEmail({ to: NOTIFY_EMAIL, replyTo: row[3], name: 'Aloha ʻĪlio Adoption App',
      subject: '🐶 Inquiry about ' + row[1] + ' from ' + row[2], body: body });
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
