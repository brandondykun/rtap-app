import { useEffect, useState } from 'react';

import { getSymbolImage } from './get-symbol-image';

/** A symbol for menus and lists (points cropped to their graphic); null while it renders. */
export function useSymbolThumbnail(sidc: string): { uri: string } | null {
  const [image, setImage] = useState<{ uri: string } | null>(null);
  useEffect(() => {
    let live = true;
    void getSymbolImage(sidc, { trimmed: true }).then((img) => {
      if (live) setImage(img ? { uri: img.uri } : null);
    });
    return () => {
      live = false;
    };
  }, [sidc]);
  return image;
}

/**
 * Draws these thumbnails ahead of time, so a list that shows them later has them at once. One after another, after
 * `delayMs`: each is drawn on the JS thread, and a menu opening at the same moment should not wait on them. Returns the
 * stop (the ones not started yet are skipped).
 */
export function warmSymbolThumbnails(sidcs: readonly string[], delayMs = 0): () => void {
  let live = true;
  const timer = setTimeout(() => {
    void (async () => {
      for (const sidc of sidcs) {
        if (!live) return;
        await getSymbolImage(sidc, { trimmed: true });
      }
    })();
  }, delayMs);
  return () => {
    live = false;
    clearTimeout(timer);
  };
}
