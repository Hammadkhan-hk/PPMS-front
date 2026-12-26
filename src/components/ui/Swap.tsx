import { Component, createRef } from 'react';
import { rightToLeft } from '@/lib/i18n';

type Props = {
  /** Names what is shown. The movement plays when this changes, not when only the figures do. */
  view: string;
  /** The views from left to right. A later one comes in from the right, an earlier one from the left. */
  order?: string[];
  children: React.ReactNode;
};
type Before = { height: number; ghost: HTMLElement } | null;

const ease = 'cubic-bezier(.2, .75, .25, 1)';

/**
 * Changes from one view to the next smoothly: the old one slides out as a picture of itself, the new one slides in,
 * and the space around them grows or shrinks to fit. A class, because only a class can look at the page just before it changes.
 */
export class Swap extends Component<Props> {
  outer = createRef<HTMLDivElement>();
  inner = createRef<HTMLDivElement>();
  stop?: () => void;

  getSnapshotBeforeUpdate(before: Props): Before {
    if (before.view === this.props.view || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    const height = this.outer.current!.offsetHeight;
    this.stop?.();
    const ghost = this.inner.current!.cloneNode(true) as HTMLElement;
    ghost.querySelectorAll('[id]').forEach((part) => part.removeAttribute('id'));
    ghost.inert = true;
    ghost.setAttribute('aria-hidden', 'true');
    ghost.className = 'swap-ghost';
    return { height, ghost };
  }

  componentDidUpdate(before: Props, _state: unknown, was: Before) {
    if (!was) return;
    const { order = [], view } = this.props;
    const outer = this.outer.current!, inner = this.inner.current!;
    const way = Math.sign(order.indexOf(view) - order.indexOf(before.view)) * (rightToLeft() ? -1 : 1);
    const aside = (by: number) => (way ? `translateX(${by * way}px)` : `translateY(${Math.abs(by) / 3}px)`);
    const height = outer.offsetHeight;
    outer.classList.add('swapping');
    outer.append(was.ghost);
    const moves = [
      outer.animate([{ height: was.height + 'px' }, { height: height + 'px' }], { duration: 360, easing: ease }),
      was.ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: aside(-36) }], { duration: 130, easing: 'ease-out', fill: 'forwards' }),
      inner.animate([{ opacity: 0, transform: aside(48) }, { opacity: 1, transform: 'none' }], { duration: 360, delay: 90, easing: ease, fill: 'backwards' }),
    ];
    this.stop = () => {
      moves.forEach((move) => { move.onfinish = null; move.cancel(); });
      was.ghost.remove();
      outer.classList.remove('swapping');
      this.stop = undefined;
    };
    moves[2].onfinish = this.stop;
  }

  componentWillUnmount() {
    this.stop?.();
  }

  render() {
    return <div className="swap" ref={this.outer}><div ref={this.inner}>{this.props.children}</div></div>;
  }
}
