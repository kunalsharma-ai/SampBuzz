// Feature guide: every SampBuzz feature with what it is, why, how and where — searchable. Same content as the (i) popovers.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { HELP } from '../help';
import { Page } from '../ui';

const ORDER = ['Workspace', 'Channels', 'Ads Manager', 'Insights', 'Operations', 'Setup', 'Design Editor tools', 'Client portal'];
const NAME: Record<string, string> = { 'Marketing overview': 'Dashboard', 'dz:templates': 'Templates', 'dz:sizes': 'Resize', 'dz:text': 'Text', 'dz:elements': 'Elements', 'dz:bgs': 'Backgrounds', 'dz:uploads': 'Uploads', 'dz:brand': 'Brand', 'dz:data': 'Live data', 'dz:animate': 'Animate', 'dz:ai': 'AI tools', 'dz:comments': 'Comments', 'pt:over': 'Overview', 'pt:create': 'Create ad', 'pt:aud': 'Audience check', 'pt:social': 'My social pages', 'pt:proof': 'Proof of ads', 'pt:rep': 'Reports', 'pt:wallet': 'Wallet & invoices' };

export default function Guide() {
  const [q, setQ] = useState('');
  const items = useMemo(() => Object.entries(HELP).map(([k, h]) => ({ k, n: NAME[k] || k, h })).filter(({ n, h }) => !q.trim() || `${n} ${h.what} ${h.why} ${h.where} ${h.how.join(' ')} ${h.tip || ''}`.toLowerCase().includes(q.trim().toLowerCase())), [q]);
  return <Page title="Feature guide" sub={`Every SampBuzz feature — what it is, why to use it, how, and where. ${Object.keys(HELP).length} features. Look for the (i) button next to any screen title for the same help in place.`}>
    <input className="gd-search" type="search" aria-label="Search features" placeholder="Search: invoice, WhatsApp, resize, audience, GST…" value={q} onChange={(e) => setQ(e.target.value)} />
    {!items.length && <p className="muted" style={{ marginTop: 16 }}>No feature matches “{q}”.</p>}
    {ORDER.map((g) => { const list = items.filter((i) => i.h.group === g); if (!list.length) return null; return <section key={g}>
      <h2 className="gd-group">{g}</h2>
      <div className="gd-grid">{list.map(({ k, n, h }) => <article key={k} className="gd-card">
        <h3>{n}{h.path && <Link className="btn" to={h.path} style={{ fontSize: 12, padding: '4px 10px' }}>Open</Link>}</h3>
        <p>{h.what}</p>
        <details open={!!q.trim()}><summary>Why, how and where</summary><dl>
          <div><dt>Why use it</dt><dd>{h.why}</dd></div>
          <div><dt>How to use it</dt><dd><ol>{h.how.map((s) => <li key={s}>{s}</li>)}</ol></dd></div>
          <div><dt>Where it’s used</dt><dd>{h.where}</dd></div>
          {h.tip && <div className="ipop-tip">💡 {h.tip}</div>}
        </dl></details>
      </article>)}</div></section>; })}
  </Page>;
}
