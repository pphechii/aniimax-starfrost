import fs from 'node:fs';
import path from 'node:path';
import { FACILITIES, SEASONS, LEVEL_UP_CHAINS, SPECIAL_RECIPES } from '../web/facility-config.js';

const readClean = (p) => fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
const norm = (s) => s.toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ').trim();

const localesDir = './web/locales';
const enPath = path.join(localesDir, 'en.json');
const thPath = path.join(localesDir, 'th.json');
const termsPath = './i18n/th-terms.json';

const ITEM_NAMES = {
  coins: 'Home Coins',
  wood_block: 'Wood Blocks',
  mineral_sand: 'Mineral Sand',
  umbral_sweet_and_spicy_sauce: 'Umbral Sweet and Spicy Sauce',
  honey_glazed_pumpkin_cup: 'Honey-Glazed Pumpkin Cup',
  coarse_sifted_ore: 'Coarse-Sifted Ore',
  river_washed_stones: 'River-Washed Stones',
  premium_river_washed_stones: 'Premium River-Washed Stones',
  sugar_roasted_chestnuts: 'Sugar-Roasted Chestnuts',
  flowers_in_a_bottle: 'Flowers in a Bottle',
  sweet_and_savory_mashed_potatoes: 'Sweet and Savory Mashed Potatoes',
};

const prettyItem = (id) =>
  ITEM_NAMES[id] ||
  id.split('_').map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join(' ');

const enList = JSON.parse(readClean(enPath));
const seenEn = new Set(enList);
const thCatalog = JSON.parse(readClean(thPath));

const discoveredAll = [];
const gameTerms = new Set(['Warm', 'Scorching', 'Cool', 'Freeze', 'Adequate']);

const addAll = (s) => {
  if (typeof s === 'string' && s.trim()) discoveredAll.push(s.trim());
};
const addTerm = (s) => {
  if (typeof s === 'string' && s.trim()) {
    gameTerms.add(s.trim());
    discoveredAll.push(s.trim());
  }
};

for (const f of FACILITIES) {
  [f.name, f.category, f.ability, f.personality].forEach(addTerm);
  if (f.tooltip) addAll(f.tooltip.replaceAll('&#10;', '\n'));
}

for (const s of SEASONS) {
  [s.name, s.currency, s.points].forEach(addTerm);
  [s.hint, s.budgetLabel].forEach(addAll);
  for (const note of s.recipeNotes || []) addTerm(prettyItem(note.name));
}

for (const chain of LEVEL_UP_CHAINS) chain.forEach((id) => addTerm(prettyItem(id)));
for (const r of SPECIAL_RECIPES) addTerm(prettyItem(r.name));

const html = readClean('./web/index.html');
for (const m of html.matchAll(/data-tooltip="([^"]+)"/g)) {
  addAll(m[1].replaceAll('&#10;', '\n'));
}

const skipCsv = new Set(['aniimo_requirements.csv', 'grower_steps.csv', 'unverified.csv']);
for (const file of fs.readdirSync('./data')) {
  if (!file.endsWith('.csv') || skipCsv.has(file)) continue;
  const [header, ...rows] = readClean(path.join('./data', file)).split(/\r?\n/).filter(Boolean);
  if (!header?.trim().startsWith('name,')) continue;
  for (const row of rows) {
    const [id] = row.split(',');
    if (id?.trim()) addTerm(prettyItem(id.trim()));
  }
}

let termsData = {
  _วิธีใช้: 'กรอกคำแปลไทยเฉพาะช่องว่างในหมวด pending แล้วรัน node scripts/sync-th.mjs คำที่แปลแล้วจะย้ายลงหมวด translated และประกอบใส่ Tooltip ให้อัตโนมัติ',
  pending: {},
  translated: { 'Starfrost Ode': 'น้ำค้างดาวหรรษา' },
};

if (fs.existsSync(termsPath)) {
  const loaded = JSON.parse(readClean(termsPath));
  termsData.pending = loaded.pending || {};
  termsData.translated = { ...termsData.translated, ...(loaded.translated || {}) };
}

for (const [k, v] of Object.entries(termsData.pending)) {
  if (typeof v === 'string' && v.trim() && v.trim() !== k) {
    termsData.translated[k] = v.trim();
    delete termsData.pending[k];
  }
}

for (const term of gameTerms) {
  if (termsData.translated[term]) continue;
  if (thCatalog[term] && thCatalog[term] !== term) {
    termsData.translated[term] = thCatalog[term];
    delete termsData.pending[term];
  } else if (!Object.hasOwn(termsData.pending, term)) {
    termsData.pending[term] = '';
  }
}

const sortedObj = (obj) =>
  Object.fromEntries(Object.keys(obj).sort((a, b) => a.localeCompare(b)).map((k) => [k, obj[k]]));

termsData.pending = sortedObj(termsData.pending);
termsData.translated = sortedObj(termsData.translated);
fs.mkdirSync(path.dirname(termsPath), { recursive: true });
fs.writeFileSync(termsPath, JSON.stringify(termsData, null, 2) + '\n', 'utf8');

const normMap = new Map();
for (const [k, v] of Object.entries(termsData.translated)) {
  normMap.set(norm(k), v);
}
const trTerm = (name) => termsData.translated[name] || normMap.get(norm(name)) || name;

function translateItemList(listStr) {
  return listStr
    .split(/,\s*/)
    .map((part) => {
      const envMatch = part.match(/^(.+?)\s*\((needs|need)\s+([^)]+)\)$/);
      if (envMatch) {
        return `${trTerm(envMatch[1].trim())} (ต้องการ ${trTerm(envMatch[3].trim())})`;
      }
      return trTerm(part.trim());
    })
    .join(', ');
}

function buildTooltipTh(enTooltip) {
  const lines = enTooltip.split('\n');
  const hasItems = lines.some((l) => /^Lv\.\d+:/.test(l) || /\((needs|need)\s+/.test(l));
  if (!hasItems) return thCatalog[enTooltip] || enTooltip;

  return lines
    .map((line) => {
      const lvMatch = line.match(/^(Lv\.\d+):\s*(.+)$/);
      if (lvMatch) return `${lvMatch[1]}: ${translateItemList(lvMatch[2])}`;
      const groupEnv = line.match(/^(.+?)\s*\((needs|need)\s+([^)]+)\)$/);
      if (groupEnv) {
        const items = groupEnv[1].split(/,\s*/).map((s) => trTerm(s.trim())).join(', ');
        return `${items} (ต้องการ ${trTerm(groupEnv[3].trim())})`;
      }
      return thCatalog[line] || line;
    })
    .join('\n');
}

for (const [k, v] of Object.entries(termsData.translated)) {
  thCatalog[k] = v;
}
for (const k of Object.keys(termsCatalogKeysMatchingNormalized(thCatalog, normMap))) {
  thCatalog[k] = normMap.get(norm(k));
}

function termsCatalogKeysMatchingNormalized(cat, map) {
  const out = {};
  for (const k of Object.keys(cat)) {
    if (map.has(norm(k))) out[k] = true;
  }
  return out;
}

for (const f of FACILITIES) {
  if (f.tooltip) {
    const enTip = f.tooltip.replaceAll('&#10;', '\n');
    thCatalog[enTip] = buildTooltipTh(enTip);
  }
}
for (const m of html.matchAll(/data-tooltip="([^"]+)"/g)) {
  const enTip = m[1].replaceAll('&#10;', '\n');
  thCatalog[enTip] = buildTooltipTh(enTip);
}

for (const s of SEASONS) {
  const curTh = trTerm(s.currency);
  const ptsTh = trTerm(s.points);
  if (s.budgetLabel === `${s.currency} you can spend on seeds a day`) {
    thCatalog[s.budgetLabel] = `${curTh} ที่ใช้ซื้อเมล็ดได้ต่อวัน`;
  }
  if (!thCatalog[s.hint] || thCatalog[s.hint] === s.hint || s.id === 'starfrost_ode') {
    const sunlamp = s.hint.includes('Sunlamp') ? ' พืชซีซันนี้โตใต้โคมไฟแสงอาทิตย์เท่านั้น' : '';
    thCatalog[s.hint] = `อีเวนต์ซีซันที่ใช้ ${curTh} ซื้อเมล็ดพันธุ์ การเตรียม ${curTh} ให้พอขึ้นอยู่กับคุณโดยแผนจะแสดงจำนวนที่ใช้${sunlamp} และไอเทมซีซันยังให้แต้ม ${ptsTh} ซึ่งจัดลำดับได้ในหมวดลำดับความสำคัญ`;
  }
}

let addedEn = 0;
for (const text of discoveredAll) {
  if (!seenEn.has(text)) {
    seenEn.add(text);
    enList.push(text);
    addedEn++;
  }
}
fs.writeFileSync(enPath, JSON.stringify(enList, null, 2) + '\n', 'utf8');

for (const file of fs.readdirSync(localesDir)) {
  if (!file.endsWith('.json') || file === 'en.json') continue;
  const filePath = path.join(localesDir, file);
  const catalog = file === 'th.json' ? thCatalog : JSON.parse(readClean(filePath));
  const targetKeys = file === 'zh-TW.json' ? discoveredAll : enList;
  for (const key of targetKeys) {
    if (!Object.hasOwn(catalog, key)) catalog[key] = key;
  }
  fs.writeFileSync(filePath, JSON.stringify(catalog, null, 2) + '\n', 'utf8');
}

console.log(`ซิงก์สำเร็จ! เพิ่มคีย์ใหม่ ${addedEn} รายการ | คำศัพท์ใหม่รอแปลใน i18n/th-terms.json: ${Object.keys(termsData.pending).length} คำ`);
