/**
 * usePsdThumbnails — one thumbnail URL per psd row, loaded in the background.
 *
 * Sequential on purpose: `File.read` has no range option, so each thumbnail is a
 * whole-file read (20 MB+ in a real book). Ten of those fired in parallel would
 * stall the panel on a disk and a memory spike; one at a time keeps the list
 * responsive and lets the rows paint as their previews arrive.
 *
 * The map is keyed by file name, which is what the row identity is here — the
 * same identity `psdFolder.getEntry(item.name)` uses everywhere else in the panel.
 */

import { useEffect, useState } from 'react';
import { thumbnailFor } from '../photoshop/psdThumbnails';

export type ThumbnailMap = Record<string, string | undefined>;

export function usePsdThumbnails(files: any[], psdFolder: any, version = 0): ThumbnailMap {
  const [thumbs, setThumbs] = useState<ThumbnailMap>({});

  // Identity of the list, not the array reference: `selectPSDs` rebuilds the
  // array on every panel re-render, and re-reading ten PSDs because a toast
  // appeared would be a bug you can feel.
  //
  // `version` is the panel's "something may have changed on disk" tick — bumped
  // when an exporter command finishes. It re-runs this effect; the (path, size,
  // mtime) cache then decides whether anything actually needs re-reading.
  const names = (files || []).map((item: any) => item && item.name).filter(Boolean).join('|');
  const folderPath = psdFolder && psdFolder.nativePath ? psdFolder.nativePath : '';

  useEffect(() => {
    let cancelled = false;
    setThumbs({});

    if (!psdFolder || !folderPath) return;
    void version; // dependency only: the cache decides what is actually re-read

    const fileNames = (files || []).map((item: any) => item && item.name).filter(Boolean);

    (async () => {
      for (const name of fileNames) {
        const url = await thumbnailFor(psdFolder, name).catch(() => null);
        if (cancelled) return;
        if (url) setThumbs((prev) => ({ ...prev, [name]: url }));
        // Yield between files so a re-render or a click is not stuck behind the
        // whole queue.
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [names, folderPath, version]);

  return thumbs;
}
