import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, type LucideIcon } from 'lucide-react';
import { rightToLeft, t } from '@/lib/i18n';

/** `note` is the quieter second part of a choice, such as a tank's fuel. Choices that follow each other with the same `group` get it as a heading. */
export type SelectOption = { id: string; name: string; note?: string; group?: string; disabled?: boolean };

type Props = {
  options: (string | SelectOption)[];
  /** Leave `value` out and give `defaultValue` when only the form needs the answer. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  name?: string;
  required?: boolean;
  placeholder?: string;
  icon?: LucideIcon;
  /** Only needed outside a <label>. */
  'aria-label'?: string;
};

const plain = ({ name, note }: SelectOption) => (note ? `${name} · ${note}` : name);

/**
 * The one dropdown of PPMS. A plain browser select stays underneath, so forms, "required" and the form's own
 * messages keep working. The list opens in the browser's top layer, so a drawer or a table never cuts it off.
 */
export function Select({ options, value, defaultValue = '', onChange, name, required, placeholder = 'Choose', icon: Icon, 'aria-label': ariaLabel }: Props) {
  const items = options.map((option): SelectOption => (typeof option === 'string' ? { id: option, name: option } : option));
  const [own, setOwn] = useState(defaultValue);
  const current = value ?? own;
  const chosen = items.findIndex((item) => item.id === current);
  /** The highlighted choice while the list is open, otherwise null. */
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null;
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const id = useId();

  const step = (from: number, by: number) => {
    let next = from;
    do next += by; while (items[next]?.disabled);
    return items[next] ? next : from;
  };
  const first = () => step(-1, 1), last = () => step(items.length, -1);
  const show = () => { trigger.current?.focus(); setActive(chosen >= 0 ? chosen : first()); };
  const close = () => setActive(null);
  function pick(index: number) {
    const item = items[index];
    if (item?.disabled) return;
    close();
    if (!item || item.id === current) return;
    setOwn(item.id);
    onChange?.(item.id);
  }

  // Place the list under the button, or above it when there is more room there.
  useLayoutEffect(() => {
    const menu = list.current, button = trigger.current;
    if (!open || !menu || !button) return;
    menu.showPopover?.();
    const place = () => {
      const box = button.getBoundingClientRect(), gap = 6, edge = 8;
      if (box.bottom < 0 || box.top > innerHeight) return close();
      const below = innerHeight - box.bottom - gap - edge, above = box.top - gap - edge;
      menu.style.minWidth = Math.min(box.width, innerWidth - 2 * edge) + 'px';
      const wanted = Math.min(menu.scrollHeight + 2, 372), up = below < wanted && above > below;
      const height = Math.min(wanted, up ? above : below);
      menu.style.maxHeight = height + 'px';
      menu.style.top = (up ? box.top - gap - height : box.bottom + gap) + 'px';
      menu.style.left = Math.max(edge, Math.min(rightToLeft() ? box.right - menu.offsetWidth : box.left, innerWidth - edge - menu.offsetWidth)) + 'px';
      menu.dataset.side = up ? 'up' : 'down';
    };
    place();
    const moved = (event: Event) => { if (event.target !== menu) place(); };
    const outside = (event: Event) => { if (!(wrap.current!.closest('label') ?? wrap.current!).contains(event.target as Node)) close(); };
    addEventListener('scroll', moved, true);
    addEventListener('resize', place);
    document.addEventListener('pointerdown', outside);
    return () => {
      removeEventListener('scroll', moved, true);
      removeEventListener('resize', place);
      document.removeEventListener('pointerdown', outside);
    };
  }, [open]);
  useEffect(() => {
    if (open) list.current?.querySelectorAll('[role=option]')[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  function onKeyDown(event: React.KeyboardEvent) {
    const { key } = event;
    if (key === 'Tab') return close();
    if (event.ctrlKey || event.metaKey || (event.altKey && !key.startsWith('Arrow'))) return;
    const recent = Date.now() - typed.current.at < 700;
    if (key.length === 1 && (key !== ' ' || (recent && typed.current.text))) {
      // Typing jumps to the choice that starts with those letters. One letter again and again goes through its matches.
      const text = (recent ? typed.current.text : '') + key.toLowerCase();
      typed.current = { text, at: Date.now() };
      const same = [...text].every((letter) => letter === text[0]);
      const from = (active ?? chosen) + (same ? 1 : 0), wanted = same ? text[0] : text;
      const found = items.map((_, i) => (i + Math.max(from, 0)) % items.length).find((i) => !items[i].disabled && items[i].name.toLowerCase().startsWith(wanted));
      if (found !== undefined || !open) setActive(found ?? (chosen >= 0 ? chosen : first()));
    } else if (!open) {
      if (!['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(key)) return;
      show();
    } else if (key === 'ArrowDown') setActive(step(active, 1));
    else if (key === 'ArrowUp') setActive(step(active, -1));
    else if (key === 'Home') setActive(first());
    else if (key === 'End') setActive(last());
    else if (key === 'Enter' || key === ' ') pick(active);
    else if (key === 'Escape') { event.stopPropagation(); close(); }
    else return;
    event.preventDefault();
  }

  return (
    <div className="select" ref={wrap} data-open={open || undefined}>
      <button ref={trigger} type="button" className="select-button" role="combobox" aria-label={ariaLabel && t(ariaLabel)} aria-haspopup="listbox" aria-expanded={open}
        aria-controls={open ? id : undefined} aria-activedescendant={open && items.length ? `${id}-${active}` : undefined} aria-required={required || undefined}
        onClick={() => (open ? close() : show())} onKeyDown={onKeyDown}>
        {Icon && <Icon size={16} aria-hidden="true" />}
        {items[chosen]
          ? <span className="select-text" dir="auto">{items[chosen].name}{items[chosen].note && <small>{items[chosen].note}</small>}</span>
          : <span className="select-text select-placeholder">{t(placeholder)}</span>}
        <ChevronDown className="select-arrow" size={17} aria-hidden="true" />
      </button>
      {/* When the form finds this empty, the browser puts its message here. A key press then goes back to the button. */}
      <select tabIndex={-1} aria-hidden="true" name={name} required={required} value={chosen >= 0 ? current : ''}
        onChange={(event) => pick(items.findIndex((item) => item.id === event.target.value))}
        onKeyDown={(event) => { trigger.current?.focus(); onKeyDown(event); }}>
        {chosen < 0 && <option value="" disabled>{t(placeholder)}</option>}
        {items.map((item) => <option key={item.id} value={item.id} disabled={item.disabled}>{plain(item)}</option>)}
      </select>
      {open && (
        <ul ref={list} id={id} popover="manual" role="listbox" aria-label={t(ariaLabel || 'Choices')} className="select-list"
          onMouseDown={(event) => event.preventDefault()} onClick={(event) => event.preventDefault()}>
          {items.map((item, i) => (
            <Fragment key={item.id}>
            {item.group && item.group !== items[i - 1]?.group && <li role="presentation" className="select-group">{item.group}</li>}
            <li id={`${id}-${i}`} role="option" aria-selected={i === chosen} aria-disabled={item.disabled || undefined} className={i === active ? 'active' : ''}
              onPointerMove={() => { if (!item.disabled && i !== active) setActive(i); }} onClick={() => pick(i)}>
              <span>{item.name}{item.note && <small>{item.note}</small>}</span>
              {i === chosen && <Check size={17} aria-hidden="true" />}
            </li>
            </Fragment>
          ))}
          {!items.length && <li className="select-none">{t('Nothing to choose from yet.')}</li>}
        </ul>
      )}
    </div>
  );
}
