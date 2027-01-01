// Outlined like the library's own icons, for the two it doesn't have.
import type { SVGProps } from 'react';

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const FlashOff = (props: SVGProps<SVGSVGElement>) => (
  <svg width="1em" height="1em" viewBox="0 0 24 24" aria-hidden="true" {...line} {...props}>
    <path d="M9.6 9.700 5 14h6l-1 8 4.800-6.100M12.700 6.800 14 2l-3.300 3.800M17 10h2l-1 1.200M17 10h-2.600M3.500 3.500l17 17" />
  </svg>
);
export const FlipCamera = (props: SVGProps<SVGSVGElement>) => (
  <svg width="1em" height="1em" viewBox="0 0 24 24" aria-hidden="true" {...line} {...props}>
    <path d="M20 10a8.300 8.300 0 0 0-15-2.500M4 14a8.300 8.300 0 0 0 15 2.500M4.500 3v5h5M19.500 21v-5h-5" />
  </svg>
);
