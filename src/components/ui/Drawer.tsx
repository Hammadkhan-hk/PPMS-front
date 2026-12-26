import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { t } from '@/lib/i18n';

type Props = {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  /** 'dialog' is the small centred box used for confirmations. */
  variant?: 'drawer' | 'dialog';
  /** Close on a click outside. Leave it off for forms, so a stray click cannot lose typed data. */
  closeOnOutsideClick?: boolean;
};

export function Drawer({ title, onClose, children, variant = 'drawer', closeOnOutsideClick }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      previous?.focus?.();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={variant === 'drawer' ? 'drawer tank-form-drawer' : 'tank-dialog'}
      aria-labelledby="drawer-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClose={() => { if (ref.current && !ref.current.open) onClose(); }}
      onMouseDown={(event) => { if (closeOnOutsideClick && event.target === event.currentTarget) onClose(); }}
    >
      <div className="drawer-head">
        <h2 id="drawer-title">{t(title)}</h2>
        <button type="button" className="icon-button" aria-label={t('Close')} onClick={onClose}><X size={20} /></button>
      </div>
      {children}
    </dialog>
  );
}
