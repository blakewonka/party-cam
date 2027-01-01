import { createPortal } from 'react-dom';
import type { Poster } from '../shared/poster.ts';
import { pageOf, type Content } from './layout.ts';
import { PosterView, type ImageUrl } from './PosterView.tsx';

/** What comes out of the printer; not visible on the page. */
export function PrintedPoster({ poster, content, imageUrl }: { poster: Poster; content: Content; imageUrl: ImageUrl }) {
  const { width, height } = pageOf(poster);
  return createPortal(
    <div id="poster" aria-hidden="true">
      {/* No margins: browsers would print the organizer's address there. */}
      <style>{`@page { size: ${width}mm ${height}mm; margin: 0 } @media print { html, body { background: ${poster.background.color} !important } }`}</style>
      <PosterView poster={poster} content={content} imageUrl={imageUrl} />
    </div>, document.body);
}
