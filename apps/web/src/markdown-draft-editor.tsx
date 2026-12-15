import { useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { Annotation, Compartment, EditorState, Prec, StateEffect, StateField, Transaction } from '@codemirror/state';
import { Decoration, EditorView, keymap, placeholder, type DecorationSet } from '@codemirror/view';
import { GFM, parser } from '@lezer/markdown';
import { allMentionID, type Mention } from './protocol';

type Selection = [number, number];
export type MarkdownDraftHandle = {
  focus(): void;
  getText(): string;
  getSelection(): Selection;
  setSelection(start: number, end: number): void;
};

type Props = {
  ref: Ref<MarkdownDraftHandle>;
  text: string;
  mentions: Mention[];
  label: string;
  hint: string;
  replyId?: string;
  optionsId?: string;
  activeOption?: string;
  readOnly: boolean;
  onTextChange(text: string, selection: Selection): void;
  onSelection(selection: Selection | null): void;
  onKeyDown(event: KeyboardEvent): void;
};

const markdown = parser.configure(GFM);
const styles = new Map([
  ['StrongEmphasis', 'draft-bold'], ['Emphasis', 'draft-italic'], ['Strikethrough', 'draft-strike'],
  ['URL', 'draft-link'],
  ['InlineCode', 'draft-code'], ['FencedCode', 'draft-code'], ['CodeBlock', 'draft-code'],
  ['Blockquote', 'draft-quote'], ['ListMark', 'draft-list-mark'], ['TaskMarker', 'draft-list-mark'],
].map(([node, className]) => [node, Decoration.mark({ class: className })]));
const heading = Decoration.mark({ class: 'draft-heading' });
const linkLabel = Decoration.mark({ class: 'draft-link-label' });
const mention = Decoration.mark({ class: 'draft-mention' });
const mentionAll = Decoration.mark({ class: 'draft-mention draft-mention-all' });

function draftDecorations(text: string, mentions: Mention[]) {
  const ranges = mentions.map(({ id, start, end }) => (id === allMentionID ? mentionAll : mention).range(start, end));
  // A large paste can exceed the chat limit. Keep editing responsive while it is shortened.
  markdown.parse(text.slice(0, 8192)).iterate({ enter(node) {
    if (node.name === 'Link') {
      const [open, close, destination] = node.node.getChildren('LinkMark');
      if (open && close && open.to < close.from &&
          ((destination && text[destination.from] === '(') || node.node.getChild('LinkLabel'))) {
        ranges.push(linkLabel.range(open.to, close.from));
      }
    }
    const mark = /^(ATX|Setext)Heading/.test(node.name) ? heading : styles.get(node.name);
    if (mark && node.from < node.to) ranges.push(mark.range(node.from, node.to));
  } });
  return Decoration.set(ranges, true);
}

const replaceDecorations = StateEffect.define<DecorationSet>();
const decorations = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (value, transaction) => transaction.effects.find(effect => effect.is(replaceDecorations))?.value ?? value.map(transaction.changes),
  provide: field => EditorView.decorations.from(field),
});
const syncDraft = Annotation.define<boolean>();

function selectionOf(view: EditorView): Selection {
  const { from, to } = view.state.selection.main;
  return [from, to];
}

function fieldOptions({ label, hint, replyId, optionsId, activeOption, readOnly }: Props) {
  const attributes: Record<string, string> = { 'aria-label': label, 'aria-autocomplete': 'list' };
  if (replyId) attributes['aria-describedby'] = replyId;
  if (optionsId) attributes['aria-controls'] = optionsId;
  if (activeOption) attributes['aria-activedescendant'] = activeOption;
  return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly), EditorView.contentAttributes.of(attributes), placeholder(hint)];
}

export default function MarkdownDraftEditor(props: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const options = useRef(new Compartment());
  const latest = useRef(props);
  latest.current = props;

  useLayoutEffect(() => {
    const initial = latest.current;
    const editor = new EditorView({
      parent: mount.current!, doc: initial.text,
      extensions: [
        decorations, options.current.of(fieldOptions(initial)), EditorView.lineWrapping, history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        Prec.high(EditorView.domEventHandlers({ keydown(event) {
          latest.current.onKeyDown(event);
          return event.defaultPrevented;
        } })),
        EditorView.updateListener.of(update => {
          if (update.transactions.some(transaction => transaction.annotation(syncDraft))) return;
          const current = selectionOf(update.view);
          if (update.docChanged) latest.current.onTextChange(update.state.doc.toString(), current);
          else if (update.selectionSet || update.focusChanged) latest.current.onSelection(update.view.hasFocus ? current : null);
        }),
      ],
    });
    view.current = editor;
    return () => { view.current = null; editor.destroy(); };
  }, []);

  useLayoutEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const previous = editor.state.doc.toString();
    const changed = previous !== props.text;
    editor.dispatch({
      changes: changed ? { from: 0, to: previous.length, insert: props.text } : undefined,
      effects: replaceDecorations.of(draftDecorations(props.text, props.mentions)),
      annotations: [syncDraft.of(true), Transaction.addToHistory.of(changed && props.text !== '')],
    });
  }, [props.text, props.mentions]);

  useLayoutEffect(() => {
    view.current?.dispatch({ effects: options.current.reconfigure(fieldOptions(latest.current)) });
  }, [props.label, props.hint, props.replyId, props.optionsId, props.activeOption, props.readOnly]);

  useImperativeHandle(props.ref, () => ({
    focus: () => view.current?.focus(),
    getText: () => view.current?.state.doc.toString() ?? latest.current.text,
    getSelection: () => view.current ? selectionOf(view.current) : [0, 0],
    setSelection(start, end) {
      view.current?.dispatch({ selection: { anchor: start, head: end }, scrollIntoView: true });
    },
  }), []);

  return <div ref={mount} className="markdown-draft" />;
}
