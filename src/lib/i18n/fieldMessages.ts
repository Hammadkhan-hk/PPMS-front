import { language, t } from './index';

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function message({ validity, ...field }: { validity: ValidityState; type: string; min?: string; max?: string; minLength?: number }) {
  if (validity.valueMissing) return field.type === 'select-one' ? t('Choose one.') : t('Fill in this field.');
  if (validity.typeMismatch && field.type === 'email') return t('Enter an email address.');
  if (validity.tooShort) return t('Use at least {0} characters.', field.minLength);
  if (validity.rangeUnderflow && field.type === 'number') return t('Enter {0} or more.', field.min);
  if (validity.rangeOverflow && field.type === 'number') return t('Enter {0} or less.', field.max);
  return t('Check this field.');
}

/** The browser writes "Please fill out this field" in its own language. In Urdu and Sindhi the app's words take its place. */
export function watchFields() {
  const marked = new Set<Field>();
  const mark = (event: Event) => {
    const field = event.target as Field;
    if (language() === 'en' || field.validity.customError) return;
    const { min, max, minLength } = field as HTMLInputElement;
    field.setCustomValidity(message({ validity: field.validity, type: field.type, min, max, minLength }));
    marked.add(field);
  };
  // A field with a message counts as wrong, so the message goes before the next check, whatever filled the field in.
  const clear = () => { marked.forEach((field) => field.setCustomValidity('')); marked.clear(); };
  const events = ['pointerdown', 'click', 'keydown', 'input', 'change'];
  document.addEventListener('invalid', mark, true);
  events.forEach((name) => document.addEventListener(name, clear, true));
  return () => { document.removeEventListener('invalid', mark, true); events.forEach((name) => document.removeEventListener(name, clear, true)); };
}
