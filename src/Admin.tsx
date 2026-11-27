import { DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Archive, ArrowLeft, ArrowRight, Check, CheckCircle2, Copy, Download, ExternalLink, Eye, EyeOff, ImagePlus, Inbox, Loader2, Lock, LogOut, Mail, Plus, RotateCcw, Search, Star, Trash2, Upload, X } from 'lucide-react';
import { ADMIN_TOKEN_KEY, CURATED_STORAGE_KEY, Entry, Kind, adminHeaders, apiUrl, groups, kindLabel, uploadImage } from './App';
import './admin.css';

type StatusFilter = 'all' | 'published' | 'draft' | 'no-image' | 'featured';
type Toast = { tone: 'ok' | 'error'; text: string } | null;

const MAX_GALLERY = 8;
const SUMMARY_HINT = 180;

const slugify = (value: string) => value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const blank = (kind: Kind): Entry => ({ slug: '', kind, title: '', org: '', period: '', category: '', summary: '', body: [''], tags: [], status: 'draft', featured: false, gallery: [], related: [], externalLinks: [] });
const cover = (entry: Entry) => entry.image || entry.gallery?.[0];
const clone = (entry: Entry): Entry => JSON.parse(JSON.stringify(entry));

function timeAgo(value?: string) {
  if (!value) return '';
  const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60000);
  if (Number.isNaN(minutes)) return '';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  if (minutes < 43200) return `${Math.round(minutes / 1440)} d ago`;
  return new Date(value).toLocaleDateString();
}

type AdminProps = { siteEntries: Entry[]; onSave: (next: Entry[]) => Promise<void> };
type InboxItem = { _id: string; type: 'message' | 'testimonial'; name: string; email?: string; role?: string; relationship?: string; message: string; consent?: boolean; status: 'new' | 'read' | 'approved' | 'archived'; createdAt: string };

function Dashboard({ siteEntries, onSave, onLogout }: AdminProps & { onLogout: () => void }) {
  const [view, setView] = useState<'records' | 'inbox'>('records');
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const loadInbox = () => fetch(apiUrl('/api/inbox'), { headers: adminHeaders() }).then(r => (r.ok ? r.json() : [])).then(setInbox).catch(() => undefined);
  useEffect(() => { void loadInbox(); }, []);
  const unread = inbox.filter(i => i.status === 'new').length;
  const [kind, setKind] = useState<'all' | Kind>('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<Entry | null>(null);
  const [editingSlug, setEditingSlug] = useState<string | null>(null); // slug being edited; '' = new record
  const [baseline, setBaseline] = useState('');
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState<Toast>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [hasBrowserDrafts, setHasBrowserDrafts] = useState(() => Boolean(localStorage.getItem(CURATED_STORAGE_KEY)));
  const searchRef = useRef<HTMLInputElement>(null);

  const dirty = Boolean(form) && JSON.stringify(form) !== baseline;

  useEffect(() => { if (toast?.tone !== 'ok') return; const timer = window.setTimeout(() => setToast(null), 3500); return () => window.clearTimeout(timer); }, [toast]);
  useEffect(() => { const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); }; addEventListener('beforeunload', warn); return () => removeEventListener('beforeunload', warn); }, [dirty]);

  const counts = useMemo(() => {
    const byKind = Object.fromEntries(groups.map(g => [g.kind, 0])) as Record<Kind, number>;
    siteEntries.forEach(e => { byKind[e.kind] = (byKind[e.kind] || 0) + 1; });
    return {
      byKind,
      published: siteEntries.filter(e => e.status === 'published').length,
      draft: siteEntries.filter(e => e.status === 'draft').length,
      noImage: siteEntries.filter(e => !cover(e)).length,
      featured: siteEntries.filter(e => e.featured).length,
    };
  }, [siteEntries]);

  const visible = siteEntries.filter(e =>
    (kind === 'all' || e.kind === kind) &&
    (status === 'all' || (status === 'no-image' ? !cover(e) : status === 'featured' ? e.featured : e.status === status)) &&
    [e.title, e.org, e.category, e.tags.join(' ')].join(' ').toLowerCase().includes(query.trim().toLowerCase()));

  const commit = async (next: Entry[], success: string) => {
    setBusy('Saving…');
    try { await onSave(next); setHasBrowserDrafts(false); setToast({ tone: 'ok', text: success }); return true; }
    catch (error) { setHasBrowserDrafts(true); setToast({ tone: 'error', text: `Not saved to the server: ${error instanceof Error ? error.message : 'unknown error'}. A copy is kept in this browser.` }); return false; }
    finally { setBusy(''); }
  };
  const replace = (slug: string, patch: Partial<Entry>) => siteEntries.map(e => e.slug === slug ? { ...e, ...patch } : e);

  // ── Editor ────────────────────────────────────────────────
  const openEditor = (entry: Entry | null, asNew = false) => {
    if (dirty && !window.confirm('Discard your unsaved changes?')) return;
    const next = clone(entry ?? blank(kind === 'all' ? 'projects' : kind));
    next.gallery ??= []; next.related ??= []; next.externalLinks ??= [];
    if (!next.body.length) next.body = [''];
    setForm(next); setBaseline(JSON.stringify(next)); setErrors({});
    setEditingSlug(asNew || !entry ? '' : entry.slug);
  };
  const closeEditor = () => { if (dirty && !window.confirm('Discard your unsaved changes?')) return; setForm(null); setEditingSlug(null); };
  const update = <K extends keyof Entry>(key: K, value: Entry[K]) => setForm(prev => prev ? { ...prev, [key]: value } : prev);

  const save = async () => {
    if (!form || busy) return;
    const slug = form.slug.trim() || slugify(form.title);
    const problems: Record<string, string> = {};
    if (!form.title.trim()) problems.title = 'Give the record a title.';
    if (!form.summary.trim()) problems.summary = 'A short summary is required for cards and search.';
    if (!slug) problems.slug = 'Add a slug (used in the page address).';
    else if (siteEntries.some(e => e.slug === slug && e.slug !== editingSlug)) problems.slug = 'Another record already uses this slug.';
    setErrors(problems);
    if (Object.keys(problems).length) return;
    const clean: Entry = { ...form, slug, title: form.title.trim(), body: form.body.map(p => p.trim()).filter(Boolean), externalLinks: (form.externalLinks || []).filter(l => l.label.trim() && l.href.trim()) };
    const next = editingSlug ? siteEntries.map(e => e.slug === editingSlug ? clean : e) : [clean, ...siteEntries];
    if (await commit(next, editingSlug ? 'Changes saved' : 'Record created')) {
      const kept = { ...clean, body: clean.body.length ? clean.body : [''] };
      setForm(kept); setBaseline(JSON.stringify(kept)); setEditingSlug(slug);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && form) { e.preventDefault(); void save(); }
      else if (e.key === 'Escape' && form) closeEditor();
      else if (e.key === '/' && !form && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') { e.preventDefault(); searchRef.current?.focus(); }
    };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  });

  // ── Images ────────────────────────────────────────────────
  const addImages = async (files: FileList | File[] | null) => {
    if (!form || !files) return;
    const list = Array.from(files).filter(f => f.type.startsWith('image/'));
    const room = MAX_GALLERY - (form.gallery?.length || 0);
    if (!list.length) return;
    if (room <= 0) { setToast({ tone: 'error', text: `A record can hold up to ${MAX_GALLERY} images.` }); return; }
    setBusy(`Uploading ${Math.min(room, list.length)} image${list.length > 1 ? 's' : ''}…`);
    try {
      const urls = await Promise.all(list.slice(0, room).map(f => { if (f.size > 20 * 1024 * 1024) throw new Error(`${f.name} is larger than 20 MB`); return uploadImage(f); }));
      setForm(prev => prev ? { ...prev, gallery: [...(prev.gallery || []), ...urls], image: prev.image || urls[0] } : prev);
      if (list.length > room) setToast({ tone: 'error', text: `Only ${room} image(s) added — the limit is ${MAX_GALLERY}.` });
    } catch (error) { setToast({ tone: 'error', text: error instanceof Error ? error.message : 'Image upload failed' }); }
    finally { setBusy(''); }
  };
  const moveImage = (index: number, delta: number) => setForm(prev => {
    if (!prev?.gallery) return prev;
    const gallery = [...prev.gallery]; const target = index + delta;
    if (target < 0 || target >= gallery.length) return prev;
    [gallery[index], gallery[target]] = [gallery[target], gallery[index]];
    return { ...prev, gallery };
  });
  const removeImage = (url: string) => setForm(prev => {
    if (!prev) return prev;
    const gallery = (prev.gallery || []).filter(g => g !== url);
    return { ...prev, gallery, image: prev.image === url ? gallery[0] : prev.image };
  });

  // ── Quick actions ─────────────────────────────────────────
  const togglePublish = (e: Entry) => void commit(replace(e.slug, { status: e.status === 'published' ? 'draft' : 'published' }), e.status === 'published' ? `“${e.title}” moved to drafts` : `“${e.title}” is now public`);
  const toggleFeatured = (e: Entry) => void commit(replace(e.slug, { featured: !e.featured }), e.featured ? 'Removed from home page' : 'Featured on home page');
  const duplicate = (e: Entry) => openEditor({ ...clone(e), _id: undefined, updatedAt: undefined, slug: '', title: `${e.title} (copy)`, status: 'draft', featured: false }, true);
  const remove = (e: Entry) => {
    if (!window.confirm(`Delete “${e.title}”? This cannot be undone.`)) return;
    void commit(siteEntries.filter(x => x.slug !== e.slug), 'Record deleted').then(ok => { if (ok && editingSlug === e.slug) { setForm(null); setEditingSlug(null); } });
  };

  const syncBrowserDrafts = () => {
    try {
      const local = JSON.parse(localStorage.getItem(CURATED_STORAGE_KEY) || '[]') as Entry[];
      const known = new Set(siteEntries.map(e => e.slug));
      const merged = [...siteEntries.map(e => { const l = local.find(x => x.slug === e.slug); return l ? { ...l, _id: e._id } : e; }), ...local.filter(l => !known.has(l.slug)).map(l => ({ ...l, _id: undefined }))];
      void commit(merged, 'Browser drafts uploaded');
    } catch { setToast({ tone: 'error', text: 'Could not read the drafts saved in this browser.' }); }
  };
  const exportContent = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(siteEntries, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = `catelle-site-content-${new Date().toISOString().slice(0, 10)}.json`; link.click(); URL.revokeObjectURL(url);
  };
  const importContent = async (file?: File) => {
    if (!file) return;
    try {
      const incoming = JSON.parse(await file.text());
      if (!Array.isArray(incoming)) throw new Error('This file is not a content export.');
      const bySlug = new Map(siteEntries.map(e => [e.slug, e]));
      (incoming as Entry[]).forEach(e => bySlug.set(e.slug, { ...e, _id: bySlug.get(e.slug)?._id }));
      if (window.confirm(`Import ${incoming.length} records? Records with the same slug will be overwritten.`)) void commit([...bySlug.values()], `${incoming.length} records imported`);
    } catch (error) { setToast({ tone: 'error', text: error instanceof Error ? error.message : 'Could not import file' }); }
  };

  const publicHref = (e: Entry) => `/${e.kind}/${e.slug}`;

  return <div className="ad">
    <header className="ad-top">
      <a className="ad-brand" href="/">CN<span>.</span> <small>Admin</small></a>
      <label className="ad-search"><Search size={16} /><input ref={searchRef} value={query} onChange={e => setQuery(e.target.value)} placeholder="Search records  ( / )" aria-label="Search records" /></label>
      <div className="ad-top-actions">
        {busy && <span className="ad-busy"><Loader2 size={15} className="ad-spin" /> {busy}</span>}
        <a className="ad-btn ad-btn-ghost" href="/" target="_blank" rel="noreferrer">View site <ExternalLink size={14} /></a>
        <button className="ad-icon" onClick={onLogout} title="Log out" aria-label="Log out"><LogOut size={16} /></button>
        <button className="ad-btn ad-btn-primary" onClick={() => { setView('records'); openEditor(null); }}><Plus size={16} /><span className="ad-btn-label">New record</span></button>
      </div>
    </header>

    <div className="ad-body">
      <nav className="ad-side" aria-label="Content types">
        <button className={view === 'inbox' ? 'active' : ''} onClick={() => setView('inbox')}><Inbox size={14} /> Inbox {unread > 0 ? <span className="ad-badge">{unread}</span> : <span>{inbox.length}</span>}</button>
        <p className="ad-side-label">Content</p>
        <button className={view === 'records' && kind === 'all' ? 'active' : ''} onClick={() => { setView('records'); setKind('all'); }}>All records <span>{siteEntries.length}</span></button>
        {groups.map(g => <button key={g.kind} className={view === 'records' && kind === g.kind ? 'active' : ''} onClick={() => { setView('records'); setKind(g.kind); }}>{g.label} <span>{counts.byKind[g.kind]}</span></button>)}
        <p className="ad-side-label">Data</p>
        <button onClick={exportContent}><Download size={14} /> Export backup</button>
        <label className="ad-side-file"><Upload size={14} /> Import backup<input type="file" accept="application/json" hidden onChange={e => { void importContent(e.target.files?.[0]); e.currentTarget.value = ''; }} /></label>
        {hasBrowserDrafts && <button className="ad-warn" onClick={syncBrowserDrafts}><AlertCircle size={14} /> Upload drafts saved in this browser</button>}
      </nav>

      <main className="ad-main">{view === 'inbox' ? <InboxView items={inbox} reload={loadInbox} notify={setToast} /> : <>
        <div className="ad-stats">
          {([['published', 'Published', counts.published], ['draft', 'Drafts', counts.draft], ['no-image', 'Missing image', counts.noImage], ['featured', 'On home page', counts.featured]] as const).map(([key, label, value]) =>
            <button key={key} className={status === key ? 'active' : ''} onClick={() => setStatus(status === key ? 'all' : key)}><strong>{value}</strong><span>{label}</span></button>)}
        </div>

        <div className="ad-list-head">
          <h1>{kind === 'all' ? 'All records' : kindLabel(kind)}</h1>
          <span>{visible.length} shown{status !== 'all' && <button className="ad-link" onClick={() => setStatus('all')}>Clear filter</button>}</span>
        </div>

        <div className="ad-table" role="table">
          {visible.map(e => <div key={e.slug} role="row" className={'ad-row' + (editingSlug === e.slug ? ' selected' : '')} onClick={() => openEditor(e)}>
            <div className="ad-thumb">{cover(e) ? <img src={cover(e)} alt="" loading="lazy" /> : <ImagePlus size={18} />}</div>
            <div className="ad-row-main"><strong>{e.title}</strong><small>{[kind === 'all' && kindLabel(e.kind), e.org, e.period].filter(Boolean).join(' · ')}</small></div>
            <span className="ad-updated">{timeAgo(e.updatedAt)}</span>
            <div className="ad-row-actions" onClick={ev => ev.stopPropagation()}>
              <button className={'ad-pill ' + e.status} onClick={() => togglePublish(e)} title={e.status === 'published' ? 'Click to unpublish' : 'Click to publish'}>{e.status === 'published' ? <Eye size={13} /> : <EyeOff size={13} />}{e.status === 'published' ? 'Public' : 'Draft'}</button>
              <button className={'ad-icon' + (e.featured ? ' on' : '')} onClick={() => toggleFeatured(e)} title={e.featured ? 'Remove from home page' : 'Feature on home page'} aria-label="Toggle featured"><Star size={16} /></button>
              <a className={'ad-icon' + (e.status !== 'published' ? ' disabled' : '')} href={publicHref(e)} target="_blank" rel="noreferrer" title={e.status === 'published' ? 'Open public page' : 'Publish to view'} aria-label="Open public page" onClick={ev => { if (e.status !== 'published') ev.preventDefault(); }}><ExternalLink size={16} /></a>
              <button className="ad-icon" onClick={() => duplicate(e)} title="Duplicate" aria-label="Duplicate"><Copy size={16} /></button>
              <button className="ad-icon danger" onClick={() => remove(e)} title="Delete" aria-label="Delete"><Trash2 size={16} /></button>
            </div>
          </div>)}
          {!visible.length && <div className="ad-empty"><p>No records match.</p><button className="ad-btn ad-btn-ghost" onClick={() => { setQuery(''); setStatus('all'); setKind('all'); }}>Reset filters</button></div>}
        </div>
      </>}</main>
    </div>

    {form && <div className="ad-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) closeEditor(); }}>
      <aside className="ad-drawer" role="dialog" aria-label="Edit record">
        <header className="ad-drawer-head">
          <div><small>{editingSlug ? `Editing · ${kindLabel(form.kind)}` : 'New record'}</small><h2>{form.title || 'Untitled'}{dirty && <i className="ad-dirty" title="Unsaved changes" />}</h2></div>
          <div className="ad-drawer-actions">
            <button className="ad-btn ad-btn-primary" onClick={() => void save()} disabled={Boolean(busy) || (!dirty && Boolean(editingSlug))}>{busy ? <Loader2 size={15} className="ad-spin" /> : <Check size={15} />} {dirty || !editingSlug ? 'Save' : 'Saved'}</button>
            <button className="ad-icon" onClick={closeEditor} aria-label="Close editor"><X size={18} /></button>
          </div>
        </header>

        <div className="ad-drawer-body">
          <section className="ad-section">
            <div className="ad-grid3">
              <label>Type<select value={form.kind} onChange={e => update('kind', e.target.value as Kind)}>{groups.map(g => <option key={g.kind} value={g.kind}>{g.label}</option>)}</select></label>
              <label>Visibility<select value={form.status} onChange={e => update('status', e.target.value as Entry['status'])}><option value="draft">Draft (hidden)</option><option value="published">Published</option></select></label>
              <label className="ad-check"><input type="checkbox" checked={Boolean(form.featured)} onChange={e => update('featured', e.target.checked)} /> Feature on home page</label>
            </div>
          </section>

          <section className="ad-section">
            <h3>Basics</h3>
            <label>Title<input value={form.title} onChange={e => update('title', e.target.value)} autoFocus={!editingSlug} aria-invalid={Boolean(errors.title)} />{errors.title && <em className="ad-err">{errors.title}</em>}</label>
            <div className="ad-grid3">
              <label>Organisation / issuer<input value={form.org} onChange={e => update('org', e.target.value)} /></label>
              <label>Period / date<input value={form.period} onChange={e => update('period', e.target.value)} placeholder="e.g. June 2026 – Present" /></label>
              <label>Category<input value={form.category} onChange={e => update('category', e.target.value)} placeholder="e.g. Founded & led" /></label>
            </div>
            <label>Page address
              <div className="ad-slug"><span>/{form.kind}/</span><input value={form.slug} placeholder={slugify(form.title) || 'auto-from-title'} onChange={e => update('slug', slugify(e.target.value))} aria-invalid={Boolean(errors.slug)} /></div>
              {errors.slug ? <em className="ad-err">{errors.slug}</em> : <span className="ad-hint">Leave empty to generate it from the title. Changing it breaks links already shared.</span>}
            </label>
          </section>

          <section className="ad-section">
            <h3>Images</h3>
            <div className={'ad-drop' + (busy.startsWith('Uploading') ? ' loading' : '')}
              onDragOver={(e: DragEvent) => { e.preventDefault(); e.currentTarget.classList.add('over'); }}
              onDragLeave={e => e.currentTarget.classList.remove('over')}
              onDrop={(e: DragEvent<HTMLDivElement>) => { e.preventDefault(); e.currentTarget.classList.remove('over'); void addImages(e.dataTransfer.files); }}>
              <ImagePlus size={22} />
              <p><b>Drop images here</b> or <label className="ad-link">browse<input type="file" multiple accept="image/*" hidden onChange={e => { void addImages(e.target.files); e.currentTarget.value = ''; }} /></label></p>
              <span className="ad-hint">Resized automatically · up to {MAX_GALLERY} images · the ★ image is the cover used on cards</span>
            </div>
            {(form.gallery?.length || 0) > 0 && <div className="ad-media">
              {form.gallery!.map((url, i) => <figure key={url} className={form.image === url ? 'is-cover' : ''}>
                <img src={url} alt={`Image ${i + 1}`} />
                <figcaption>
                  <button onClick={() => update('image', url)} title="Use as cover" aria-label="Use as cover" className={form.image === url ? 'on' : ''}><Star size={14} /></button>
                  <button onClick={() => moveImage(i, -1)} disabled={i === 0} aria-label="Move left"><ArrowLeft size={14} /></button>
                  <button onClick={() => moveImage(i, 1)} disabled={i === form.gallery!.length - 1} aria-label="Move right"><ArrowRight size={14} /></button>
                  <button onClick={() => removeImage(url)} aria-label="Remove image" className="danger"><Trash2 size={14} /></button>
                </figcaption>
              </figure>)}
            </div>}
            {form.image && !form.gallery?.includes(form.image) && <div className="ad-media"><figure className="is-cover"><img src={form.image} alt="Cover" /><figcaption><span>Cover only</span><button onClick={() => update('image', form.gallery?.[0])} className="danger" aria-label="Remove cover"><Trash2 size={14} /></button></figcaption></figure></div>}
          </section>

          <section className="ad-section">
            <h3>Content</h3>
            <label>Summary <span className={'ad-count' + (form.summary.length > SUMMARY_HINT ? ' over' : '')}>{form.summary.length}/{SUMMARY_HINT}</span>
              <textarea rows={3} value={form.summary} onChange={e => update('summary', e.target.value)} aria-invalid={Boolean(errors.summary)} />
              {errors.summary ? <em className="ad-err">{errors.summary}</em> : <span className="ad-hint">Shown on cards and in search results.</span>}
            </label>
            <label>Full text <span className="ad-hint">Leave a blank line between paragraphs.</span>
              <textarea rows={10} value={form.body.join('\n\n')} onChange={e => update('body', e.target.value.split(/\n\s*\n/))} />
            </label>
            <label>Tags <span className="ad-hint">comma separated</span>
              <input value={form.tags.join(', ')} onChange={e => update('tags', e.target.value.split(',').map(t => t.trimStart()))} onBlur={() => update('tags', form.tags.map(t => t.trim()).filter(Boolean))} />
            </label>
          </section>

          <section className="ad-section">
            <h3>Links</h3>
            <label>Supporting document <span className="ad-hint">public PDF or web page</span><input type="url" placeholder="https://…" value={form.document || ''} onChange={e => update('document', e.target.value || undefined)} /></label>
            <div className="ad-links">
              {(form.externalLinks || []).map((link, i) => <div key={i} className="ad-link-row">
                <input placeholder="Label (e.g. LinkedIn post)" value={link.label} onChange={e => update('externalLinks', form.externalLinks!.map((l, j) => j === i ? { ...l, label: e.target.value } : l))} />
                <input type="url" placeholder="https://…" value={link.href} onChange={e => update('externalLinks', form.externalLinks!.map((l, j) => j === i ? { ...l, href: e.target.value } : l))} />
                <button className="ad-icon danger" onClick={() => update('externalLinks', form.externalLinks!.filter((_, j) => j !== i))} aria-label="Remove link"><X size={15} /></button>
              </div>)}
              <button className="ad-link" onClick={() => update('externalLinks', [...(form.externalLinks || []), { label: '', href: '' }])}><Plus size={14} /> Add external link</button>
            </div>
            <label>Related records
              <select value="" onChange={e => e.target.value && update('related', [...(form.related || []), e.target.value])}>
                <option value="">Add a related record…</option>
                {siteEntries.filter(e => e.slug !== form.slug && !form.related?.includes(e.slug)).map(e => <option key={e.slug} value={e.slug}>{kindLabel(e.kind)} — {e.title}</option>)}
              </select>
            </label>
            {(form.related?.length || 0) > 0 && <div className="ad-chips">{form.related!.map(slug => <span key={slug}>{siteEntries.find(e => e.slug === slug)?.title || slug}<button onClick={() => update('related', form.related!.filter(s => s !== slug))} aria-label="Remove"><X size={12} /></button></span>)}</div>}
          </section>

          {editingSlug && <section className="ad-section ad-danger-zone">
            <button className="ad-btn ad-btn-ghost" onClick={() => { const e = siteEntries.find(x => x.slug === editingSlug); if (e) duplicate(e); }}><Copy size={14} /> Duplicate</button>
            <button className="ad-btn ad-btn-danger" onClick={() => { const e = siteEntries.find(x => x.slug === editingSlug); if (e) remove(e); }}><Trash2 size={14} /> Delete record</button>
          </section>}
        </div>
        <footer className="ad-drawer-foot"><span className="ad-hint">Ctrl/⌘ + S to save · Esc to close</span></footer>
      </aside>
    </div>}

    {toast && <div className={'ad-toast ' + toast.tone} role={toast.tone === 'error' ? 'alert' : 'status'}>
      {toast.tone === 'ok' ? <Check size={16} /> : <AlertCircle size={16} />}<span>{toast.text}</span>
      <button onClick={() => setToast(null)} aria-label="Dismiss"><X size={14} /></button>
    </div>}
  </div>;
}

// ── Inbox: visitor messages and recommendations ───────────
function InboxView({ items, reload, notify }: { items: InboxItem[]; reload: () => Promise<void>; notify: (t: Toast) => void }) {
  const [filter, setFilter] = useState<'all' | 'message' | 'testimonial' | 'archived'>('all');
  const shown = items.filter(i => filter === 'archived' ? i.status === 'archived' : i.status !== 'archived' && (filter === 'all' || i.type === filter));
  const setStatus = async (item: InboxItem, status: InboxItem['status'], success: string) => {
    const r = await fetch(apiUrl(`/api/inbox/${item._id}`), { method: 'PUT', headers: adminHeaders(), body: JSON.stringify({ status }) });
    notify(r.ok ? { tone: 'ok', text: success } : { tone: 'error', text: 'Could not update this item.' }); await reload();
  };
  const remove = async (item: InboxItem) => {
    if (!window.confirm(`Delete this ${item.type === 'message' ? 'message' : 'recommendation'} from ${item.name}?`)) return;
    const r = await fetch(apiUrl(`/api/inbox/${item._id}`), { method: 'DELETE', headers: adminHeaders() });
    notify(r.ok ? { tone: 'ok', text: 'Deleted' } : { tone: 'error', text: 'Could not delete.' }); await reload();
  };
  const count = (f: typeof filter) => items.filter(i => f === 'archived' ? i.status === 'archived' : i.status !== 'archived' && (f === 'all' || i.type === f)).length;
  return <>
    <div className="ad-list-head"><h1>Inbox</h1><span>Messages and recommendations sent from the site popup</span></div>
    <div className="ad-filter">{([['all', 'All'], ['message', 'Messages'], ['testimonial', 'Recommendations'], ['archived', 'Archived']] as const).map(([key, label]) =>
      <button key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>{label} <span>{count(key)}</span></button>)}</div>
    <div className="ad-inbox">
      {shown.map(item => <article key={item._id} className={'ad-msg' + (item.status === 'new' ? ' unread' : '')} onClick={() => { if (item.status === 'new' && item.type === 'message') void setStatus(item, 'read', 'Marked as read'); }}>
        <header>
          <span className={'ad-type ' + item.type}>{item.type === 'message' ? 'Message' : 'Recommendation'}</span>
          {item.type === 'testimonial' && item.status === 'approved' && <span className="ad-type approved">On the site</span>}
          <time>{new Date(item.createdAt).toLocaleString()}</time>
        </header>
        <strong>{item.name}</strong>
        <small>{[item.role, item.relationship, item.email].filter(Boolean).join(' · ')}</small>
        <p>{item.message}</p>
        <footer onClick={e => e.stopPropagation()}>
          {item.email && <a className="ad-btn ad-btn-ghost" href={`mailto:${item.email}?subject=${encodeURIComponent('Re: your message on catelleningha.com')}`}><Mail size={14} /> Reply</a>}
          {item.type === 'testimonial' && item.status !== 'approved' && <button className="ad-btn ad-btn-primary" onClick={() => void setStatus(item, 'approved', 'Recommendation published on the home page')}><CheckCircle2 size={14} /> Approve & publish</button>}
          {item.type === 'testimonial' && item.status === 'approved' && <button className="ad-btn ad-btn-ghost" onClick={() => void setStatus(item, 'read', 'Removed from the site')}><EyeOff size={14} /> Unpublish</button>}
          {item.status === 'archived'
            ? <button className="ad-btn ad-btn-ghost" onClick={() => void setStatus(item, 'read', 'Moved back to inbox')}><RotateCcw size={14} /> Restore</button>
            : <button className="ad-btn ad-btn-ghost" onClick={() => void setStatus(item, 'archived', 'Archived')}><Archive size={14} /> Archive</button>}
          <button className="ad-icon danger" onClick={() => void remove(item)} aria-label="Delete"><Trash2 size={16} /></button>
        </footer>
      </article>)}
      {!shown.length && <div className="ad-empty"><Inbox size={22} /><p>Nothing here yet. New messages and recommendations from the site popup will appear here.</p></div>}
    </div>
  </>;
}

// ── Login gate ─────────────────────────────────────────────
export default function Admin(props: AdminProps) {
  const [state, setState] = useState<'checking' | 'locked' | 'open'>(() => (localStorage.getItem(ADMIN_TOKEN_KEY) ? 'checking' : 'locked'));
  const [error, setError] = useState('');
  const verify = async (password: string) => {
    const r = await fetch(apiUrl('/api/admin/login'), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${password}` } }).catch(() => null);
    if (r?.ok) return '';
    return ((await r?.json().catch(() => ({}))) as { message?: string } | undefined)?.message || 'Could not reach the server.';
  };
  useEffect(() => {
    if (state !== 'checking') return;
    void verify(localStorage.getItem(ADMIN_TOKEN_KEY) || '').then(problem => { if (problem) { localStorage.removeItem(ADMIN_TOKEN_KEY); setState('locked'); } else setState('open'); });
  }, [state]);
  const login = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get('password') || '');
    const problem = await verify(password);
    if (problem) { setError(problem); return; }
    localStorage.setItem(ADMIN_TOKEN_KEY, password);
    window.location.reload(); // reload so records are fetched with admin access (drafts included)
  };
  const logout = () => { localStorage.removeItem(ADMIN_TOKEN_KEY); setState('locked'); };
  if (state === 'open') return <Dashboard {...props} onLogout={logout} />;
  return <div className="ad ad-login-page">
    <form className="ad-login" onSubmit={login}>
      <span className="ad-login-icon"><Lock size={20} /></span>
      <h1>Admin</h1>
      <p>Enter the admin password to manage your site.</p>
      {state === 'checking' ? <Loader2 size={20} className="ad-spin" /> : <>
        <input name="password" type="password" placeholder="Password" autoFocus required autoComplete="current-password" />
        {error && <em className="ad-err">{error}</em>}
        <button className="ad-btn ad-btn-primary" type="submit">Log in</button>
      </>}
      <a href="/" className="ad-link">← Back to the site</a>
    </form>
  </div>;
}
