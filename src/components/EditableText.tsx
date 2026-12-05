import React, { useEffect, useRef, useState } from 'react';
import { PageMenuConfig, usePageMenu } from './PageMenu';

/**
 * Asks the focused block to save its text now. Closing the window cannot rely on blur():
 * the webview dispatches no focus events while it considers itself unfocused.
 */
export const COMMIT_EDIT_EVENT = 'vellum:commit-edit';

/**
 * Turn the DOM of an edited block back into the inline Markdown understood by
 * HomebreweryRenderer. Elements carrying `data-md` (the @token chips) keep their source.
 */
const toMarkdown = (node: Node): string => {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  if (node instanceof HTMLElement && node.dataset.md !== undefined) return node.dataset.md;
  const inner = Array.from(node.childNodes).map(toMarkdown).join('');
  if (!(node instanceof HTMLElement)) return inner;
  const wrap = (mark: string) => {
    // Markers must hug the text: "**word **" would not render.
    const [, lead, body, trail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner)!;
    return body ? `${lead}${mark}${body}${mark}${trail}` : inner;
  };
  switch (node.tagName) {
    case 'STRONG':
    case 'B':
      return wrap('**');
    case 'EM':
    case 'I':
      return wrap('*');
    case 'CODE':
      return wrap('`');
    default:
      return inner;
  }
};

const normalize = (md: string) => md.replace(/ /g, ' ').replace(/\s*\n\s*/g, ' ');
const read = (node: Node) => normalize(toMarkdown(node)).trim();

/** Put the caret `offset` characters into the Markdown source of the block. */
const placeCaret = (el: HTMLElement, offset: number) => {
  const range = document.createRange();
  let left = offset;
  const walk = (node: Node): boolean => {
    if (node.nodeType === Node.TEXT_NODE) {
      const length = node.textContent?.length ?? 0;
      if (left <= length) {
        range.setStart(node, left);
        return true;
      }
      left -= length;
      return false;
    }
    if (!(node instanceof HTMLElement)) return false;
    if (node.dataset.md !== undefined) {
      left -= node.dataset.md.length;
      if (left > 0) return false;
      range.setStartAfter(node);
      return true;
    }
    const mark = { STRONG: 2, B: 2, EM: 1, I: 1, CODE: 1 }[node.tagName] ?? 0;
    left -= mark;
    if (Array.from(node.childNodes).some(walk)) return true;
    left -= mark;
    if (!mark || left > 0) return false;
    range.setStartAfter(node);
    return true;
  };
  if (offset > 0 && Array.from(el.childNodes).some(walk)) range.collapse(true);
  else {
    range.selectNodeContents(el);
    range.collapse(offset <= 0);
  }
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
};

/** Markdown on each side of the caret. */
const splitAtCaret = (el: HTMLElement): [string, string] | null => {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const caret = selection.getRangeAt(0);
  if (!el.contains(caret.startContainer) || !el.contains(caret.endContainer)) return null;
  const before = document.createRange();
  before.selectNodeContents(el);
  before.setEnd(caret.startContainer, caret.startOffset);
  const after = document.createRange();
  after.selectNodeContents(el);
  after.setStart(caret.endContainer, caret.endOffset);
  return [normalize(toMarkdown(before.cloneContents())), normalize(toMarkdown(after.cloneContents()))];
};

interface EditableTextProps {
  as: 'p' | 'h1' | 'h2' | 'h3' | 'h4' | 'li' | 'td' | 'th' | 'span';
  className?: string;
  placeholder?: string;
  /** Take the focus, with the caret this far into the block Markdown. */
  focusAt?: number;
  /** "/" menu and "@type[" picker; omitted where tags are not rendered. */
  menu?: PageMenuConfig;
  /** A new, still empty block: dropped again if left empty. */
  isDraft?: boolean;
  onCommit: (markdown: string) => void;
  /** Enter. When missing, Enter just confirms the edit. */
  onSplit?: (before: string, after: string) => void;
  onCaret?: (markdownBefore: string) => void;
  onFocused?: () => void;
  onAutoFocused?: () => void;
  children?: React.ReactNode;
}

/**
 * One block of the rendered page, editable in place. The DOM belongs to the browser while
 * the block has focus; the source is updated on blur, so typing never re-renders the page.
 */
export const EditableText: React.FC<EditableTextProps> = ({
  as,
  className = '',
  placeholder,
  focusAt,
  menu,
  isDraft,
  onCommit,
  onSplit,
  onCaret,
  onFocused,
  onAutoFocused,
  children,
}) => {
  const ref = useRef<HTMLElement | null>(null);
  const initial = useRef('');
  const skipBlur = useRef(false);
  // Bumped after an edit: React must rebuild the node the browser has rearranged.
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (focusAt === undefined || !ref.current) return;
    ref.current.focus();
    placeCaret(ref.current, focusAt);
    onAutoFocused?.();
  }, [focusAt, revision]);

  const finish = (apply: () => void) => {
    skipBlur.current = true;
    setRevision((r) => r + 1);
    apply();
  };

  const commit = () => {
    if (skipBlur.current || !ref.current) return;
    const md = read(ref.current);
    if (md !== initial.current || (isDraft && !md)) finish(() => onCommit(md));
  };

  // No dependency list: the node is rebuilt after edits and `commit` reads the latest props.
  useEffect(() => {
    const el = ref.current;
    el?.addEventListener(COMMIT_EDIT_EVENT, commit);
    return () => el?.removeEventListener(COMMIT_EDIT_EVENT, commit);
  });

  const trackCaret = () => {
    const parts = ref.current && splitAtCaret(ref.current);
    if (parts) onCaret?.(parts[0]);
  };

  const pageMenu = usePageMenu({
    elementRef: ref,
    config: menu,
    serialize: (fragment) => normalize(toMarkdown(fragment)),
    onChoose: finish,
  });

  const Tag = as as React.ElementType;
  return (
    <>
    <Tag
      key={revision}
      ref={ref}
      contentEditable
      suppressContentEditableWarning
      data-placeholder={placeholder}
      className={`editable-block ${className}`}
      onFocus={() => {
        skipBlur.current = false;
        initial.current = read(ref.current!);
        onFocused?.();
      }}
      onBlur={() => {
        pageMenu.close();
        commit();
      }}
      onInput={(e: React.FormEvent) => {
        trackCaret();
        pageMenu.onInput(e);
      }}
      onKeyUp={(e: React.KeyboardEvent) => {
        trackCaret();
        if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') pageMenu.refresh();
      }}
      onMouseUp={() => {
        trackCaret();
        pageMenu.refresh();
      }}
      onPaste={(e: React.ClipboardEvent) => {
        e.preventDefault();
        document.execCommand('insertText', false, normalize(e.clipboardData.getData('text/plain')));
      }}
      onDrop={(e: React.DragEvent) => e.preventDefault()}
      onKeyDown={(e: React.KeyboardEvent) => {
        if (e.nativeEvent.isComposing || pageMenu.onKeyDown(e)) return;
        const el = ref.current!;
        if (e.key === 'Enter') {
          e.preventDefault();
          const parts = onSplit && splitAtCaret(el);
          if (parts) finish(() => onSplit!(parts[0].trim(), parts[1].trim()));
          else el.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(() => {
            if (isDraft) onCommit('');
          });
        } else if (e.key === 'Backspace' && !read(el)) {
          e.preventDefault();
          finish(() => onCommit(''));
        }
      }}
    >
      {children}
    </Tag>
    {pageMenu.popup}
    </>
  );
};
