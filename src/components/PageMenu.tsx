import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../i18n/LanguageContext';
import { MentionItem, MentionKind, SlashEntry, filterMentionItems, findOpenMention } from '../services/mentions';
import { MentionPopup } from './MentionPicker';

/** What a block of the editable page offers for "/" and "@type[". */
export interface PageMenuConfig {
  entries: SlashEntry[];
  itemsFor: (kind: MentionKind) => MentionItem[];
  /** `before` / `after`: the block Markdown around the text that opened the menu. */
  onPick: (item: MentionItem, before: string, after: string) => void;
  /** Entries without a mention kind (box snippets, actions). */
  onEntry: (entry: SlashEntry, before: string, after: string) => void;
}

interface OpenMenu {
  /** Mention kind, or undefined for the "/" menu. */
  kind?: MentionKind;
  /** Offset of the trigger in the visible text of the block. */
  start: number;
  query: string;
  anchor: DOMRect;
}

const POPUP_WIDTH = 340;
const POPUP_HEIGHT = 340;

const caretRange = (el: HTMLElement): Range | null => {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  return el.contains(range.startContainer) ? range : null;
};

const textBefore = (el: HTMLElement, caret: Range) => {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.setEnd(caret.startContainer, caret.startOffset);
  return range.toString().replace(/ /g, ' ');
};

/** DOM position of the character at `offset` of the visible text. */
const pointAt = (el: HTMLElement, offset: number): [Node, number] => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let seen = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (offset < seen + length) return [node, offset - seen];
    seen += length;
  }
  return [el, el.childNodes.length];
};

/**
 * "/" menu and "@type[" picker for one editable block. The typed text is the search, as in
 * the source editor.
 */
export function usePageMenu({
  elementRef,
  config,
  serialize,
  onChoose,
}: {
  elementRef: React.RefObject<HTMLElement | null>;
  config?: PageMenuConfig;
  serialize: (fragment: Node) => string;
  /** Wraps a choice that rewrites the source, so the block can be rebuilt. */
  onChoose: (apply: () => void) => void;
}) {
  const { tr } = useLanguage();
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [index, setIndex] = useState(0);
  const [labels, setLabels] = useState<string[]>([]);
  const slashTyped = useRef(false);
  const dismissedAt = useRef<number | null>(null);

  const close = () => {
    slashTyped.current = false;
    setMenu(null);
    setIndex(0);
    setLabels([]);
  };

  const refresh = () => {
    const el = elementRef.current;
    const caret = el && config ? caretRange(el) : null;
    if (!el || !caret) return setMenu(null);
    const text = textBefore(el, caret);
    const rect = caret.getBoundingClientRect();
    // A collapsed range in an empty block has no box of its own.
    const anchor = rect.height ? rect : el.getBoundingClientRect();
    const mention = findOpenMention(text, text.length);
    if (mention) {
      slashTyped.current = false;
      if (mention.start === dismissedAt.current) return setMenu(null);
      return setMenu({ kind: mention.kind, start: mention.start, query: mention.query, anchor });
    }
    dismissedAt.current = null;
    const slash = /^(\s*)\/(\S*)$/.exec(text);
    if (slashTyped.current && slash) return setMenu({ start: slash[1].length, query: slash[2], anchor });
    slashTyped.current = false;
    setMenu(null);
  };

  const onInput = (e: React.FormEvent) => {
    const el = elementRef.current;
    const caret = el ? caretRange(el) : null;
    if (el && caret && (e.nativeEvent as InputEvent).data === '/' && textBefore(el, caret).trim() === '/') {
      slashTyped.current = true;
    }
    setIndex(0);
    refresh();
  };

  const items = menu?.kind && config ? config.itemsFor(menu.kind) : [];
  const shownItems = menu?.kind ? filterMentionItems(items, menu.query, labels) : [];
  const query = menu?.query.toLowerCase() ?? '';
  const shownEntries =
    menu && !menu.kind && config
      ? config.entries.filter((e) => e.label.toLowerCase().includes(query) || e.id.includes(query))
      : [];
  const count = menu ? (menu.kind ? shownItems.length : shownEntries.length) : 0;
  const active = Math.min(index, Math.max(count - 1, 0));

  /** Block Markdown before the trigger and after the caret. */
  const around = (el: HTMLElement, caret: Range, start: number): [string, string] => {
    const before = document.createRange();
    before.selectNodeContents(el);
    before.setEnd(...pointAt(el, start));
    const after = document.createRange();
    after.selectNodeContents(el);
    after.setStart(caret.endContainer, caret.endOffset);
    return [serialize(before.cloneContents()), serialize(after.cloneContents())];
  };

  const choose = (choice: { item?: MentionItem; entry?: SlashEntry }) => {
    const el = elementRef.current;
    const caret = el ? caretRange(el) : null;
    if (!el || !caret || !menu || !config) return;
    if (choice.entry?.kind) {
      // Replace "/query" with "@kind[": the picker opens on the input event.
      const range = document.createRange();
      range.setStart(...pointAt(el, menu.start));
      range.setEnd(caret.endContainer, caret.endOffset);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      slashTyped.current = false;
      document.execCommand('insertText', false, `@${choice.entry.kind}[`);
      return;
    }
    const [before, after] = around(el, caret, menu.start);
    close();
    onChoose(() => {
      if (choice.item) config.onPick(choice.item, before, after);
      else if (choice.entry) config.onEntry(choice.entry, before, after);
    });
  };

  const chooseActive = () => choose(menu?.kind ? { item: shownItems[active] } : { entry: shownEntries[active] });

  /** True when the key was used by the menu. */
  const onKeyDown = (e: React.KeyboardEvent): boolean => {
    if (!menu) return false;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (menu.kind) dismissedAt.current = menu.start;
      close();
      return true;
    }
    if (count === 0) return false;
    if (e.key === 'ArrowDown') setIndex(Math.min(active + 1, count - 1));
    else if (e.key === 'ArrowUp') setIndex(Math.max(active - 1, 0));
    else if (e.key === 'Enter' || e.key === 'Tab') chooseActive();
    else return false;
    e.preventDefault();
    return true;
  };

  let popup: React.ReactNode = null;
  if (menu) {
    const above = menu.anchor.bottom + POPUP_HEIGHT > window.innerHeight && menu.anchor.top > POPUP_HEIGHT;
    popup = createPortal(
      <div
        className="fixed z-[60] font-sans"
        style={{
          width: POPUP_WIDTH,
          left: Math.max(8, Math.min(menu.anchor.left, window.innerWidth - POPUP_WIDTH - 8)),
          ...(above ? { bottom: window.innerHeight - menu.anchor.top + 6 } : { top: menu.anchor.bottom + 6 }),
        }}
        onMouseDown={(e) => e.preventDefault()}
      >
        {menu.kind ? (
          <MentionPopup
            className="relative"
            kind={menu.kind}
            items={items}
            query={menu.query}
            activeIndex={active}
            labels={labels}
            onToggleLabel={(l) =>
              setLabels((cur) =>
                cur.some((x) => x.toLowerCase() === l.toLowerCase())
                  ? cur.filter((x) => x.toLowerCase() !== l.toLowerCase())
                  : [...cur, l]
              )
            }
            onPick={(item) => choose({ item })}
          />
        ) : (
          <div className="rounded-xl border border-amber-500/40 bg-stone-900 shadow-2xl text-xs p-1">
            {shownEntries.length === 0 && (
              <div className="px-2 py-2 text-stone-500">{tr('Nothing matches.', 'Nessun risultato.')}</div>
            )}
            {shownEntries.map((entry, i) => (
              <div
                key={entry.id}
                onClick={() => choose({ entry })}
                className={`px-2.5 py-1.5 rounded cursor-pointer text-stone-200 ${
                  i === active ? 'bg-stone-700/80' : 'hover:bg-stone-800'
                }`}
              >
                {entry.label}
              </div>
            ))}
          </div>
        )}
      </div>,
      document.body
    );
  }

  return { popup, onInput, refresh, onKeyDown, close };
}
