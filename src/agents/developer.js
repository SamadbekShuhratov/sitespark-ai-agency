// Timur — Full-Stack Developer. Builds the client site (frontend files) and wires
// the backend: contact/booking API with validation + rate limit, a password-protected
// client inbox (/sites/<slug>/admin), sitemap, robots, redirects and security headers.
import crypto from 'node:crypto';
import { buildSite } from '../sitegen/index.js';
import { hashPassword, encrypt } from '../util.js';

export function selfCheck(files, pages) {
  const problems = [];
  for (const pg of pages) {
    const f = files[pg + '.html'];
    if (!f) { problems.push(`missing ${pg}.html`); continue; }
    if (!/<title>[^<]{5,}<\/title>/.test(f)) problems.push(`${pg}: no title`);
    if (!/name="description"/.test(f)) problems.push(`${pg}: no meta description`);
    if (!/name="viewport"/.test(f)) problems.push(`${pg}: no viewport`);
    if ((f.match(/<h1/g) || []).length !== 1) problems.push(`${pg}: must have exactly one h1`);
  }
  for (const req of ['404.html', 'assets/style.css', 'assets/site.js', 'robots.txt', 'sitemap.xml', '_headers', '_redirects']) if (!files[req]) problems.push(`missing ${req}`);
  if (!/api\/sites\//.test(files['assets/site.js'] || '')) problems.push('form not wired to backend');
  return problems;
}

export const developer = {
  async handle(task, ctx) {
    const { db } = ctx;
    if (task.type === 'build_site' || task.type === 'fix_site') {
      const proj = db.get('projects', task.payload.projectId);
      if (!proj) return { status: 'Blocked', reason: 'Project not found' };
      const base = ctx.baseUrl();
      const previewUrl = `${base}/sites/${proj.slug}/`;
      db.update('projects', proj.id, { previewUrl });
      const { files, csp } = buildSite({ ...proj, previewUrl }, { apiBase: base });
      const problems = selfCheck(files, proj.pages);
      if (problems.length) return { status: 'Blocked', reason: `Build self-check failed: ${problems.join('; ')}` };

      const patch = { files, csp, status: 'Testing', builtAt: new Date().toISOString(), buildVersion: (proj.buildVersion || 0) + 1 };
      let pwNote = '';
      if (!proj.adminHash) { // client inbox credentials (sent to the client at handover, never logged)
        const pw = crypto.randomBytes(9).toString('base64url');
        patch.adminUser = 'owner'; patch.adminHash = hashPassword(pw); patch.adminSecret = encrypt(pw);
        pwNote = '\nClient inbox credentials generated (stored hashed + encrypted, delivered at handover).';
      }
      db.update('projects', proj.id, patch);
      const size = Object.values(files).reduce((s, f) => s + Buffer.byteLength(f), 0);
      return {
        output: `${task.type === 'fix_site' ? 'Rebuilt' : 'Built'} v${patch.buildVersion} of ${proj.brief.name}: ${Object.keys(files).length} files (${(size / 1024).toFixed(1)} KB) — pages ${proj.pages.join(', ')} + 404, CSS, JS form client.\nBackend: POST /api/sites/${proj.slug}/contact (validation, honeypot, rate-limit), client inbox /sites/${proj.slug}/admin (HTTP auth).${pwNote}\nPreview: ${previewUrl}`,
        link: previewUrl, artifacts: [{ type: 'build', id: proj.id }],
        handoffs: [{ agentId: 'qa', type: 'qa_site', title: `QA & security test: ${proj.brief.name}`, description: `Project ${proj.id} preview ${previewUrl}`, priority: 'High', payload: { projectId: proj.id, stage: 'preview' } }]
      };
    }
    return { output: `Engineering note for "${task.title}": reviewed request. Current builds: ${db.count('projects', p => p.files)} sites, ${db.count('projects', p => p.status === 'Live')} live. Any code change is shipped through build → QA → deploy so it is tested before release.` };
  }
};
