import React, { useEffect, useState } from 'react';
import {
  Asset,
  CharacterEntity,
  EncounterPreset,
  SfxItem,
} from '../types/dnd';
import { soundboardEngine } from '../services/audioEngine';
import { useLanguage } from '../i18n/LanguageContext';
import { StatblockCard } from './StatblockCard';
import { EditableText } from './EditableText';
import { PageMenuConfig } from './PageMenu';
import { useConfirmDelete } from './ConfirmDialog';
import { MentionItem, SlashEntry, buildMentionItems } from '../services/mentions';
import {
  deleteTableColumn,
  deleteTableRow,
  insertTableColumn,
  insertTableRow,
  moveBlock,
  placeBlock,
  tableCells,
} from '../services/pageBlocks';
import {
  Volume2,
  Swords,
  UserCheck,
  Skull,
  ImageIcon,
  BookOpen,
  EyeOff,
  Square,
  ArrowUp,
  ArrowDown,
  Trash2,
  Pencil,
} from 'lucide-react';

/** Where the user last had the caret while editing the rendered page (source coordinates). */
export interface PageCaret {
  line: number;
  column: number;
  /** Last line of the enclosing block: block snippets go after it. */
  blockEnd: number;
}

interface HomebreweryRendererProps {
  markdown: string;
  characters: CharacterEntity[];
  sfxCatalog: SfxItem[];
  /** Stored assets referenced as @asset[id]. */
  assets?: Asset[];
  onSelectAsset?: (asset: Asset) => void;
  encounters: EncounterPreset[];
  twoColumns?: boolean;
  hideDmNotes?: boolean;
  onSelectCharacter?: (char: CharacterEntity) => void;
  onStartEncounter?: (encounter: EncounterPreset) => void;
  onLogReadAloud?: (excerpt: string) => void;
  /** When set, the page text can be edited in place. `picked`: the tag just chosen from a menu. */
  onChangeMarkdown?: (markdown: string, picked?: MentionItem) => void;
  /** Entries of the "/" menu while editing the page. */
  slashEntries?: SlashEntry[];
  /** Offer to create an encounter, placed after this line when saved. */
  onNewEncounter?: (afterLine: number) => void;
  onEditEncounter?: (encounterId: string) => void;
  /** null: lines moved, the last reported position no longer points at the same text. */
  onCaretChange?: (caret: PageCaret | null) => void;
}

interface BlockEdit {
  as: React.ComponentProps<typeof EditableText>['as'];
  /** First and last source line (inclusive) replaced by the edited text. */
  start: number;
  end?: number;
  blockEnd?: number;
  prefix?: string;
  className?: string;
  /** What Enter does: new paragraph, or a new line of the same kind. */
  enter: 'paragraph' | 'line';
  isDraft?: boolean;
}

/** Source after a block takes `markdown`, and the last line of its enclosing block. */
type BlockCommit = (markdown: string) => { next: string[]; blockEnd: number };

const barButton =
  'inline-flex items-center gap-1 rounded border border-[#58180D]/30 bg-[#fdf7e7] px-1.5 py-0.5 text-[#58180D] hover:bg-[#58180D] hover:text-amber-100 disabled:opacity-35 disabled:pointer-events-none cursor-pointer';

export const HomebreweryRenderer: React.FC<HomebreweryRendererProps> = ({
  markdown,
  characters,
  sfxCatalog,
  assets = [],
  onSelectAsset,
  encounters,
  twoColumns = false,
  hideDmNotes = false,
  onSelectCharacter,
  onStartEncounter,
  onLogReadAloud,
  onChangeMarkdown,
  onCaretChange,
  slashEntries = [],
  onNewEncounter,
  onEditEncounter,
}) => {
  const { tr } = useLanguage();
  const confirmDelete = useConfirmDelete();
  const [, setAudioTick] = useState(0);
  const editing = !!onChangeMarkdown;
  // Line of a just-created empty block, and line that should receive focus.
  const [draftLine, setDraftLine] = useState<number | null>(null);
  const [focus, setFocus] = useState<{ line: number; slot: number; at: number } | null>(null);
  const setFocusLine = (line: number) => setFocus({ line, slot: 0, at: 0 });
  // Table cell the row / column buttons act on.
  const [activeCell, setActiveCell] = useState<{ table: number; row: number; col: number } | null>(null);

  useEffect(() => {
    return soundboardEngine.subscribe(() => setAudioTick((t) => t + 1));
  }, []);

  const charMap = new Map(characters.map((c) => [c.id, c]));
  const sfxMap = new Map(sfxCatalog.map((s) => [s.id, s]));
  // Tags use the asset name (case-insensitive); the id still works as a fallback.
  const findAsset = (ref: string) => {
    const wanted = ref.toLowerCase();
    return (
      assets.find((a) => a.name.trim().toLowerCase() === wanted) ?? assets.find((a) => a.id === ref)
    );
  };
  const encMap = new Map(encounters.map((e) => [e.id, e]));

  // Render inline formatting: **bold**, *italic*, `code`, @sfx[id], @npc[id]
  const renderInline = (text: string, keyPrefix: string): React.ReactNode[] => {
    const nodes = renderTokens(text, keyPrefix);
    if (!editing) return nodes;
    // In edit mode a @token chip is one indivisible character that keeps its source.
    const parts = text.split(tokenRegex);
    return nodes.map((node, idx) =>
      node && parts[idx].startsWith('@') ? (
        <span key={`${keyPrefix}-md-${idx}`} contentEditable={false} data-md={parts[idx]}>
          {node}
        </span>
      ) : (
        node
      )
    );
  };

  const tokenRegex = /(@sfx\[[^\]]+\]|@asset\[[^\]]+\]|@npc\[[^\]]+\]|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;

  const renderTokens = (text: string, keyPrefix: string): React.ReactNode[] => {
    const parts = text.split(tokenRegex);

    return parts.map((part, idx) => {
      const key = `${keyPrefix}-${idx}`;
      if (!part) return null;

      if (part.startsWith('@sfx[') && part.endsWith(']')) {
        const sfxId = part.slice(5, -1).trim();
        const sfx = sfxMap.get(sfxId);
        if (!sfx) {
          return (
            <span key={key} className="inline-flex items-center px-2 py-0.5 text-xs bg-red-200 text-red-900 rounded">
              [{tr('SFX not found', 'SFX non trovato')}: {sfxId}]
            </span>
          );
        }
        const playing = soundboardEngine.isPlaying(sfx.id);
        return (
          <button
            key={key}
            type="button"
            onClick={() => soundboardEngine.toggle(sfx)}
            className={`inline-flex items-center gap-1.5 mx-1 px-2.5 py-0.5 rounded-full text-xs font-sans font-bold border transition shadow-sm align-middle ${
              playing
                ? 'bg-amber-700 text-white border-amber-900 ring-2 ring-amber-400 animate-pulse'
                : 'bg-[#58180D]/10 text-[#58180D] border-[#58180D]/40 hover:bg-[#58180D] hover:text-amber-100'
            }`}
            title={`${sfx.description} (${sfx.loop ? 'Loop' : 'One-shot'})`}
          >
            {playing ? <Square className="w-3 h-3 fill-current" /> : <Volume2 className="w-3.5 h-3.5" />}
            <span>{sfx.name}</span>
            {sfx.loop && <span className="text-[10px] opacity-75 uppercase">[Loop]</span>}
          </button>
        );
      }

      if (part.startsWith('@asset[') && part.endsWith(']')) {
        const assetId = part.slice(7, -1).trim();
        const asset = findAsset(assetId);
        if (!asset) {
          return (
            <span key={key} className="inline-flex items-center px-2 py-0.5 text-xs bg-red-200 text-red-900 rounded">
              [{tr('Asset not found', 'Asset non trovato')}: {assetId}]
            </span>
          );
        }
        return (
          <button
            key={key}
            type="button"
            onClick={() => onSelectAsset?.(asset)}
            className="inline-flex items-center gap-1 mx-0.5 px-2 py-0.5 rounded text-xs font-sans font-bold border transition align-baseline bg-emerald-900/15 text-emerald-900 border-emerald-800/40 hover:bg-emerald-900 hover:text-amber-100"
            title={asset.caption || asset.name}
          >
            <ImageIcon className="w-3 h-3" />
            <span className="underline decoration-dotted underline-offset-2">{asset.name}</span>
          </button>
        );
      }

      if (part.startsWith('@npc[') && part.endsWith(']')) {
        const charId = part.slice(5, -1).trim();
        const ch = charMap.get(charId);
        if (!ch) {
          return (
            <span key={key} className="inline-flex items-center px-2 py-0.5 text-xs bg-red-200 text-red-900 rounded">
              [{tr('Character not found', 'Personaggio non trovato')}: {charId}]
            </span>
          );
        }
        const isMonster = ch.kind === 'monster';
        return (
          <button
            key={key}
            type="button"
            onClick={() => onSelectCharacter?.(ch)}
            className={`inline-flex items-center gap-1 mx-0.5 px-2 py-0.5 rounded text-xs font-sans font-bold border transition align-baseline ${
              isMonster
                ? 'bg-red-900/15 text-red-900 border-red-800/40 hover:bg-red-900 hover:text-amber-100'
                : 'bg-amber-900/15 text-[#58180D] border-amber-800/40 hover:bg-[#58180D] hover:text-amber-100'
            }`}
            title={tr(
              `Click to open ${ch.name}'s sheet (${ch.levelOrCr} • AC ${ch.ac} • HP ${ch.hpMax})`,
              `Clicca per aprire la scheda di ${ch.name} (${ch.levelOrCr} • CA ${ch.ac} • PF ${ch.hpMax})`
            )}
          >
            {isMonster ? <Skull className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
            <span className="underline decoration-dotted underline-offset-2">{ch.name}</span>
          </button>
        );
      }

      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={key} className="font-bold text-[#3b0f08]">
            {part.slice(2, -2)}
          </strong>
        );
      }

      if (part.startsWith('*') && part.endsWith('*')) {
        return (
          <em key={key} className="italic">
            {part.slice(1, -1)}
          </em>
        );
      }

      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code key={key} className="px-1.5 py-0.5 rounded bg-[#e8d6af] font-mono text-xs text-[#58180D]">
            {part.slice(1, -1)}
          </code>
        );
      }

      return <React.Fragment key={key}>{part}</React.Fragment>;
    });
  };

  // Parse block-level structures
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');

  const writeLines = (next: string[], picked?: MentionItem) => {
    if (next.length !== lines.length) onCaretChange?.(null);
    onChangeMarkdown?.(next.join('\n'), picked);
  };

  /** Replace lines start..end; with no replacement also collapse the blank line left behind. */
  const replaceLines = (start: number, end: number, replacement: string[]) => {
    const next = [...lines];
    next.splice(start, end - start + 1, ...replacement);
    if (!replacement.length && start > 0 && !next[start - 1]?.trim() && !next[start]?.trim()) {
      next.splice(start - 1, 1);
    }
    writeLines(next);
  };

  const mentionSources = { characters, sfxCatalog, assets, encounters };

  /**
   * "/" and "@type[" for one editable block. Statblocks and encounters need a line of their
   * own: a plain paragraph is split around them, any other block gets them after it.
   */
  const pageMenu = (block: {
    start: number;
    slot?: number;
    isParagraph: boolean;
    commit: BlockCommit;
  }): PageMenuConfig => {
    const { start, slot = 0, isParagraph, commit } = block;
    const insertBlock = (content: string[], before: string, after: string, picked?: MentionItem) => {
      setDraftLine(null);
      if (isParagraph) {
        const parts = [before.trim() ? [before.trim()] : null, content, after.trim() ? [after.trim()] : null];
        const replacement = parts
          .filter((p): p is string[] => !!p)
          .flatMap((p, n) => (n ? ['', ...p] : p));
        const rest = [...lines.slice(0, start), ...lines.slice(start + 1)];
        writeLines(placeBlock(rest, start - 1, replacement), picked);
      } else {
        const { next, blockEnd } = commit(`${before}${after}`.trim());
        writeLines(placeBlock(next, blockEnd, content), picked);
      }
    };
    return {
      entries: onNewEncounter
        ? [...slashEntries, { id: 'new-encounter', label: tr('New encounter…', 'Nuovo incontro…') }]
        : slashEntries,
      itemsFor: (kind) => buildMentionItems(kind, mentionSources),
      onPick: (item, before, after) => {
        const token = `@${item.kind}[${item.ref}]`;
        if (item.kind === 'statblock' || item.kind === 'encounter') {
          insertBlock([token], before, after, item);
          return;
        }
        setDraftLine(null);
        writeLines(commit(`${before}${token}${after}`).next, item);
        setFocus({ line: start, slot, at: before.length + token.length });
      },
      onEntry: (entry, before, after) => {
        if (entry.snippet) {
          insertBlock(entry.snippet.replace(/^\n+|\n+$/g, '').split('\n'), before, after);
          return;
        }
        setDraftLine(null);
        const { next, blockEnd } = commit(`${before}${after}`.trim());
        writeLines(next);
        onNewEncounter?.(blockEnd);
      },
    };
  };

  /** Move and delete buttons of a whole block, plus whatever is specific to it. */
  const blockBar = (start: number, end: number, label: string, extra?: React.ReactNode, confirm?: string) => (
    <div className="mb-1 flex flex-wrap items-center gap-1 font-sans text-[11px] opacity-70 hover:opacity-100 focus-within:opacity-100">
      <span className="mr-1 font-bold uppercase tracking-wider text-[#58180D]/70">{label}</span>
      {extra}
      <span className="ml-auto" />
      {([-1, 1] as const).map((direction) => {
        const moved = moveBlock(lines, start, direction);
        const title = direction < 0 ? tr('Move up', 'Sposta su') : tr('Move down', 'Sposta giù');
        return (
          <button
            key={direction}
            type="button"
            title={title}
            aria-label={`${title}: ${label}`}
            disabled={!moved}
            onClick={() => {
              if (!moved) return;
              onCaretChange?.(null);
              setActiveCell(null);
              writeLines(moved);
            }}
            className={barButton}
          >
            {direction < 0 ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
          </button>
        );
      })}
      <button
        type="button"
        title={tr('Remove from the page', 'Rimuovi dalla pagina')}
        aria-label={`${tr('Remove from the page', 'Rimuovi dalla pagina')}: ${label}`}
        onClick={async () => {
          if (confirm && !(await confirmDelete(confirm))) return;
          onCaretChange?.(null);
          setActiveCell(null);
          replaceLines(start, end, []);
        }}
        className={barButton}
      >
        <Trash2 className="w-3 h-3" />
      </button>
    </div>
  );

  /** Select that swaps the reference of a standalone @statblock / @encounter line. */
  const refSelect = (kind: 'statblock' | 'encounter', at: number, current: string) => {
    const items = buildMentionItems(kind, mentionSources);
    return (
      <select
        value={current}
        onChange={(e) => replaceLines(at, at, [`@${kind}[${e.target.value}]`])}
        aria-label={kind === 'statblock' ? tr('Creature', 'Creatura') : tr('Encounter', 'Incontro')}
        className="max-w-[14rem] rounded border border-[#58180D]/30 bg-[#fdf7e7] px-1 py-0.5 text-[#2b170e]"
      >
        {!items.some((it) => it.ref === current) && <option value={current}>{current}</option>}
        {items.map((it) => (
          <option key={it.id} value={it.ref}>
            {it.name}
          </option>
        ))}
      </select>
    );
  };

  const editable = (key: string, edit: BlockEdit, children: React.ReactNode) => {
    const { start, end = start, prefix = '', enter, isDraft } = edit;
    const commit: BlockCommit = (md) => {
      const replacement = md ? [prefix + md] : [];
      const next = [...lines];
      next.splice(start, end - start + 1, ...replacement);
      return { next, blockEnd: (edit.blockEnd ?? end) - (end - start + 1) + replacement.length };
    };
    // Headings print their text verbatim, so tags make no sense there.
    const menu = edit.as.startsWith('h')
      ? undefined
      : pageMenu({ start, isParagraph: !prefix && edit.blockEnd === undefined && enter === 'paragraph', commit });
    return (
      <EditableText
        key={key}
        as={edit.as}
        className={edit.className}
        isDraft={isDraft}
        placeholder={isDraft ? tr('Write here…', 'Scrivi qui…') : undefined}
        menu={menu}
        focusAt={focus && focus.line === start && focus.slot === 0 ? focus.at : undefined}
        onAutoFocused={() => setFocus(null)}
        onCaret={(before) =>
          onCaretChange?.({
            line: end > start ? end : start,
            column: end > start ? lines[end].length : prefix.length + before.length,
            blockEnd: edit.blockEnd ?? end,
          })
        }
        onCommit={(md) => {
          setDraftLine(null);
          replaceLines(start, end, md ? [prefix + md] : []);
        }}
        onSplit={(before, after) => {
          // Enter on an empty list item leaves the list.
          if (isDraft && !before && !after) {
            if (!prefix) return;
            replaceLines(start, end, ['', '']);
            setDraftLine(start + 1);
            setFocusLine(start + 1);
            return;
          }
          const gap = enter === 'paragraph' ? [''] : [];
          const nextPrefix = enter === 'line' ? prefix : '';
          const newLine = start + 1 + gap.length;
          replaceLines(start, end, [before ? prefix + before : '', ...gap, nextPrefix + after]);
          setDraftLine(after ? null : newLine);
          setFocusLine(newLine);
        }}
      >
        {children}
      </EditableText>
    );
  };

  /** The empty block created by Enter or "add paragraph" has no Markdown to parse yet. */
  const isDraftAt = (idx: number) => editing && idx === draftLine && /^\s*(-\s*)?$/.test(lines[idx] ?? 'x');
  const draftPrefix = (idx: number) => (lines[idx].trim().startsWith('-') ? '- ' : '');

  const appendParagraph = () => {
    const next = markdown.trim() ? [...lines, ...(lines[lines.length - 1].trim() ? ['', ''] : [''])] : [''];
    writeLines(next);
    setDraftLine(next.length - 1);
    setFocusLine(next.length - 1);
  };
  const elements: React.ReactNode[] = [];

  let i = 0;
  let firstParagraphRendered = false;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (isDraftAt(i)) {
      const list = !!draftPrefix(i);
      elements.push(
        editable(
          `draft-${i}`,
          {
            as: 'p',
            start: i,
            prefix: draftPrefix(i),
            enter: list ? 'line' : 'paragraph',
            isDraft: true,
            className: `my-2.5 text-[16.5px] leading-relaxed ${list ? 'pl-4 before:content-["•_"]' : ''}`,
          },
          null
        )
      );
      i++;
      continue;
    }

    if (!trimmed) {
      i++;
      continue;
    }

    // 1. Custom container blocks: :::read-aloud or :::dm-note
    if (trimmed.startsWith(':::read-aloud') || trimmed.startsWith(':::dm-note')) {
      const isReadAloud = trimmed.startsWith(':::read-aloud');
      const blockLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(':::')) {
        blockLines.push(lines[i]);
        i++;
      }
      const blockEnd = Math.min(i, lines.length - 1);
      const firstLine = i - blockLines.length;
      const opener = firstLine - 1;
      i++; // skip closing :::
      const boxBar = (label: string) =>
        editing && blockBar(opener, blockEnd, label, undefined, `“${label}”`)

      if (!isReadAloud && hideDmNotes) {
        continue;
      }

      const rawText = blockLines.join('\n').trim();

      if (isReadAloud) {
        elements.push(
          <div key={`block-${i}`} className="my-4">
          {boxBar(tr('Read-aloud box', 'Box Read-Aloud'))}
          <div
            className="relative bg-[#f6ebd1] border-y-2 border-x border-[#58180D] px-5 py-4 shadow-md rounded-sm"
          >
            {/* Corner ornaments */}
            <div className="absolute -top-1 -left-1 w-2.5 h-2.5 bg-[#58180D] rotate-45" />
            <div className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-[#58180D] rotate-45" />
            <div className="absolute -bottom-1 -left-1 w-2.5 h-2.5 bg-[#58180D] rotate-45" />
            <div className="absolute -bottom-1 -right-1 w-2.5 h-2.5 bg-[#58180D] rotate-45" />

            <div className="flex items-center justify-between mb-1.5 pb-1 border-b border-[#58180D]/20 font-sans">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#58180D] flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5" />
                {tr('Read-Aloud Text for Players', 'Testo da Leggere ai Giocatori')}
              </span>
              {onLogReadAloud && (
                <button
                  type="button"
                  onClick={() => onLogReadAloud(rawText.slice(0, 140) + (rawText.length > 140 ? '...' : ''))}
                  className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#58180D]/10 text-[#58180D] hover:bg-[#58180D] hover:text-amber-100 transition"
                >
                  {tr('+ Log to Timeline', '+ Segna nel Diario')}
                </button>
              )}
            </div>
            <div className="italic text-[#2b170e] text-[16px] leading-relaxed space-y-2">
              {blockLines
                .reduce<{ start: number; end: number; text: string }[]>((paragraphs, bLine, bIdx) => {
                  const at = firstLine + bIdx;
                  const last = paragraphs[paragraphs.length - 1];
                  if (isDraftAt(at)) paragraphs.push({ start: at, end: at, text: '' });
                  else if (!bLine.trim()) return paragraphs;
                  else if (last && last.end === at - 1 && last.text) {
                    last.end = at;
                    last.text += `\n${bLine.trim()}`;
                  } else paragraphs.push({ start: at, end: at, text: bLine.trim() });
                  return paragraphs;
                }, [])
                .map((p) =>
                  editing ? (
                    editable(
                      `ra-${p.start}`,
                      { as: 'p', start: p.start, end: p.end, blockEnd, enter: 'paragraph', isDraft: !p.text },
                      renderInline(p.text, `ra-${p.start}`)
                    )
                  ) : (
                    <p key={p.start}>{renderInline(p.text, `ra-${p.start}`)}</p>
                  )
                )}
            </div>
          </div>
          </div>
        );
      } else {
        elements.push(
          <div key={`block-${i}`} className="my-4">
          {boxBar(tr('DM note box', 'Box Nota DM'))}
          <div
            className="bg-[#efe0bb]/90 border-l-4 border-[#58180D] px-4 py-3 rounded-r shadow-sm text-sm text-[#2b170e]"
          >
            <div className="flex items-center gap-1.5 text-xs font-sans font-bold uppercase tracking-wider text-[#58180D] mb-1">
              <EyeOff className="w-3.5 h-3.5" />
              {tr('Dungeon Master Secret Note', 'Nota Segreta del Dungeon Master')}
            </div>
            <div className="space-y-1.5 leading-relaxed">
              {blockLines.map((bLine, bIdx) => {
                const bt = bLine.trim();
                const at = firstLine + bIdx;
                const draft = isDraftAt(at);
                if (!bt && !draft) return null;
                const bullet = draft ? !!draftPrefix(at) : bt.startsWith('- ');
                const text = draft ? '' : bullet ? bt.slice(2) : bt;
                const content = renderInline(text, `dmn-${i}-${bIdx}`);
                const edit: BlockEdit = {
                  as: bullet ? 'span' : 'p',
                  start: at,
                  blockEnd,
                  prefix: bullet ? '- ' : '',
                  enter: 'line',
                  isDraft: draft,
                  className: bullet ? 'flex-1' : '',
                };
                if (bullet) {
                  return (
                    <div key={bIdx} className="flex items-start gap-2 pl-1">
                      <span className="text-[#58180D] font-bold">•</span>
                      {editing ? editable(`dm-${at}`, edit, content) : <span>{content}</span>}
                    </div>
                  );
                }
                return editing ? editable(`dm-${at}`, edit, content) : <p key={bIdx}>{content}</p>;
              })}
            </div>
          </div>
          </div>
        );
      }
      continue;
    }

    // 2. Standalone @encounter[id] block
    if (trimmed.startsWith('@encounter[') && trimmed.endsWith(']')) {
      const encId = trimmed.slice(11, -1).trim();
      const enc = encMap.get(encId);
      const at = i;
      i++;
      const bar =
        editing &&
        blockBar(
          at,
          at,
          tr('Encounter', 'Incontro'),
          <>
            {refSelect('encounter', at, encId)}
            {enc && onEditEncounter && (
              <button type="button" onClick={() => onEditEncounter(enc.id)} className={barButton}>
                <Pencil className="w-3 h-3" /> {tr('Edit', 'Modifica')}
              </button>
            )}
          </>
        );
      if (!enc) {
        elements.push(
          <div key={`enc-${i}`} className="my-3">
            {bar}
            <div className="p-3 bg-red-100 border border-red-400 text-red-900 text-xs rounded">
              {tr('Encounter not found:', 'Incontro non trovato:')} <code>{encId}</code>
            </div>
          </div>
        );
        continue;
      }

      const linkedSfx = enc.autoSfxId ? sfxMap.get(enc.autoSfxId) : undefined;
      const isHardOrDeadly =
        enc.difficulty === 'Hard' ||
        enc.difficulty === 'Deadly' ||
        enc.difficulty === 'Difficile' ||
        enc.difficulty === 'Mortale';

      elements.push(
        <div key={`enc-${i}`} className="my-5">
        {bar}
        <div
          className="rounded border-2 border-[#58180D] bg-gradient-to-br from-[#f8ecd1] to-[#edd8ab] p-4 shadow-lg font-sans text-[#2b170e]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#58180D]/30 pb-2.5">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#58180D] text-amber-100 text-[11px] font-bold uppercase tracking-wider">
                  <Swords className="w-3.5 h-3.5" /> {tr('Planned Encounter', 'Incontro Previsto')}
                </span>
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded border ${
                    isHardOrDeadly
                      ? 'bg-red-900/15 text-red-900 border-red-800/40'
                      : 'bg-amber-900/15 text-amber-900 border-amber-800/40'
                  }`}
                >
                  {tr('Difficulty:', 'Difficoltà:')} {enc.difficulty}
                </span>
              </div>
              <h4 className="font-header text-lg font-extrabold text-[#58180D] mt-1">{enc.name}</h4>
              <p className="text-xs text-[#5a3422]">{enc.environment}</p>
            </div>

            <div className="flex items-center gap-2">
              {linkedSfx && (
                <button
                  type="button"
                  onClick={() => soundboardEngine.toggle(linkedSfx)}
                  className="px-2.5 py-1.5 rounded text-xs font-bold border border-[#58180D]/50 text-[#58180D] hover:bg-[#58180D]/10 flex items-center gap-1"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  {linkedSfx.name}
                </button>
              )}
              {onStartEncounter && (
                <button
                  type="button"
                  onClick={() => onStartEncounter(enc)}
                  className="px-3.5 py-2 rounded bg-[#58180D] hover:bg-[#7a2213] text-amber-100 text-xs font-bold uppercase tracking-wider shadow flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Swords className="w-4 h-4" />
                  {tr('Start Combat', 'Avvia Combattimento')}
                </button>
              )}
            </div>
          </div>

          <p className="text-sm font-serif italic text-[#3b1c0e] mt-2">{enc.description}</p>

          <div className="mt-3 flex flex-wrap gap-2">
            {enc.slots.map((slot, sIdx) => {
              const monster = charMap.get(slot.characterId);
              return (
                <div
                  key={sIdx}
                  onClick={() => monster && onSelectCharacter?.(monster)}
                  className="cursor-pointer inline-flex items-center gap-2 px-3 py-1.5 rounded bg-[#fdf7e7] border border-[#58180D]/30 hover:border-[#58180D] text-xs transition shadow-sm"
                >
                  <span className="font-extrabold text-[#58180D] text-sm">{slot.count}×</span>
                  <div>
                    <div className="font-bold text-[#2b170e]">{slot.customLabel || monster?.name || slot.characterId}</div>
                    {monster && (
                      <div className="text-[10px] text-[#58180D]/80">
                        {tr('AC', 'CA')} {monster.ac} • {tr('HP', 'PF')} {monster.hpMax} • {monster.levelOrCr}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        </div>
      );
      continue;
    }

    // 3. Standalone @statblock[id] block
    if (trimmed.startsWith('@statblock[') && trimmed.endsWith(']')) {
      const charId = trimmed.slice(11, -1).trim();
      const ch = charMap.get(charId);
      const at = i;
      i++;
      if (ch || editing) {
        elements.push(
          <div key={`sb-${i}`} className="my-4">
            {editing &&
              blockBar(
                at,
                at,
                'Statblock',
                <>
                  {refSelect('statblock', at, charId)}
                  {ch && onSelectCharacter && (
                    <button type="button" onClick={() => onSelectCharacter(ch)} className={barButton}>
                      {tr('Open sheet', 'Apri scheda')}
                    </button>
                  )}
                </>
              )}
            {ch ? (
              <StatblockCard character={ch} compact />
            ) : (
              <div className="p-3 bg-red-100 border border-red-400 text-red-900 text-xs rounded font-sans">
                {tr('Character not found:', 'Personaggio non trovato:')} <code>{charId}</code>
              </div>
            )}
          </div>
        );
      }
      continue;
    }

    // 4. Markdown Table (| ... |)
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const tableLines: string[] = [];
      const tableStart = i;
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i].trim());
        i++;
      }
      if (tableLines.length >= 2) {
        const headers = tableLines[0]
          .slice(1, -1)
          .split('|')
          .map((h) => h.trim());
        const rows = tableLines.slice(2).map((r) =>
          r
            .slice(1, -1)
            .split('|')
            .map((c) => c.trim())
        );

        const cell = (as: 'th' | 'td', at: number, col: number, text: string, className: string, content: React.ReactNode) => {
          const key = `cell-${at}-${col}`;
          if (!editing) {
            const Tag = as;
            return <Tag key={key} className={className}>{content}</Tag>;
          }
          const cells = tableLines[at - tableStart].split('|');
          const tableEnd = tableStart + tableLines.length - 1;
          const commit: BlockCommit = (md) => {
            const row = [...cells];
            row[col + 1] = ` ${md.replace(/\|/g, '/')} `;
            const next = [...lines];
            next[at] = row.join('|');
            return { next, blockEnd: tableEnd };
          };
          return (
            <EditableText
              key={key}
              as={as}
              className={`min-w-[3rem] ${className}`}
              // Headers print their text verbatim, so tags make no sense there.
              menu={as === 'td' ? pageMenu({ start: at, slot: col, isParagraph: false, commit }) : undefined}
              focusAt={focus && focus.line === at && focus.slot === col ? focus.at : undefined}
              onAutoFocused={() => setFocus(null)}
              onFocused={() => setActiveCell({ table: tableStart, row: at - tableStart, col })}
              onCaret={(before) =>
                onCaretChange?.({
                  line: at,
                  column: lines[at].indexOf('|') + cells.slice(0, col + 1).join('|').length + 2 + before.length,
                  blockEnd: tableEnd,
                })
              }
              onCommit={(md) => writeLines(commit(md).next)}
            >
              {content}
            </EditableText>
          );
        };

        const width = headers.length;
        const selected = activeCell?.table === tableStart && activeCell.col < width ? activeCell : null;
        const rewriteTable = (table: string[], focusOn?: { row: number; col: number }) => {
          onCaretChange?.(null);
          replaceLines(tableStart, tableStart + tableLines.length - 1, table);
          if (focusOn) setFocus({ line: tableStart + focusOn.row, slot: focusOn.col, at: 0 });
        };
        const tableButtons = (
          <>
            <button
              type="button"
              onClick={() => {
                const after = Math.max(selected ? selected.row : tableLines.length - 1, 1);
                rewriteTable(insertTableRow(tableLines, after), { row: after + 1, col: selected?.col ?? 0 });
              }}
              className={barButton}
            >
              + {tr('Row', 'Riga')}
            </button>
            <button
              type="button"
              onClick={() => {
                const at = selected ? selected.col + 1 : width;
                rewriteTable(insertTableColumn(tableLines, at), { row: 0, col: at });
              }}
              className={barButton}
            >
              + {tr('Column', 'Colonna')}
            </button>
            <button
              type="button"
              disabled={!selected || selected.row < 2 || selected.row >= tableLines.length}
              title={tr('Delete the row of the selected cell', 'Elimina la riga della cella selezionata')}
              onClick={() => {
                setActiveCell(null);
                rewriteTable(deleteTableRow(tableLines, selected!.row));
              }}
              className={barButton}
            >
              − {tr('Row', 'Riga')}
            </button>
            <button
              type="button"
              disabled={!selected || width < 2}
              title={tr('Delete the column of the selected cell', 'Elimina la colonna della cella selezionata')}
              onClick={() => {
                setActiveCell(null);
                rewriteTable(deleteTableColumn(tableLines, selected!.col));
              }}
              className={barButton}
            >
              − {tr('Column', 'Colonna')}
            </button>
          </>
        );

        elements.push(
          <div key={`tbl-${i}`} className="my-4">
          {editing &&
            blockBar(tableStart, i - 1, tr('Table', 'Tabella'), tableButtons, tr('this table', 'questa tabella'))}
          <div className="overflow-x-auto rounded border border-[#58180D]/30 shadow-sm">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#58180D] text-amber-100 font-header text-xs uppercase tracking-wider">
                  {headers.map((h, hIdx) =>
                    cell('th', tableStart, hIdx, h, 'py-2 px-3 border-b border-[#58180D]', h)
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    className={rIdx % 2 === 0 ? 'bg-[#e5efd9]/75 text-[#2b170e]' : 'bg-[#fdf7e7] text-[#2b170e]'}
                  >
                    {row.map((value, cIdx) =>
                      cell(
                        'td',
                        tableStart + 2 + rIdx,
                        cIdx,
                        value,
                        'py-1.5 px-3 border-b border-[#58180D]/10',
                        renderInline(value, `tbl-${i}-${rIdx}-${cIdx}`)
                      )
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </div>
        );
        continue;
      }
    }

    // 5. Headings (#, ##, ###, ####)
    if (trimmed.startsWith('# ')) {
      const className = 'font-header text-2xl md:text-3xl font-extrabold text-[#58180D] uppercase tracking-wide border-b-2 border-[#c9ad6a] pb-1.5 mt-2 mb-4';
      const text = trimmed.slice(2);
      elements.push(
        editing ? (
          editable(`h1-${i}`, { as: 'h1', start: i, prefix: '# ', enter: 'paragraph', className }, text)
        ) : (
          <h1 key={`h1-${i}`} className={className}>
            {text}
          </h1>
        )
      );
      i++;
      continue;
    }

    if (trimmed.startsWith('## ')) {
      const className = 'font-header text-xl md:text-2xl font-bold text-[#58180D] uppercase tracking-wide border-b border-[#58180D] pb-1 mt-5 mb-2.5';
      const text = trimmed.slice(3);
      elements.push(
        editing ? (
          editable(`h2-${i}`, { as: 'h2', start: i, prefix: '## ', enter: 'paragraph', className }, text)
        ) : (
          <h2 key={`h2-${i}`} className={className}>
            {text}
          </h2>
        )
      );
      i++;
      continue;
    }

    if (trimmed.startsWith('### ')) {
      const className = 'font-header text-lg font-bold text-[#58180D] border-b border-[#c9ad6a]/80 pb-0.5 mt-4 mb-2';
      const text = trimmed.slice(4);
      elements.push(
        editing ? (
          editable(`h3-${i}`, { as: 'h3', start: i, prefix: '### ', enter: 'paragraph', className }, text)
        ) : (
          <h3 key={`h3-${i}`} className={className}>
            {text}
          </h3>
        )
      );
      i++;
      continue;
    }

    if (trimmed.startsWith('#### ')) {
      const className = 'font-header text-base font-bold text-[#58180D] mt-3 mb-1.5';
      const text = trimmed.slice(5);
      elements.push(
        editing ? (
          editable(`h4-${i}`, { as: 'h4', start: i, prefix: '#### ', enter: 'paragraph', className }, text)
        ) : (
          <h4 key={`h4-${i}`} className={className}>
            {text}
          </h4>
        )
      );
      i++;
      continue;
    }

    // 6. Unordered List (- item)
    if (trimmed.startsWith('- ')) {
      const listItems: string[] = [];
      const listStart = i;
      while (i < lines.length && lines[i].trim().startsWith('- ') && !isDraftAt(i)) {
        listItems.push(lines[i].trim().slice(2));
        i++;
      }
      elements.push(
        <ul key={`ul-${i}`} className="my-2.5 space-y-1.5 pl-4 list-disc marker:text-[#58180D] text-[16px] leading-relaxed">
          {listItems.map((li, lIdx) => {
            const content = renderInline(li, `li-${i}-${lIdx}`);
            const at = listStart + lIdx;
            const prefix = `${/^\s*/.exec(lines[at])![0]}- `;
            const blockEnd = listStart + listItems.length - 1;
            return editing ? (
              editable(`li-${at}`, { as: 'li', start: at, blockEnd, prefix, enter: 'line' }, content)
            ) : (
              <li key={lIdx}>{content}</li>
            );
          })}
        </ul>
      );
      continue;
    }

    // 7. Standard Paragraph (with D&D drop-cap on the first narrative paragraph)
    const isPureTokenLine =
      (trimmed.startsWith('@sfx[') || trimmed.startsWith('@asset[') || trimmed.startsWith('@npc[')) && trimmed.length < 60;
    const useDropCap = !editing && !firstParagraphRendered && !isPureTokenLine && trimmed.length > 50;
    if (useDropCap) {
      firstParagraphRendered = true;
    }

    const className = `my-2.5 text-[16.5px] leading-relaxed text-[#2b170e] ${
      useDropCap
        ? 'first-letter:float-left first-letter:font-header first-letter:text-5xl first-letter:leading-none first-letter:pr-2.5 first-letter:font-extrabold first-letter:text-[#58180D]'
        : ''
    }`;
    const content = renderInline(trimmed, `p-${i}`);
    elements.push(
      editing ? (
        editable(`p-${i}`, { as: 'p', start: i, enter: 'paragraph', className }, content)
      ) : (
        <p key={`p-${i}`} className={className}>
          {content}
        </p>
      )
    );
    i++;
  }

  return (
    <div className="homebrewery-page relative rounded-sm bg-[#fdf7e7] text-[#2b170e] shadow-2xl border border-[#d6c299] overflow-hidden font-serif">
      {/* Top & bottom page gold-crimson trim */}
      <div className="h-2.5 bg-gradient-to-r from-[#58180D] via-[#c9ad6a] to-[#58180D]" />
      <div
        className={`p-6 md:p-9 ${
          twoColumns ? 'lg:columns-2 lg:gap-8 [column-rule:1px_solid_rgba(88,24,13,0.2)]' : ''
        }`}
      >
        {elements}
        {editing && (
          <button
            type="button"
            onClick={appendParagraph}
            className="mt-3 w-full rounded border border-dashed border-[#58180D]/30 py-1.5 font-sans text-xs text-[#58180D]/70 hover:border-[#58180D] hover:text-[#58180D]"
          >
            + {tr('Add paragraph', 'Aggiungi paragrafo')}
          </button>
        )}
      </div>
      <div className="px-8 py-2 bg-[#f3e5c2] border-t border-[#c9ad6a]/60 flex items-center justify-between text-[11px] font-header text-[#58180D]/80 uppercase tracking-widest">
        <span>{tr('Vellum • Dungeon Master Edition', 'Vellum • Edizione Dungeon Master')}</span>
        <span>{tr('Interactive Parchment', 'Pergamena Interattiva')}</span>
      </div>
    </div>
  );
};
