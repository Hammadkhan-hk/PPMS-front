import { t } from '@/lib/i18n';

/** The tabs inside a page. The line under the chosen one slides across (motion.css). Put what they show in a Swap. */
export function Tabs({ names, value, onChange }: { names: string[]; value: string; onChange: (name: string) => void }) {
  return <div className="tabs">{names.map((name) => <button key={name} aria-pressed={value === name} className={value === name ? 'active' : ''} onClick={() => onChange(name)}>{t(name)}</button>)}</div>;
}
