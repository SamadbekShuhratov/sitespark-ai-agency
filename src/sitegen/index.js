// Website generator: (1) a one-page DEMO mock-up for a lead, (2) the full client
// site (multi-page frontend + wiring to the agency backend) after the contract.
import { esc } from '../util.js';
import { profileFor, prettyCategory } from './content.js';

const PAGE_TITLES = { index: 'Home', services: 'Services', about: 'About', contact: 'Contact', booking: 'Booking' };

export function siteCss([dark, accent, light]) {
  return `:root{--dark:${dark};--accent:${accent};--light:${light};--text:#1f2937;--muted:#6b7280}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--text);line-height:1.6;background:#fff}
a{color:var(--accent)}img{max-width:100%}.wrap{max-width:1080px;margin:0 auto;padding:0 20px}
header.top{position:sticky;top:0;z-index:5;background:rgba(255,255,255,.94);backdrop-filter:blur(8px);border-bottom:1px solid #eee}
header.top .wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;min-height:64px}
.brand{font-weight:800;font-size:1.15rem;color:var(--dark);text-decoration:none}nav a{margin-left:18px;text-decoration:none;color:var(--text);font-weight:500}nav a[aria-current]{color:var(--accent)}
.hero{background:linear-gradient(135deg,var(--dark),var(--accent));color:#fff;padding:88px 0 96px}.hero h1{font-size:clamp(2rem,5vw,3.2rem);line-height:1.15;margin:0 0 14px}
.hero p{font-size:1.15rem;opacity:.92;max-width:620px}.btn{display:inline-block;background:#fff;color:var(--dark);padding:13px 24px;border-radius:999px;font-weight:700;text-decoration:none;border:0;cursor:pointer;font-size:1rem}
.btn.alt{background:var(--accent);color:#fff}.btn.ghost{background:transparent;color:#fff;border:2px solid rgba(255,255,255,.7);margin-left:10px}
section{padding:64px 0}section.soft{background:var(--light)}h2{font-size:1.9rem;color:var(--dark);margin:0 0 22px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:20px}.card{background:#fff;border:1px solid #eee;border-radius:16px;padding:24px;box-shadow:0 2px 10px rgba(0,0,0,.04)}
.card h3{margin:0 0 6px;color:var(--dark)}.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px}.fact{background:#fff;border-radius:14px;padding:18px;border:1px solid #eee}.fact b{display:block;color:var(--muted);font-size:.8rem;text-transform:uppercase;letter-spacing:.05em}
form.f{display:grid;gap:12px;max-width:560px}form.f input,form.f textarea,form.f select{width:100%;padding:12px 14px;border:1px solid #d1d5db;border-radius:10px;font:inherit}form.f .hp{position:absolute;left:-9999px}
.note{padding:12px 14px;border-radius:10px;display:none}.note.ok{display:block;background:#ecfdf5;color:#065f46}.note.err{display:block;background:#fef2f2;color:#991b1b}
iframe.map{width:100%;height:320px;border:0;border-radius:16px}footer{background:var(--dark);color:#e5e7eb;padding:30px 0;font-size:.92rem}footer a{color:#fff}
.ribbon{background:#111;color:#fff;text-align:center;padding:8px 12px;font-size:.85rem}.ribbon a{color:#fde68a}
@media(max-width:700px){nav{display:none}.hero{padding:64px 0}.btn.ghost{margin:10px 0 0}}`;
}

function mapFrame(lat, lon) {
  if (!lat || !lon) return '';
  const d = 0.006;
  return `<iframe class="map" title="Map" loading="lazy" src="https://www.openstreetmap.org/export/embed.html?bbox=${lon - d}%2C${lat - d}%2C${Number(lon) + d}%2C${Number(lat) + d}&amp;layer=mapnik&amp;marker=${lat}%2C${lon}"></iframe>`;
}
const telHref = (p) => 'tel:' + String(p || '').replace(/[^\d+]/g, '');

// ---------------- 1. Demo mock-up for a lead ----------------
export function renderMockup(lead, { proposalUrl = '', copy = null } = {}) {
  const p = profileFor(lead.category);
  const tagline = copy?.tagline || p.tagline;
  const about = copy?.about || `${esc(lead.name)} is a ${prettyCategory(lead.category).toLowerCase()} in ${esc(lead.city || 'your city')}. This is a demo of how your new website could look — your real photos, prices and story go here.`;
  const services = copy?.services || p.services;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(lead.name)} — website demo</title><meta name="description" content="${esc(tagline)}"><meta name="robots" content="noindex">
<style>${siteCss(p.palette)}</style></head><body>
<div class="ribbon">✨ Free demo prepared for <b>${esc(lead.name)}</b> by SiteSpark${proposalUrl ? ` — <a href="${esc(proposalUrl)}">see prices &amp; launch it</a>` : ''}</div>
<header class="top"><div class="wrap"><a class="brand" href="#">${p.emoji} ${esc(lead.name)}</a><nav><a href="#services">Services</a><a href="#about">About</a><a href="#contact">Contact</a></nav></div></header>
<section class="hero"><div class="wrap"><h1>${esc(lead.name)}</h1><p>${esc(tagline)}</p>
${lead.phone ? `<a class="btn" href="${telHref(lead.phone)}">📞 ${esc(lead.phone)}</a>` : `<a class="btn" href="#contact">${esc(p.cta)}</a>`}<a class="btn ghost" href="#services">Our services</a></div></section>
<section id="services"><div class="wrap"><h2>What we offer</h2><div class="grid">${services.map(([h, d]) => `<div class="card"><h3>${esc(h)}</h3><p>${esc(d)}</p></div>`).join('')}</div></div></section>
<section id="about" class="soft"><div class="wrap"><h2>About us</h2><p>${about}</p><div class="facts">
${lead.address ? `<div class="fact"><b>Address</b>${esc(lead.address)}</div>` : ''}${lead.hours ? `<div class="fact"><b>Opening hours</b>${esc(lead.hours)}</div>` : ''}${lead.phone ? `<div class="fact"><b>Phone</b>${esc(lead.phone)}</div>` : ''}
</div></div></section>
<section id="contact"><div class="wrap"><h2>${esc(p.cta)}</h2>${mapFrame(lead.lat, lead.lon)}
<p style="margin-top:18px">In the live site this form delivers messages straight to your inbox.</p></div></section>
<footer><div class="wrap">© ${new Date().getFullYear()} ${esc(lead.name)} · Demo by SiteSpark AI Web Agency</div></footer></body></html>`;
}

// ---------------- 2. Full client site ----------------
export function buildSite(project, { apiBase }) {
  const b = project.brief; // merged lead + intake data
  const p = profileFor(b.category);
  const palette = b.colors?.length === 3 ? b.colors : (b.accent ? [p.palette[0], b.accent, p.palette[2]] : p.palette);
  const pages = project.pages;
  const services = (b.services?.length ? b.services : p.services.map(([n, d]) => ({ name: n, description: d, price: '' })));
  const year = new Date().getFullYear();
  const desc = (b.tagline || p.tagline).slice(0, 155);

  const nav = (cur) => pages.map(pg => `<a href="${pg === 'index' ? './' : pg + '.html'}"${pg === cur ? ' aria-current="page"' : ''}>${PAGE_TITLES[pg]}</a>`).join('');
  const layout = (cur, title, body) => `<!doctype html><html lang="${esc(b.lang || 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="stylesheet" href="assets/style.css">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="website">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'LocalBusiness', name: b.name, telephone: b.phone || undefined, address: b.address || undefined, openingHours: b.hours || undefined }).replace(/</g, '\\u003c')}</script>
</head><body><header class="top"><div class="wrap"><a class="brand" href="./">${p.emoji} ${esc(b.name)}</a><nav>${pages.length > 1 ? nav(cur) : ''}</nav></div></header>
<main>${body}</main>
<footer><div class="wrap">© ${year} ${esc(b.name)}${b.address ? ' · ' + esc(b.address) : ''}${b.phone ? ` · <a href="${telHref(b.phone)}">${esc(b.phone)}</a>` : ''}</div></footer>
<script src="assets/site.js" defer></script></body></html>`;

  const form = (kind) => `<form class="f" data-kind="${kind}" novalidate>
<input name="name" placeholder="Your name" required maxlength="80" aria-label="Your name">
<input name="phone" placeholder="Phone" maxlength="30" aria-label="Phone"><input name="email" type="email" placeholder="Email (optional)" maxlength="120" aria-label="Email">
${kind === 'booking' ? `<input name="date" type="date" required aria-label="Date"><select name="service" aria-label="Service">${services.map(s => `<option>${esc(s.name)}</option>`).join('')}</select>` : ''}
<textarea name="message" rows="4" placeholder="${kind === 'booking' ? 'Anything we should know?' : 'Your message'}" maxlength="2000" aria-label="Message"${kind === 'contact' ? ' required' : ''}></textarea>
<input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
<button class="btn alt" type="submit">${kind === 'booking' ? 'Send booking request' : 'Send message'}</button><div class="note" role="status"></div></form>`;

  const servicesBlock = `<div class="grid">${services.map(s => `<div class="card"><h3>${esc(s.name)}</h3><p>${esc(s.description || '')}</p>${s.price ? `<p><b>${esc(s.price)}</b></p>` : ''}</div>`).join('')}</div>`;
  const factsBlock = `<div class="facts">${b.address ? `<div class="fact"><b>Address</b>${esc(b.address)}</div>` : ''}${b.hours ? `<div class="fact"><b>Opening hours</b>${esc(b.hours)}</div>` : ''}${b.phone ? `<div class="fact"><b>Phone</b><a href="${telHref(b.phone)}">${esc(b.phone)}</a></div>` : ''}${b.email ? `<div class="fact"><b>Email</b><a href="mailto:${esc(b.email)}">${esc(b.email)}</a></div>` : ''}</div>`;
  const aboutText = esc(b.about || `${b.name} is a ${prettyCategory(b.category).toLowerCase()} in ${b.city || 'the city'}, serving local customers with care.`).replace(/\n/g, '<br>');
  const hero = `<section class="hero"><div class="wrap"><h1>${esc(b.name)}</h1><p>${esc(b.tagline || p.tagline)}</p>
<a class="btn" href="${pages.includes('booking') ? 'booking.html' : (pages.includes('contact') ? 'contact.html' : '#contact')}">${esc(p.cta)}</a>${b.phone ? `<a class="btn ghost" href="${telHref(b.phone)}">📞 ${esc(b.phone)}</a>` : ''}</div></section>`;

  const files = {};
  const single = pages.length === 1;
  files['index.html'] = layout('index', `${b.name} — ${prettyCategory(b.category)}${b.city ? ' in ' + b.city : ''}`, hero +
    `<section id="services"><div class="wrap"><h2>${single ? 'What we offer' : 'Popular services'}</h2>${servicesBlock}</div></section>
<section class="soft" id="about"><div class="wrap"><h2>About us</h2><p>${aboutText}</p>${factsBlock}</div></section>
${single ? `<section id="contact"><div class="wrap"><h2>Contact us</h2>${form('contact')}<br>${mapFrame(b.lat, b.lon)}</div></section>` : ''}`);
  if (pages.includes('services')) files['services.html'] = layout('services', `Services — ${b.name}`, `<section><div class="wrap"><h1>Services${services.some(s => s.price) ? ' &amp; prices' : ''}</h1>${servicesBlock}</div></section>`);
  if (pages.includes('about')) files['about.html'] = layout('about', `About — ${b.name}`, `<section><div class="wrap"><h1>About ${esc(b.name)}</h1><p>${aboutText}</p>${factsBlock}</div></section>`);
  if (pages.includes('contact')) files['contact.html'] = layout('contact', `Contact — ${b.name}`, `<section><div class="wrap"><h1>Contact us</h1>${factsBlock}<br>${form('contact')}<br>${mapFrame(b.lat, b.lon)}</div></section>`);
  if (pages.includes('booking')) files['booking.html'] = layout('booking', `Booking — ${b.name}`, `<section><div class="wrap"><h1>Book online</h1><p>Choose a date and we will confirm by phone.</p>${form('booking')}</div></section>`);
  files['404.html'] = layout('404', `Page not found — ${b.name}`, `<section><div class="wrap"><h1>Page not found</h1><p>Sorry, this page does not exist. <a href="./">Go to the home page</a>.</p></div></section>`);
  files['assets/style.css'] = siteCss(palette);
  files['assets/site.js'] = `(function(){var API=${JSON.stringify(apiBase + '/api/sites/' + project.slug + '/contact')};
document.querySelectorAll('form.f').forEach(function(f){f.addEventListener('submit',function(e){e.preventDefault();var n=f.querySelector('.note');
var d={};new FormData(f).forEach(function(v,k){d[k]=v});d.kind=f.dataset.kind;d.page=location.pathname;
if(!d.name||(!d.phone&&!d.email)){n.className='note err';n.textContent='Please enter your name and a phone or email.';return}
var btn=f.querySelector('button');btn.disabled=true;
fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)}).then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})})
.then(function(x){n.className='note '+(x.ok?'ok':'err');n.textContent=x.ok?'Thank you! We will contact you soon.':(x.j.error||'Could not send, please call us.');if(x.ok)f.reset()})
.catch(function(){n.className='note err';n.textContent='Network error — please call us.'}).finally(function(){btn.disabled=false})})})})();`;
  const site = project.liveUrl || project.previewUrl || '';
  files['robots.txt'] = `User-agent: *\nAllow: /\n${site ? `Sitemap: ${site.replace(/\/$/, '')}/sitemap.xml\n` : ''}`;
  files['sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map(pg => `<url><loc>${esc((site || '').replace(/\/$/, '') + '/' + (pg === 'index' ? '' : pg + '.html'))}</loc></url>`).join('')}</urlset>\n`;
  const csp = `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' ${new URL(apiBase).origin}; frame-src https://www.openstreetmap.org; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;
  files['_headers'] = `/*\n  Content-Security-Policy: ${csp}\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: DENY\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n  Strict-Transport-Security: max-age=31536000; includeSubDomains\n`;
  files['_redirects'] = `/index.html  /  301\n/home  /  301\n${b.domain ? `https://www.${b.domain}/*  https://${b.domain}/:splat  301!\n` : ''}`;
  return { files, csp };
}
