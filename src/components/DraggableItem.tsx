import React, { useEffect, useRef } from 'react';

/**
 * One row of the "Photoshop Files" list.
 *
 * The row is an `sp-menu-item`, not a plain div: inside `sp-menu multiple` it
 * supplies the selection checkmark and the Spectrum text colour (a div inherits
 * the panel's default colour, which is black on the dark theme). Its leading
 * gutter is inside a shadow root, which is why the index cannot be nudged toward
 * the panel edge — that attempt was reverted rather than paid for with the
 * checkmark.
 *
 * The row only *reports* what happened — start, drop on this row, end. It does
 * not compute the reorder, because the index it would need (the drop target) is
 * simply its own `idx`: the drop listener lives on this row, so the event
 * bubbling to it can only have landed here.
 *
 * `thumb` is an object URL for the preview (see photoshop/psdThumbnails.ts);
 * undefined means it is still loading or the page has none, and the row shows a
 * neutral placeholder rather than shifting layout when the image arrives.
 */

/** Private payload type, so a drag from Finder/Explorer is not mistaken for ours. */
export const DRAG_MIME = 'application/x-kwik-psd';
export const DRAG_KIND = 'kwik-psd-row';

export interface DraggableItemProps {
  idx: number;
  item: string;
  thumb?: string;
  selected?: boolean;
  onDragStart: (idx: number) => void;
  onDragEnd: () => void;
  onDropOn: (idx: number) => void;
}

const DraggableItem = ({ idx, item, thumb, selected, onDragStart, onDragEnd, onDropOn }: DraggableItemProps) => {
  const rowRef = useRef<any>(null);

  /**
   * The checkmark is driven as a *property*, never as a React prop.
   *
   * React 17 has no custom-element property support: for a tag containing a dash
   * it stringifies unknown props into attributes. `selected={false}` therefore
   * became `selected="false"` — an attribute that is present, and spectrum reads
   * a boolean attribute by presence. The row could be checked but never unchecked,
   * which is exactly "click it again and nothing happens".
   *
   * Assigning `element.selected` is the same thing spectrum's own attribute
   * reflection does, so the item and this component agree after every click.
   */
  useEffect(() => {
    const row = rowRef.current;
    if (row && row.selected !== Boolean(selected)) row.selected = Boolean(selected);
  }, [selected]);

  const handleDragStart = (e) => {
    // The index also travels in the payload: it makes this a real drag in the
    // browser's eyes, and it gives anything outside this component something to
    // read. The reorder itself uses the table's ref, which cannot be lost to a
    // string/number mix-up.
    const payload = JSON.stringify({ kwik: DRAG_KIND, idx, item });
    try {
      e.dataTransfer.setData(DRAG_MIME, payload);
      e.dataTransfer.setData('text/plain', payload);
      e.dataTransfer.effectAllowed = 'move';
    } catch (_) {
      // setData unavailable: the drag still works through the ref
    }
    onDragStart(idx);
  };

  const handleDragOver = (e) => {
    // Required, and required *here*: without preventDefault on the element under
    // the pointer the browser refuses the drop and fires nothing at all.
    e.preventDefault();
    try {
      e.dataTransfer.dropEffect = 'move';
    } catch (_) {
      // read-only in some hosts
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    onDropOn(idx);
  };

  return (
    <div
      draggable
      onDragStart={handleDragStart}
      onDragEnd={onDragEnd}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <sp-menu-item ref={rowRef} key={idx} data-idx={idx} data-value={item} class="psd-row">
        {/* One flex row of content, so the menu item grows to hold the picture
            whether the host styles its height or its min-height. */}
        <span className="psd-row-inner">
          <span className="psd-row-index">{idx}</span>
          <span className="psd-thumb-slot">
            {thumb
              ? <img className="psd-thumb" src={thumb} alt="" draggable={false} />
              : <span className="psd-thumb psd-thumb--empty" />}
          </span>
          <span className="psd-row-name">{item}</span>
        </span>
      </sp-menu-item>
    </div>
  );
};

export default DraggableItem;
