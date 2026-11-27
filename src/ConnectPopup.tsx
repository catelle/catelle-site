import { FormEvent, useEffect, useRef, useState } from 'react';
import { Check, Loader2, MessageCircle, X } from 'lucide-react';
import { apiUrl } from './App';
import './connect.css';

// Network failures surface as a TypeError ("Failed to fetch"); show visitors something actionable instead.
const friendly = (err: unknown) => err instanceof TypeError ? 'Could not reach the server. Please try again, or email catelleningha@gmail.com.' : err instanceof Error ? err.message : 'Could not send. Please try again.';

type Tab = 'message' | 'testimonial';
type Phase = 'hidden' | 'open' | 'minimised';

const DISMISS_KEY = 'catelle-connect-dismissed';
const DISMISS_DAYS = 7;
const OPEN_DELAY_MS = 7000;
const relationships = ['Colleague', 'Manager', 'Client', 'Partner organisation', 'Programme participant', 'Mentee / student', 'Other'];

// The popup opens by itself once per visit; after it is closed or used, only the small button shows for a week.
const recentlyDismissed = () => {
  const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
  return Date.now() - at < DISMISS_DAYS * 86400000;
};

export default function ConnectPopup() {
  const [phase, setPhase] = useState<Phase>('hidden');
  const [tab, setTab] = useState<Tab>('message');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<Tab | null>(null);
  const [error, setError] = useState('');
  const startedAt = useRef(Date.now());

  useEffect(() => {
    if (recentlyDismissed()) { setPhase('minimised'); return; }
    const open = () => setPhase(p => (p === 'hidden' ? 'open' : p));
    const timer = window.setTimeout(open, OPEN_DELAY_MS);
    const onScroll = () => { if (window.scrollY > document.documentElement.scrollHeight * 0.35) open(); };
    addEventListener('scroll', onScroll, { passive: true });
    return () => { window.clearTimeout(timer); removeEventListener('scroll', onScroll); };
  }, []);

  useEffect(() => {
    if (phase !== 'open') return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  }, [phase]);

  const close = () => { localStorage.setItem(DISMISS_KEY, String(Date.now())); setPhase('minimised'); };
  const reopen = () => { startedAt.current = Date.now(); setSent(null); setError(''); setPhase('open'); };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setSending(true); setError('');
    try {
      const response = await fetch(apiUrl('/api/inbox'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...data, consent: data.consent === 'on', type: tab, startedAt: startedAt.current }) });
      if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { message?: string }).message || 'Something went wrong. Please try again.');
      setSent(tab); localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch (err) { setError(friendly(err)); }
    finally { setSending(false); }
  };

  if (phase === 'hidden') return null;
  if (phase === 'minimised') return <button className="cp-launcher" onClick={reopen} aria-label="Write to Catelle or leave a recommendation"><MessageCircle size={18} /><span>Write to me</span></button>;

  return <aside className="cp" role="dialog" aria-labelledby="cp-title">
    <button className="cp-close" onClick={close} aria-label="Close"><X size={18} /></button>
    {sent ? <div className="cp-done">
      <span className="cp-done-icon"><Check size={22} /></span>
      <h2 id="cp-title">{sent === 'message' ? 'Message sent.' : 'Thank you!'}</h2>
      <p>{sent === 'message' ? 'Thank you for reaching out — I’ll reply to you by email.' : 'Your recommendation means a lot. It will appear on the site once I have reviewed it.'}</p>
      <button className="cp-submit" onClick={close}>Close</button>
    </div> : <>
      <h2 id="cp-title">{tab === 'message' ? <>Let’s talk.<br />Write me a word.</> : <>Worked with me?<br />Leave a recommendation.</>}</h2>
      <p className="cp-lede">{tab === 'message' ? 'A project, a partnership, a speaking invitation or simply a question I read every message.' : 'A few words about our work together help others understand what I bring. Thank you for taking the time.'}</p>
      <div className="cp-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'message'} onClick={() => { setTab('message'); setError(''); }}>Write to me</button>
        <button role="tab" aria-selected={tab === 'testimonial'} onClick={() => { setTab('testimonial'); setError(''); }}>Recommend me</button>
      </div>
      <form className="cp-form" onSubmit={submit} key={tab}>
        <input name="website" tabIndex={-1} autoComplete="off" className="cp-hp" aria-hidden="true" />
        <input name="name" placeholder="Your name" required maxLength={120} autoComplete="name" />
        {tab === 'testimonial' && <>
          <input name="role" placeholder="Your role & organisation" maxLength={160} />
          <select name="relationship" defaultValue=""><option value="" disabled>How do we know each other?</option>{relationships.map(r => <option key={r}>{r}</option>)}</select>
        </>}
        <input name="email" type="email" placeholder={tab === 'message' ? 'Email address' : 'Email (optional, never shown)'} required={tab === 'message'} maxLength={200} autoComplete="email" />
        <textarea name="message" placeholder={tab === 'message' ? 'Your message' : 'Your recommendation'} required minLength={10} maxLength={4000} rows={4} />
        {tab === 'testimonial' && <label className="cp-consent"><input type="checkbox" name="consent" required /> I agree that my name, role and recommendation may be published on this site.</label>}
        {error && <p className="cp-error" role="alert">{error}</p>}
        <button className="cp-submit" type="submit" disabled={sending}>{sending ? <Loader2 size={16} className="cp-spin" /> : null}{tab === 'message' ? 'Send message' : 'Send recommendation'}</button>
      </form>
      <p className="cp-foot">Your details are only used to reply to you. No spam.</p>
    </>}
  </aside>;
}

type Testimonial = { _id: string; name: string; role?: string; relationship?: string; message: string };

// Approved recommendations on the home page; renders nothing until at least one is approved in the admin.
export function Testimonials() {
  const [items, setItems] = useState<Testimonial[]>([]);
  useEffect(() => { fetch(apiUrl('/api/testimonials')).then(r => (r.ok ? r.json() : [])).then(setItems).catch(() => setItems([])); }, []);
  if (!items.length) return null;
  return <section className="testimonials section-shell" aria-labelledby="testimonials-title">
    <div className="testimonials-head"><div><p className="kicker">Recommendations</p><h2 id="testimonials-title">What people who worked with me say.</h2></div></div>
    <div className="testimonial-grid">{items.map(t => <figure className="testimonial" key={t._id}>
      <blockquote>{t.message}</blockquote>
      <figcaption><strong>{t.name}</strong><span>{[t.role, t.relationship].filter(Boolean).join(' · ')}</span></figcaption>
    </figure>)}</div>
  </section>;
}

// Contact page form: saves to the admin Inbox (same endpoint as the popup) instead of opening an email app.
export function ContactForm() {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');
  const startedAt = useRef(Date.now());
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setState('sending'); setError('');
    try {
      const response = await fetch(apiUrl('/api/inbox'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...data, type: 'message', startedAt: startedAt.current }) });
      if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { message?: string }).message || 'Something went wrong. Please try again.');
      setState('sent');
    } catch (err) { setError(friendly(err)); setState('idle'); }
  };
  if (state === 'sent') return <div className="contact-form contact-sent" role="status">
    <span className="cp-done-icon"><Check size={22} /></span>
    <h2>Message sent.</h2>
    <p>Thank you for reaching out — I’ll reply to you by email.</p>
    <button className="button button-dark" onClick={() => { startedAt.current = Date.now(); setState('idle'); }}>Send another message</button>
  </div>;
  return <form className="contact-form" onSubmit={submit}>
    <input name="website" tabIndex={-1} autoComplete="off" className="cp-hp" aria-hidden="true" />
    <label>Name<input name="name" required maxLength={120} autoComplete="name" /></label>
    <label>Email<input name="email" type="email" required maxLength={200} autoComplete="email" /></label>
    <label>What would you like to discuss?<textarea name="message" rows={7} required minLength={10} maxLength={4000} /></label>
    {error && <p className="cp-error" role="alert">{error}</p>}
    <button className="button button-dark" type="submit" disabled={state === 'sending'}>{state === 'sending' ? <Loader2 size={16} className="cp-spin" /> : null}{state === 'sending' ? 'Sending…' : 'Send message'}</button>
  </form>;
}
