import React, { useState, useEffect, useRef } from 'react';
import DraggableItem from './DraggableItem';

import { app } from 'photoshop'
import { storage } from 'uxp';

import { loadUnmergedGroups } from '../commands/groupsHandler'
import { usePsdThumbnails } from './usePsdThumbnails'

const executeAsModal = require("photoshop").core.executeAsModal;

import '../style.css';

import { selectPSDs, setKwikConfig } from '../commands/selectPSDHandler';
import { moveItem } from '../utils/pageOrder';
import { isFile } from '../utils/storage';
import { openInVSCode } from '../utils/vscode';

export interface Props {
  files:any;
  psdFolder:storage.Folder;
  // selections:any;
  setSelections:any;
  setFiles:any;
  selected:boolean;
  projectFolder: any;
  bookFolder: any;
  setGroups:any;
  /** Bumped when work finished; re-checks the previews without re-reading them. */
  thumbVersion?: number;
  /**
   * Text filter for the page list, owned by App because the field sits beside the
   * "Open" button. It only narrows what is drawn: `items` stays the full, ordered
   * page list, so every handler is still given the real page index — that index is
   * the page order in the book, and filtering must never renumber it.
   */
  filter?: string;
}

/** Click vs double-click window, in ms. */
const CLICK_DELAY = 200;

export const DroppableTable: React.FC<Props> =(props:Props)=> {
  const [items, setItems] = useState<any[]>([]);

  const needle = (props.filter || '').trim().toLowerCase();

  // Rows to draw, each paired with its position in the full list (the page index).
  const visible = items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => !needle || String(item && item.name).toLowerCase().includes(needle));

  // The preview embedded in each .psd, read in the background (sequential: one
  // whole-file read per row). Rows paint immediately and fill in as they land.
  const thumbs = usePsdThumbnails(props.files, props.psdFolder, props.thumbVersion || 0);

  /**
   * itemsRef mirrors `items` for the async handlers below.
   *
   * A drop, a click-timer callback and a double-click all run after the render
   * that scheduled them, so reading `items` from the closure can see an order
   * that a thumbnail has already replaced. The ref always has the current one.
   */
  const itemsRef = useRef<any[]>([]);
  itemsRef.current = items;

  /** Index currently being dragged — the only place the drag origin lives. */
  const dragFrom = useRef<number | null>(null);

  /**
   * When the last drop happened, so the click that can follow a drag does not
   * also toggle the row. Chrome usually suppresses it, but "usually" is how the
   * list came to deselect a page at random when the user dragged it.
   */
  const lastDropAt = useRef(0);
  const DRAG_CLICK_GRACE_MS = 400;

  /**
   * Click/double-click state, in refs.
   *
   * These were `let` declarations in the component body, which are re-created on
   * every render: the pending timer from the first click became unreachable to
   * the second click's handler, so a re-render inside the 200 ms window (a
   * thumbnail landing, a toast, a selection change) turned every double-click
   * into "open the document AND toggle the row" — or into nothing at all, if the
   * stale timer ran first. Intermittent by construction.
   */
  const clickTimer = useRef<any>(null);
  const doubleClicked = useRef(false);

  useEffect(() => () => {
    if (clickTimer.current) clearTimeout(clickTimer.current);
  }, []);

  /**
   * Seed the order from the file list, on content change only.
   *
   * The old effect depended on `props.files` by identity, which changes on any
   * re-scan — and reset a drag-reordered list back to disk order mid-session.
   * `selected` is deliberately not a dependency: "select all" must not reshuffle
   * the pages.
   */
  const filesSignature = (props.files || []).map((file: any) => file && file.name).join('|');
  useEffect(() => {
    setItems((props.files || []).slice());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filesSignature]);

  // "Select all" toggles every row. The entries are UXP File handles shared with
  // the parent, so `selected` is written in place and a new array is published —
  // cloning the handles would drop the methods other handlers call on them.
  useEffect(() => {
    setItems((prev) => {
      if (prev.length === 0) return prev;
      if (prev.every((item) => Boolean(item.selected) === Boolean(props.selected))) return prev;
      prev.forEach((item) => { item.selected = props.selected; });
      return prev.slice();
    });
  }, [props.selected]);

  const selectionOf = (list: any[]) => list.filter((item) => item.selected);

  const toggleSelection = (idx: number) => {
    const current = itemsRef.current;
    const item = current[idx];
    if (!item) return;
    item.selected = !item.selected;
    const next = current.slice();
    setItems(next);
    props.setSelections(selectionOf(next));
  };

  const selectOne = (idx: number) => {
    const current = itemsRef.current;
    const item = current[idx];
    if (!item) return;
    item.selected = true;
    const next = current.slice();
    setItems(next);
    props.setSelections(selectionOf(next));
  };

  const openDocument = async (idx: number) => {
    const item = itemsRef.current[idx];
    if (!item || !props.psdFolder) return;
    try {
      // getEntry is typed Folder | File; app.open needs the File.
      const psd: any = await props.psdFolder.getEntry(item.name);
      await executeAsModal(async () => {
        await app.open(psd);
      }, { "commandName": "Opening..." });

      loadUnmergedGroups(props.bookFolder, props.setGroups);
      selectOne(idx);
    } catch (e) {
      console.log(e)
    }
  };

  const handleClick = (idx: number) => {
    // A click that is really the tail of a drag: not a selection.
    if (Date.now() - lastDropAt.current < DRAG_CLICK_GRACE_MS) return;
    doubleClicked.current = false;
    if (clickTimer.current) clearTimeout(clickTimer.current);
    clickTimer.current = setTimeout(() => {
      clickTimer.current = null;
      if (!doubleClicked.current) toggleSelection(idx);
    }, CLICK_DELAY);
  };

  const handleDoubleClick = (idx: number) => {
    doubleClicked.current = true;
    if (clickTimer.current) {
      clearTimeout(clickTimer.current);
      clickTimer.current = null;
    }
    void openDocument(idx);
  };

  /**
   * Click on the folder path: edit this book's `kwikconfig.json` in VS Code.
   *
   * A missing file is written first (from the current page order) rather than
   * opening an editor on a path that does not exist — an empty or absent config
   * would drop the saved order on the next scan.
   */
  const openKwikConfig = async () => {
    const folder: any = props.psdFolder;
    if (!folder || !folder.nativePath) return;
    const configPath = String(folder.nativePath).replace(/[\\/]+$/, '') + '/kwikconfig.json';
    try {
      if (!(await isFile('kwikconfig.json', folder))) {
        await setKwikConfig(folder, itemsRef.current, null, props.projectFolder);
      }
      await openInVSCode(configPath);
    } catch (e) {
      console.warn('exporter: cannot open kwikconfig.json', e);
    }
  };

  const handleDragStart = (idx: number) => {
    dragFrom.current = idx;
  };

  const handleDragEnd = () => {
    dragFrom.current = null;
  };

  const handleDropOn = async (to: number) => {
    lastDropAt.current = Date.now();
    const from = dragFrom.current;
    dragFrom.current = null;
    // A drag from outside the list carries no origin: it must not reorder pages.
    if (from === null || !Number.isInteger(from) || !Number.isInteger(to)) return;

    const current = itemsRef.current;
    if (from === to || from < 0 || to < 0 || from >= current.length || to >= current.length) return;

    const next = moveItem(current, from, to);
    setItems(next);
    props.setSelections(selectionOf(next));

    try {
      // Persisted in the same order the panel now shows; `selectPSDs` reads it
      // back, so the order survives Open / History / a re-scan.
      await setKwikConfig(props.psdFolder, next, null, props.projectFolder);
    } catch (e) {
      console.warn('exporter: cannot save the page order', e);
    }
  };

  return (
    <>
    {/* The path doubles as the way into the book's config file: click it to edit
        kwikconfig.json (the page order lives there) in VS Code. */}
    <div
      className="psd-path"
      title="Edit kwikconfig.json in VS Code"
      onClick={() => { void openKwikConfig(); }}
    >
      <sp-heading size="XXS">{props.psdFolder?props.psdFolder.nativePath.replace(props.projectFolder.nativePath,""):""}</sp-heading>
    </div>
    {needle && (
      <sp-detail class="psd-filter-count">{visible.length} of {items.length} pages</sp-detail>
    )}
    {/* sp-menu multiple: the checkmark for a selected row and the Spectrum text
        colour come from it, so the rows are menu items (see DraggableItem).
        Sized by CSS, not inline: the panel is resizable, and a 300x400px list
        stayed put while everything around it reflowed. */}
    <sp-menu multiple slot="options" class="psd-files-menu">
    {visible.map(({ item, idx }) => (
      // Keyed by name, not by position: after a reorder React should move the
      // row (with its thumbnail) rather than rewrite the row that happens to sit
      // at that index.
      <div key={item.name}
          onClick={()=>handleClick(idx)}
          onDoubleClick = {()=>handleDoubleClick(idx)}
        >
          <DraggableItem
            item={item.name}
            thumb={thumbs[item.name]}
            selected={Boolean(item.selected)}
            idx={idx}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDropOn={handleDropOn}
          />
      </div>
    ))}
    {items.length > 0 && visible.length === 0 && (
      <sp-detail class="psd-filter-empty">No page matches “{(props.filter || '').trim()}”.</sp-detail>
    )}
    </sp-menu>
    </>
  );
}

export default DroppableTable;
