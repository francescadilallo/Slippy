// Fills the App Store Connect draft from store/LISTING.md and store/screenshots. It never submits the app.
// Run by .github/workflows/app-store.yml. MODE=read only prints the current state. The log is public: no contacts, no keys.
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const { APPLE_KEY, APPLE_KEY_ID, APPLE_ISSUER_ID, MODE = 'read', BUILD = '' } = process.env;
const BUNDLE = 'com.francescadilallo.slippy', write = ['write', 'build', 'images', 'compliance'].includes(MODE);
const b64 = x => Buffer.from(x).toString('base64url');
function token() {
  const now = Math.floor(Date.now() / 1000);
  const body = b64(JSON.stringify({ alg: 'ES256', kid: APPLE_KEY_ID, typ: 'JWT' })) + '.' +
    b64(JSON.stringify({ iss: APPLE_ISSUER_ID, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' }));
  return body + '.' + crypto.sign('sha256', Buffer.from(body), { key: APPLE_KEY, dsaEncoding: 'ieee-p1363' }).toString('base64url');
}
async function api(method, url, data) {
  if (method !== 'GET' && !write) throw new Error('read mode');
  const res = await fetch('https://api.appstoreconnect.apple.com' + url, {
    method, headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' }, body: data && JSON.stringify({ data }) });
  const text = await res.text();
  if (!res.ok) {
    let why = text;
    try { why = JSON.parse(text).errors.map(e => `${e.code}: ${e.detail}`).join(' | '); } catch (_) {}
    throw new Error(`${method} ${url.split('?')[0]} ${res.status} ${why.replace(/\S+@\S+/g, '(email)').slice(0, 600)}`);
  }
  return text ? JSON.parse(text) : {};
}
const problems = [];
async function step(name, fn) {
  if (MODE === 'build' && name !== 'build') return; // leave texts edited by hand alone
  if (MODE === 'images' && !name.includes('screenshots')) return;
  if (MODE === 'compliance' && !name.startsWith('compliance')) return;
  try { const r = await fn(); console.log('ok   ' + name + (r ? ': ' + r : '')); return r; }
  catch (e) { problems.push(name); console.log(`::error::${name}: ${e.message}`); }
}

// ── texts ──
const md = fs.readFileSync(path.join(__dirname, 'LISTING.md'), 'utf8');
const section = title => md.split(`## ${title}\n`)[1].split('\n## ')[0];
const field = (text, name) => text.match(new RegExp(`\\*\\*${name}[^*]*\\*\\*[ ]*(.*)`))[1].trim();
const head = md.split('\n## ')[0];
const LANGS = {
  it: (s => ({ subtitle: field(s, 'Sottotitolo'), promo: field(s, 'Testo promozionale'), keywords: field(s, 'Parole chiave'), description: s.split('**Descrizione:**\n')[1].trim() }))(section('Italiano')),
  en: (s => ({ subtitle: field(s, 'Subtitle'), promo: field(s, 'Promotional text'), keywords: field(s, 'Keywords'), description: s.split('**Description:**\n')[1].trim() }))(section('English')),
};
const SUPPORT = field(head, 'Support URL'), PRIVACY = field(head, 'Privacy URL').split(' ')[0], COPYRIGHT = field(head, 'Copyright');
const NOTES = section('App Review notes').trim();
for (const [l, x] of Object.entries(LANGS))
  if (x.subtitle.length > 30 || x.promo.length > 170 || x.keywords.length > 100 || x.description.length > 4000) throw new Error('text too long: ' + l);

(async () => {
  if (MODE === 'check') { console.log(JSON.stringify({ LANGS, SUPPORT, PRIVACY, COPYRIGHT, NOTES }, null, 1)); return; }
  const app = (await api('GET', `/v1/apps?filter[bundleId]=${BUNDLE}`)).data.find(a => a.attributes.bundleId === BUNDLE);
  if (!app) throw new Error('app not found');
  const main = app.attributes.primaryLocale;
  console.log(`app: ${app.attributes.name} | main language ${main}`);
  const done = ['READY_FOR_SALE', 'READY_FOR_DISTRIBUTION', 'REPLACED_WITH_NEW_VERSION', 'REMOVED_FROM_SALE'];
  const info = (await api('GET', `/v1/apps/${app.id}/appInfos`)).data.find(i => !done.includes(i.attributes.state || i.attributes.appStoreState));
  const version = (await api('GET', `/v1/apps/${app.id}/appStoreVersions?filter[platform]=IOS`)).data.find(v => !done.includes(v.attributes.appVersionState || v.attributes.appStoreState));
  if (!info || !version) throw new Error('no editable version');
  const vstate = version.attributes.appVersionState || version.attributes.appStoreState;
  console.log(`version ${version.attributes.versionString} | ${vstate} | release ${version.attributes.releaseType}`);
  const infoLocs = (await api('GET', `/v1/appInfos/${info.id}/appInfoLocalizations`)).data;
  const verLocs = (await api('GET', `/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations`)).data;
  for (const l of infoLocs) console.log(`info ${l.attributes.locale}: name "${l.attributes.name}", subtitle "${l.attributes.subtitle || ''}", privacy ${l.attributes.privacyPolicyUrl || '-'}`);
  for (const l of verLocs) {
    const sets = (await api('GET', `/v1/appStoreVersionLocalizations/${l.id}/appScreenshotSets?include=appScreenshots`));
    console.log(`version ${l.attributes.locale}: description ${(l.attributes.description || '').length} chars, keywords ${(l.attributes.keywords || '').length}, screenshots ${(sets.included || []).length}`);
    for (const set of sets.data) {
      const shots = (await api('GET', `/v1/appScreenshotSets/${set.id}/appScreenshots`)).data;
      console.log(`  ${set.attributes.screenshotDisplayType}: ` + shots.map(x => `${x.attributes.fileName} ${(x.attributes.assetDeliveryState || {}).state}`).join(', '));
    }
  }
  const builds = (await api('GET', `/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=10`)).data;
  console.log('builds: ' + builds.map(b => `${b.attributes.version} ${b.attributes.processingState}`).join(', '));
  const linked = (await api('GET', `/v1/appStoreVersions/${version.id}/build`)).data;
  console.log('linked build: ' + (linked ? linked.attributes.version : 'none'));
  const age = (await api('GET', `/v1/appInfos/${info.id}/ageRatingDeclaration`)).data;
  console.log('age rating: ' + JSON.stringify(age.attributes));
  console.log('content rights: ' + app.attributes.contentRightsDeclaration);
  const missing = e => { if (/ 404 /.test(e.message)) return null; throw e; };
  const prices = await api('GET', `/v1/apps/${app.id}/appPriceSchedule?include=manualPrices,baseTerritory`).catch(missing);
  console.log('price: ' + (prices ? 'set' : 'not set'));
  const availability = await api('GET', `/v1/apps/${app.id}/appAvailabilityV2`).catch(missing);
  const places = availability?.data ? (await api('GET', `/v2/appAvailabilities/${availability.data.id}/territoryAvailabilities?include=territory&limit=200`)).data : [];
  const china = places.find(p => p.relationships?.territory?.data?.id === 'CHN');
  console.log(`countries: ${places.filter(p => p.attributes.available).length} of ${places.length}, mainland China: ${china ? china.attributes.available : 'not set'}`);
  if (!write) return;
  if (!['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED'].includes(vstate)) throw new Error('version not editable: ' + vstate);

  const locales = { it: 'it', en: [main, ...infoLocs.map(l => l.attributes.locale)].find(l => l.startsWith('en')) || 'en-US' };
  const name = infoLocs.find(l => l.attributes.locale === main).attributes.name;
  await step('categories', () => api('PATCH', `/v1/appInfos/${info.id}`, { type: 'appInfos', id: info.id, relationships: {
    primaryCategory: { data: { type: 'appCategories', id: 'FINANCE' } }, secondaryCategory: { data: { type: 'appCategories', id: 'PRODUCTIVITY' } } } }).then(() => ''));
  await step('version', () => api('PATCH', `/v1/appStoreVersions/${version.id}`, { type: 'appStoreVersions', id: version.id, attributes: { copyright: COPYRIGHT, releaseType: 'MANUAL' } }).then(() => 'released by hand after approval'));
  await step('age rating', () => {
    const levels = ['alcoholTobaccoOrDrugUseOrReferences', 'contests', 'gamblingSimulated', 'gunsOrOtherWeapons', 'medicalOrTreatmentInformation', 'profanityOrCrudeHumor',
      'sexualContentGraphicAndNudity', 'sexualContentOrNudity', 'horrorOrFearThemes', 'matureOrSuggestiveThemes', 'violenceCartoonOrFantasy', 'violenceRealistic', 'violenceRealisticProlongedGraphicOrSadistic'];
    const flags = ['advertising', 'ageAssurance', 'gambling', 'healthOrWellnessTopics', 'lootBox', 'messagingAndChat', 'parentalControls', 'unrestrictedWebAccess', 'userGeneratedContent',
      'datingAndRelationships', 'sharedLocation', 'socialMedia', 'socialMediaAgeRestricted'];
    const attributes = {};
    for (const k of Object.keys(age.attributes)) if (levels.includes(k)) attributes[k] = 'NONE'; else if (flags.includes(k)) attributes[k] = false;
    return api('PATCH', `/v1/ageRatingDeclarations/${age.id}`, { type: 'ageRatingDeclarations', id: age.id, attributes }).then(() => Object.keys(attributes).length + ' answers');
  });
  for (const [lang, x] of Object.entries(LANGS)) {
    const locale = locales[lang];
    await step(`${locale} subtitle and privacy`, async () => {
      const old = infoLocs.find(l => l.attributes.locale === locale), attributes = { subtitle: x.subtitle, privacyPolicyUrl: PRIVACY };
      if (old) await api('PATCH', `/v1/appInfoLocalizations/${old.id}`, { type: 'appInfoLocalizations', id: old.id, attributes });
      else {
        const create = n => api('POST', '/v1/appInfoLocalizations', { type: 'appInfoLocalizations', attributes: { locale, name: n, ...attributes }, relationships: { appInfo: { data: { type: 'appInfos', id: info.id } } } }).then(() => `name "${n}"`);
        // names are unique in the store: if the translated one is taken keep the main one
        return lang === 'it' ? create('Slippy: Scontrini e Spese').catch(e => { console.log('italian name refused: ' + e.message); return create(name); }) : create(name);
      }
    });
    let loc;
    await step(`${locale} texts`, async () => {
      // adding the language to the app may already have added it to the version
      const now = (await api('GET', `/v1/appStoreVersions/${version.id}/appStoreVersionLocalizations`)).data.find(l => l.attributes.locale === locale);
      const attributes = { description: x.description, keywords: x.keywords, promotionalText: x.promo, supportUrl: SUPPORT };
      loc = now ? (await api('PATCH', `/v1/appStoreVersionLocalizations/${now.id}`, { type: 'appStoreVersionLocalizations', id: now.id, attributes })).data
        : (await api('POST', '/v1/appStoreVersionLocalizations', { type: 'appStoreVersionLocalizations', attributes: { locale, ...attributes }, relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } } } })).data;
    });
    loc = loc || verLocs.find(l => l.attributes.locale === locale);
    // large display and medium display (the size Apple asks for)
    if (loc) for (const [type, folder] of [['APP_IPHONE_67', 'screenshots'], ['APP_IPHONE_61', 'screenshots/medium']]) await step(`${locale} screenshots ${type}`, async () => {
      const dir = path.join(__dirname, folder);
      const files = fs.readdirSync(dir).filter(f => f.startsWith(lang + '-') && f.endsWith('.jpg')).sort();
      let set = (await api('GET', `/v1/appStoreVersionLocalizations/${loc.id}/appScreenshotSets`)).data.find(s => s.attributes.screenshotDisplayType === type);
      set = set || (await api('POST', '/v1/appScreenshotSets', { type: 'appScreenshotSets', attributes: { screenshotDisplayType: type }, relationships: { appStoreVersionLocalization: { data: { type: 'appStoreVersionLocalizations', id: loc.id } } } })).data;
      // replace only the images this script uploaded before
      for (const s of (await api('GET', `/v1/appScreenshotSets/${set.id}/appScreenshots`)).data) if (files.includes(s.attributes.fileName)) await api('DELETE', `/v1/appScreenshots/${s.id}`);
      const ids = [];
      for (const f of files) {
        const bytes = fs.readFileSync(path.join(dir, f));
        const shot = (await api('POST', '/v1/appScreenshots', { type: 'appScreenshots', attributes: { fileName: f, fileSize: bytes.length }, relationships: { appScreenshotSet: { data: { type: 'appScreenshotSets', id: set.id } } } })).data;
        for (const op of shot.attributes.uploadOperations) {
          const r = await fetch(op.url, { method: op.method, headers: Object.fromEntries(op.requestHeaders.map(h => [h.name, h.value])), body: bytes.subarray(op.offset, op.offset + op.length) });
          if (!r.ok) throw new Error(`upload ${f} ${r.status}`);
        }
        await api('PATCH', `/v1/appScreenshots/${shot.id}`, { type: 'appScreenshots', id: shot.id, attributes: { uploaded: true, sourceFileChecksum: crypto.createHash('md5').update(bytes).digest('hex') } });
        ids.push(shot.id);
      }
      for (let i = 0; i < 40; i++) {
        const states = (await api('GET', `/v1/appScreenshotSets/${set.id}/appScreenshots`)).data.filter(s => ids.includes(s.id)).map(s => s.attributes.assetDeliveryState);
        const failed = states.find(s => s?.state === 'FAILED');
        if (failed) throw new Error(JSON.stringify(failed.errors));
        if (states.length === ids.length && states.every(s => s?.state === 'COMPLETE')) return `${ids.length} images accepted`;
        await new Promise(r => setTimeout(r, 6000));
      }
      throw new Error('Apple is still processing the images');
    });
  }
  await step('compliance: content rights', () => api('PATCH', `/v1/apps/${app.id}`, { type: 'apps', id: app.id, attributes: { contentRightsDeclaration: 'DOES_NOT_USE_THIRD_PARTY_CONTENT' } }).then(() => 'no third-party content'));
  // mainland China asks for a security assessment, an AI declaration and a local registration: Slippy is not offered there
  await step('compliance: mainland China', async () => {
    if (!china) return 'countries not chosen yet';
    if (china.attributes.available) await api('PATCH', `/v1/territoryAvailabilities/${china.id}`, { type: 'territoryAvailabilities', id: china.id, attributes: { available: false } });
    return 'not offered';
  });
  await step('review notes', async () => {
    const old = await api('GET', `/v1/appStoreVersions/${version.id}/appStoreReviewDetail`).then(r => r.data, e => { if (/ 404 /.test(e.message)) return null; throw e; });
    const attributes = { notes: NOTES, demoAccountRequired: false };
    if (old) await api('PATCH', `/v1/appStoreReviewDetails/${old.id}`, { type: 'appStoreReviewDetails', id: old.id, attributes });
    else await api('POST', '/v1/appStoreReviewDetails', { type: 'appStoreReviewDetails', attributes, relationships: { appStoreVersion: { data: { type: 'appStoreVersions', id: version.id } } } });
  });
  await step('build', async () => {
    const build = builds.find(b => b.attributes.version === BUILD);
    if (!build || build.attributes.processingState !== 'VALID') throw new Error(`build ${BUILD} not ready`);
    await api('PATCH', `/v1/appStoreVersions/${version.id}/relationships/build`, { type: 'builds', id: build.id });
    return BUILD;
  });
  if (problems.length) { console.log('not done: ' + problems.join(', ')); process.exitCode = 1; }
  else console.log('::notice::Draft updated, not submitted');
})().catch(e => { console.log('::error::' + e.message); process.exitCode = 1; });
