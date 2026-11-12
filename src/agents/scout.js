// Bekzod — Lead Scout. Finds REAL local businesses without a website using the
// OpenStreetMap Overpass API (free, no key). Never invents leads: if the data
// source is unreachable the task is Blocked with the reason.
import { Blocked } from '../engine.js';
import { prettyCategory } from '../sitegen/content.js';

const AMENITIES = 'restaurant|cafe|fast_food|bar|pub|ice_cream|dentist|clinic|doctors|pharmacy|veterinary|car_wash|car_rental|kindergarten|driving_school|language_school|music_school|training|beauty';

export function buildQuery(city, category, limit) {
  const area = `area["name"="${city}"]["boundary"="administrative"]->.a1;area["name:en"="${city}"]["boundary"="administrative"]->.a2;(.a1;.a2;)->.a;`;
  const noSite = '[!"website"][!"contact:website"][!"url"][!"brand:website"]';
  let sel;
  if (category) {
    const c = category.replace(/[^a-z_|]/gi, '');
    sel = `nwr(area.a)["name"]["amenity"~"^(${c})$"]${noSite};nwr(area.a)["name"]["shop"~"^(${c})$"]${noSite};nwr(area.a)["name"]["craft"~"^(${c})$"]${noSite};`;
  } else {
    sel = `nwr(area.a)["name"]["shop"]${noSite};nwr(area.a)["name"]["amenity"~"^(${AMENITIES})$"]${noSite};nwr(area.a)["name"]["craft"]${noSite};nwr(area.a)["name"]["office"~"^(company|lawyer|estate_agent|accountant|travel_agent|insurance)$"]${noSite};`;
  }
  return `[out:json][timeout:40];${area}(${sel});out center tags ${Math.max(limit * 8, 80)};`;
}

const CATEGORY_WORDS = { cafe: 'cafe', cafes: 'cafe', coffee: 'cafe', restaurant: 'restaurant', restaurants: 'restaurant', food: 'restaurant|cafe|fast_food',
  dentist: 'dentist', dentists: 'dentist', clinic: 'clinic|doctors', clinics: 'clinic|doctors', pharmacy: 'pharmacy', salon: 'hairdresser|beauty', salons: 'hairdresser|beauty',
  barber: 'hairdresser', beauty: 'hairdresser|beauty', 'car wash': 'car_wash', 'car repair': 'car_repair', auto: 'car_repair|car_wash|tyres', shop: '', shops: '',
  bakery: 'bakery', bakeries: 'bakery', florist: 'florist', kindergarten: 'kindergarten', 'driving school': 'driving_school', clothes: 'clothes', furniture: 'furniture' };

export function parseRequest(text, defaults) {
  const t = String(text || '').toLowerCase();
  let city = defaults.city; let category = null; let limit = defaults.limit;
  const cm = t.match(/\b(?:in|at|near)\s+([a-zA-Zʻ'`\- ]{3,30}?)(?:[,.;]|\s+(?:with|for|that|without|which|and)\b|$)/i);
  if (cm) city = cm[1].trim().replace(/\b\w/g, c => c.toUpperCase());
  const nm = t.match(/\b(\d{1,3})\b/); if (nm) limit = Math.min(50, Math.max(1, Number(nm[1])));
  for (const w of Object.keys(CATEGORY_WORDS).sort((a, b) => b.length - a.length)) if (t.includes(w)) { category = CATEGORY_WORDS[w] || null; break; }
  return { city, category, limit };
}

export function toLead(el, city) {
  const tg = el.tags || {};
  const cat = tg.amenity ? `amenity:${tg.amenity}` : tg.shop ? `shop:${tg.shop}` : tg.craft ? `craft:${tg.craft}` : tg.office ? `office:${tg.office}` : 'other';
  const addr = [tg['addr:street'] && `${tg['addr:street']} ${tg['addr:housenumber'] || ''}`.trim(), tg['addr:city'] || null].filter(Boolean).join(', ') || tg['addr:full'] || '';
  const phone = tg.phone || tg['contact:phone'] || tg['contact:mobile'] || '';
  const email = tg.email || tg['contact:email'] || '';
  const socials = { instagram: tg['contact:instagram'] || '', telegram: tg['contact:telegram'] || '', facebook: tg['contact:facebook'] || '' };
  let score = 1 + (phone ? 3 : 0) + (email ? 3 : 0) + (addr ? 1 : 0) + (tg.opening_hours ? 1 : 0) + (Object.values(socials).some(Boolean) ? 1 : 0);
  return {
    name: tg.name, nameLatin: tg['name:en'] || tg['name:uz'] || '', category: cat, categoryLabel: prettyCategory(cat), phone, email, address: addr, city,
    hours: tg.opening_hours || '', socials, lat: el.lat ?? el.center?.lat, lon: el.lon ?? el.center?.lon,
    source: 'OpenStreetMap', sourceId: `${el.type}/${el.id}`, sourceUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`, score
  };
}

async function overpass(urls, query, log) {
  let lastErr;
  for (const url of urls) {
    try {
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(query), signal: AbortSignal.timeout(60000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'SiteSpark-AI-Agency/1.0 (student project)' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()).elements || [];
    } catch (e) { lastErr = e; log.warn('scout', `Overpass endpoint failed: ${url}`, { error: e.message }); }
  }
  throw new Blocked(`OpenStreetMap Overpass API unreachable (${lastErr?.message}). No leads were invented; retry later.`);
}

export const scout = {
  async handle(task, ctx) {
    const { db, config, log } = ctx;
    const req = task.type === 'find_leads' ? { city: config.defaultCity, limit: config.leadsPerRun, ...task.payload }
      : parseRequest(`${task.title} ${task.description}`, { city: config.defaultCity, limit: config.leadsPerRun });
    const els = await (ctx.fetchPlaces || overpass)(config.overpassUrls, buildQuery(req.city, req.category, req.limit), log);
    const known = new Set(db.all('leads').map(l => l.sourceId));
    const fresh = els.filter(e => e.tags?.name).map(e => toLead(e, req.city)).filter(l => !known.has(l.sourceId))
      .sort((a, b) => b.score - a.score).slice(0, req.limit);
    if (!fresh.length) {
      return { status: 'Blocked', reason: `No new businesses without a website found in "${req.city}"${req.category ? ` for "${req.category}"` : ''} (${els.length} raw results, all already known or unnamed). Try another city or category.` };
    }
    const saved = fresh.map(l => db.insert('leads', { ...l, status: 'New', foundBy: task.id }));
    const top = saved.slice(0, task.payload?.mockups ?? config.autoMockupsPerRun);
    const lines = saved.map(l => `• ${l.id} ${l.name} — ${l.categoryLabel}${l.phone ? ', ☎ ' + l.phone : ''}${l.email ? ', ✉ ' + l.email : ''}${l.address ? ', ' + l.address : ''} (score ${l.score})`);
    return {
      output: `Found ${saved.length} businesses without a website in ${req.city}${req.category ? ` (${req.category})` : ''}. Source: OpenStreetMap.\n${lines.join('\n')}\n\nTop ${top.length} sent to design for demo websites.`,
      link: '/app#leads',
      handoffs: top.map(l => ({ agentId: 'designer', type: 'build_mockup', title: `Demo website for ${l.name}`, description: `Lead ${l.id} (${l.categoryLabel}, ${l.city}). Build a personalised one-page mock-up.`, priority: 'High', payload: { leadId: l.id }, dedupeKey: `mockup:${l.id}` }))
    };
  }
};
