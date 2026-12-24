// Places a Mantine Modal right under the button that opens it, with a quick fade and slide.
import { useLayoutEffect, useState, type RefObject } from 'react';
import type { ModalProps } from '@mantine/core';
import { ANCHORED_MENU_TRANSITION } from '@shared/transition';

/** Smallest distance to the window edges. */
const EDGE = 10;
/** Space between the button and the panel. */
const GAP = 10;

export function useAnchoredModal(
  button: RefObject<HTMLElement> | undefined,
  opened: boolean,
  side: 'left' | 'right'
): Partial<ModalProps> {
  const [at, setAt] = useState<{ top: number; x: number } | null>(null);

  useLayoutEffect(() => {
    if (!opened) return undefined; // keep the position while it closes
    const measure = () => {
      const r = button?.current?.getBoundingClientRect();
      if (!r || r.width === 0) return setAt(null);
      const x = side === 'left' ? r.left : window.innerWidth - r.right;
      setAt({ top: r.bottom + GAP, x: Math.max(EDGE, x) });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [button, opened, side]);

  // The panel is revealed outward from the corner under the button. No scaling: Mantine
  // measures the segmented button highlight while opening, and scaling breaks it.
  const { durationMs, openEasing, closeEasing, slidePx } = ANCHORED_MENU_TRANSITION;
  // top right bottom left: the small starting box sits next to the button.
  const closed = side === 'left' ? 'inset(0% 92% 94% 0% round 30px)' : 'inset(0% 0% 94% 92% round 30px)';
  const transitionProps: ModalProps['transitionProps'] = {
    transition: {
      // Negative insets leave room for the drop shadow.
      in: { opacity: 1, transform: 'translateY(0)', clipPath: 'inset(-60px -60px -60px -60px round 30px)' },
      out: { opacity: 0, transform: `translateY(-${slidePx}px)`, clipPath: closed },
      transitionProperty: 'opacity, transform, clip-path'
    },
    duration: durationMs,
    exitDuration: durationMs,
    timingFunction: opened ? openEasing : closeEasing
  };

  // Button not on screen: open in the middle, as before.
  if (!at) return { centered: true, transitionProps };

  return {
    transitionProps,
    styles: {
      inner: {
        alignItems: 'flex-start',
        justifyContent: side === 'left' ? 'flex-start' : 'flex-end',
        padding:
          side === 'left'
            ? `${at.top}px ${EDGE}px ${EDGE}px ${at.x}px`
            : `${at.top}px ${at.x}px ${EDGE}px ${EDGE}px`
      },
      content: { flexShrink: 1, maxHeight: `calc(100dvh - ${at.top + EDGE}px)` }
    }
  };
}
