import { useEffect, useState } from 'react';

const isDigit = (character?: string) => !!character && character >= '0' && character <= '9';

/** A figure whose digits roll to their new value, like the counter on a pump. It is plain text again once they stop. */
export function RollingFigure({ text }: { text: string }) {
  const [before, setBefore] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setBefore(text), 800);
    return () => clearTimeout(timer);
  }, [text]);
  if (before === text) return <>{text}</>;

  // Digits are matched from the right, so units roll from units.
  return <>{[...text].map((character, i) => {
    const old = before.at(i - text.length) ?? '';
    const start = i - text.length + before.length >= 0 && isDigit(old) ? Number(old) : 0;
    const steps = isDigit(character) ? (Number(character) - start + 10) % 10 : 0;
    if (!steps) return character;
    return (
      <span key={text + i} className="rolling-digit">{character}
        <span aria-hidden="true"><span style={{ '--steps': steps } as React.CSSProperties}>
          {Array.from({ length: steps + 1 }, (_, step) => <i key={step}>{(start + step) % 10}</i>)}
        </span></span>
      </span>
    );
  })}</>;
}
