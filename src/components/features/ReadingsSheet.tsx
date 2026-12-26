import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { fuelColor, liters, money, number, pumped, revenue, type Row } from '@/lib/api/model';
import { priceAt, tankLevels } from '@/lib/api/operations';
import { formatDate, plural, today } from '@/lib/utils';
import { FormError } from '@/components/ui/Display';
import { Drawer } from '@/components/ui/Drawer';
import { PastDayNote } from './PastDayNote';
import { nameOf, total } from './pages/shared';
import { t } from '@/lib/i18n';

type Draft = Record<string, { closing?: string; testing?: string }>;
type Props = {
  db: Row;
  /** The shift this sheet was opened for. It stays the same, even if another one opens meanwhile. */
  shift: Row;
  save: (kind: string, entry: Row) => Promise<string>;
  onSaved: (text: string) => void;
  onClose: () => void;
};

/** The litres typed. Null when empty, NaN when it is not a number with up to 3 decimals. */
function figure(text: string) {
  const plain = text.replace(/[,\s]/g, '');
  return !plain ? null : /^\d+(\.\d{1,3})?$/.test(plain) ? Number(plain) : NaN;
}

/** Shown as people type it, so the digits of the opening and closing meter stand under each other. */
const typed = (meter: number) => meter.toLocaleString('en-US', { maximumFractionDigits: 3 });

/** Every nozzle of the open shift on one full screen. Nothing is saved until the end, and then all of it together. */
export function ReadingsSheet({ db, shift, save, onSaved, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const rows = (db.nozzles as Row[]).filter((n) => n.site === shift.site && n.status === 'Active').map((n) => {
    const readings: Row[] = db.meters.filter((m: Row) => m.nozzle === n.id && m.shift === shift.id && m.status !== 'Void');
    const last = readings.at(-1), product: Row = db.products.find((p: Row) => p.id === n.product) || {};
    // A reading split by a price change still needs its closing meter, so that one starts empty.
    const saved = { closing: last?.final ? typed(last.closing) : '', testing: String(last?.testing ?? 0) };
    const text = { ...saved, ...draft[n.id] }, closing = figure(text.closing), testing = figure(text.testing) ?? 0;
    const opening: number = last?.opening ?? n.opening, changed = !Object.is(closing, figure(saved.closing)) || testing !== (figure(saved.testing) ?? 0);
    const problem = !changed ? ''
      : closing === null ? t('Enter the closing meter.')
      : Number.isNaN(closing) || Number.isNaN(testing) ? t('Use numbers only, with up to 3 decimals.')
      : closing < opening ? t('Below the opening meter by {0}. Check the figure.', number(opening - closing))
      : testing > closing - opening + 1e-6 ? t('Testing is more than the litres pumped.') : '';
    const reading: Row | null = closing === null || problem ? null : { opening, closing, testing, product: n.product, rate: last?.rate ?? priceAt(product, shift.site) };
    return { n, product, text, opening, last, changed, problem, reading, before: readings.slice(0, -1) };
  });
  type Line = (typeof rows)[number];
  const fuels = [...new Set(rows.map((r) => r.n.product))].map((id) => ({ id, lines: rows.filter((r) => r.n.product === id) }));
  const counted = (lines: Line[]) => lines.flatMap((r) => [...r.before, ...(r.reading ? [r.reading] : [])]);

  // What is typed for a tank cannot be more than the fuel in it.
  const short = (db.tanks as Row[]).flatMap((tank) => {
    const lines = rows.filter((r) => r.n.tank === tank.id && r.changed && r.reading);
    if (!lines.length) return [];
    const left = tankLevels(db, tank).expected + total(lines, (r) => (r.last ? pumped(r.last) : 0)), sold = total(lines, (r) => pumped(r.reading!));
    return sold > left + 1e-6 ? [t('{0} has {1} L, but these readings take {2} L. Check them, or record the delivery first.', tank.name, number(left), number(sold))] : [];
  });
  const changed = rows.filter((r) => r.changed), empty = rows.filter((r) => figure(r.text.closing) === null).length;
  const ready = changed.length > 0 && !short.length && changed.every((r) => r.reading);
  const dirty = changed.length > 0, wrong = changed.filter((r) => r.problem).length;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null, dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLInputElement>('input[name=closing]')?.focus();
    return () => { dialog?.close(); previous?.focus?.(); };
  }, []);
  // Closing or reloading the browser tab asks too.
  useEffect(() => {
    if (!dirty) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);

  const leave = () => { if (saving) return; if (dirty) setLeaving(true); else onClose(); };
  const type = (id: string, key: 'closing' | 'testing', value: string) => { setError(''); setDraft((now) => ({ ...now, [id]: { ...now[id], [key]: value } })); };

  /** Enter and the arrows go to the same box of the next nozzle, as on paper. Enter on the last one goes to Save. */
  function move(event: React.KeyboardEvent<HTMLInputElement>) {
    const step = event.key === 'Enter' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const boxes = [...ref.current!.querySelectorAll<HTMLInputElement>(`input[name=${event.currentTarget.name}]`)];
    const next = boxes[boxes.indexOf(event.currentTarget) + step];
    if (next) { next.focus(); next.select(); } else if (event.key === 'Enter') ref.current!.querySelector<HTMLButtonElement>('button[type=submit]')?.focus();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving || !ready) return;
    setSaving(true);
    setError('');
    try {
      await save('Readings', { site: shift.site, shift: shift.id, readings: changed.map((r) => ({ row: r.n.id, closing: r.reading!.closing, testing: r.reading!.testing })) });
      onSaved(shift.date === today() ? t('{0} saved', plural(changed.length, 'reading')) : t('{0} saved to {1}', plural(changed.length, 'reading'), formatDate(shift.date)));
    } catch (problem) {
      setError((problem as Error).message || t('This could not be saved. Try again.'));
      setSaving(false);
    }
  }

  const all = counted(rows);
  return (
    <dialog ref={ref} className="readings-sheet" aria-labelledby="readings-title"
      onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); if (leaving) setLeaving(false); else leave(); } }}
      onCancel={(event) => { event.preventDefault(); if (event.target === event.currentTarget) leave(); }}
      // A browser may close it without asking on a second try, such as the back gesture on a phone. Then it comes back, with the question.
      onClose={(event) => { if (event.target === event.currentTarget && !ref.current?.open) { ref.current?.showModal(); leave(); } }}>
      <form onSubmit={submit} noValidate>
        <header>
          <div><h2 id="readings-title">{t('Enter all meter readings')}</h2><p>{t('{0}, shift for {1}', shift.site, formatDate(shift.date))}</p></div>
          <button type="button" className="icon-button" aria-label={t('Close')} onClick={leave}><X size={20} /></button>
        </header>
        <div className="readings-body"><div>
          <PastDayNote db={db} shift={shift} />
          {fuels.map(({ id, lines }) => (
            <section key={id} aria-label={lines[0].product.name} style={{ '--fuel': fuelColor(db, id) } as React.CSSProperties}>
              <div className="readings-fuel"><h3>{lines[0].product.name}</h3><span>{t('{0} per litre', money(priceAt(lines[0].product, shift.site)))}</span></div>
              {lines.map((r) => (
                <div className="reading-line" key={r.n.id} role="group" aria-label={r.n.name}>
                  <div className="reading-nozzle"><strong>{r.n.name}</strong><small>{nameOf(db.tanks, r.n.tank)}</small></div>
                  <label className="reading-meter">
                    <span>{t('Opening')}{' '}<b>{typed(r.opening)}</b></span>
                    <input name="closing" inputMode="decimal" autoComplete="off" placeholder={t('Closing meter')} aria-label={t('{0} closing meter', r.n.name)} aria-invalid={!!r.problem} aria-describedby={r.problem ? 'problem-' + r.n.id : undefined}
                      value={r.text.closing} onChange={(e) => type(r.n.id, 'closing', e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={move} />
                  </label>
                  <label className="reading-testing"><span>{t('Testing (L)')}</span>
                    <input name="testing" inputMode="decimal" autoComplete="off" aria-label={t('{0} testing litres', r.n.name)} value={r.text.testing} onChange={(e) => type(r.n.id, 'testing', e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={move} />
                  </label>
                  <dl><div><dt>{t('Net litres')}</dt><dd>{r.reading ? number(liters(r.reading)) : '—'}</dd></div><div><dt>{t('Sale')}</dt><dd>{r.reading ? money(revenue(r.reading)) : '—'}</dd></div></dl>
                  {r.problem && <p className="reading-problem" id={'problem-' + r.n.id}>{r.problem}</p>}
                  {!!r.before.length && <p className="reading-earlier">{t('Before the price change: {0} L, {1}. It is counted in the totals.', number(total(r.before, liters)), money(total(r.before, revenue)))}</p>}
                </div>
              ))}
              <div className="readings-total"><span>{t('{0} total', lines[0].product.name)}</span><b>{t('{0} L', number(total(counted(lines), liters)))}</b><b>{money(total(counted(lines), revenue))}</b></div>
            </section>
          ))}
        </div></div>
        <footer>
          <div className="readings-messages" aria-live="polite">{short.map((text) => <FormError key={text}>{text}</FormError>)}<FormError>{error}</FormError></div>
          <dl><div><dt>{t('FM')}</dt><dd>{t('{0} L', number(total(all, liters)))}</dd></div><div><dt>{t('Fuel sales')}</dt><dd>{money(total(all, revenue))}</dd></div></dl>
          <p role="status">{wrong ? t('{0} to check', plural(wrong, 'reading')) : empty ? t('{0} still empty', plural(empty, 'nozzle')) : t('Every nozzle has a reading')}</p>
          <button type="button" className="button" onClick={leave}>{dirty ? t('Discard') : t('Close')}</button>
          <button type="submit" className="button primary" disabled={saving || !ready}>{saving ? t('Saving…') : changed.length ? t('Save {0}', plural(changed.length, 'reading')) : t('Save readings')}</button>
        </footer>
      </form>
      {leaving && <Drawer title="Discard these readings?" variant="dialog" onClose={() => setLeaving(false)}>
        <div className="drawer-body"><p>{t('What you typed for {0} has not been saved and will be lost.', plural(changed.length, 'nozzle'))}</p></div>
        <div className="drawer-footer"><button type="button" className="button" onClick={() => setLeaving(false)}>{t('Keep editing')}</button><button type="button" className="button danger-text" onClick={onClose}>{t('Discard readings')}</button></div>
      </Drawer>}
    </dialog>
  );
}
