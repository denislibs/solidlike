import type { Signal } from './types.js';

/**
 * Base HTML element types for JSX.
 *
 * Two design decisions kept this manageable:
 * 1. We define `HTMLAttributes` covering attributes valid on every element,
 *    plus a small set of element-specific extensions (input/button/form/a).
 *    No attempt at full `@types/web`-level coverage — that's a generator's
 *    job, not handwritten code.
 * 2. Every prop accepts `T | Signal<T>` via the `Bindable<T>` alias so
 *    `<div class={mySignal}>` typechecks. The runtime handles signals on
 *    every prop kind (attribute, property, boolean).
 */

/** A prop that accepts either a static value or a Signal of that value.
 *  Reactive thunks (`() => x`) also work but aren't typed here — pass them
 *  via a Signal or via the explicit `class={() => expr}` thunk pattern. */
export type Bindable<T> = T | Signal<T>;

/** Lowercase camelCase event listener type — what JSX event handlers expect. */
export type EventListener<E extends Event = Event> = (event: E) => void;

/** ARIA attributes. Tiny subset; expand as needed. */
export interface AriaAttributes {
  role?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-hidden'?: Bindable<boolean | 'true' | 'false'>;
  'aria-live'?: 'off' | 'polite' | 'assertive';
  'aria-current'?: Bindable<boolean | 'true' | 'false' | 'page' | 'step' | 'location' | 'date' | 'time'>;
  'aria-expanded'?: Bindable<boolean | 'true' | 'false'>;
  'aria-selected'?: Bindable<boolean | 'true' | 'false'>;
  'aria-disabled'?: Bindable<boolean | 'true' | 'false'>;
  'aria-busy'?: Bindable<boolean | 'true' | 'false'>;
  'aria-checked'?: Bindable<boolean | 'true' | 'false' | 'mixed'>;
  'aria-pressed'?: Bindable<boolean | 'true' | 'false' | 'mixed'>;
  'aria-readonly'?: Bindable<boolean | 'true' | 'false'>;
  'aria-required'?: Bindable<boolean | 'true' | 'false'>;
  'aria-invalid'?: Bindable<boolean | 'true' | 'false' | 'grammar' | 'spelling'>;
  'aria-controls'?: string;
  'aria-owns'?: string;
}

/** Common DOM event handlers. Names are `on<Event>` with the first letter of
 *  the event lowercased — see jsx-prop-routing.ts. */
export interface DOMEventHandlers<E extends Element = Element> {
  // Mouse
  onClick?: EventListener<MouseEvent>;
  onDblClick?: EventListener<MouseEvent>;
  onMouseDown?: EventListener<MouseEvent>;
  onMouseUp?: EventListener<MouseEvent>;
  onMouseEnter?: EventListener<MouseEvent>;
  onMouseLeave?: EventListener<MouseEvent>;
  onMouseMove?: EventListener<MouseEvent>;
  onMouseOver?: EventListener<MouseEvent>;
  onMouseOut?: EventListener<MouseEvent>;
  onContextMenu?: EventListener<MouseEvent>;

  // Keyboard
  onKeyDown?: EventListener<KeyboardEvent>;
  onKeyUp?: EventListener<KeyboardEvent>;
  onKeyPress?: EventListener<KeyboardEvent>;

  // Focus
  onFocus?: EventListener<FocusEvent>;
  onBlur?: EventListener<FocusEvent>;
  onFocusIn?: EventListener<FocusEvent>;
  onFocusOut?: EventListener<FocusEvent>;

  // Form
  onChange?: EventListener<Event>;
  onInput?: EventListener<InputEvent>;
  onSubmit?: EventListener<SubmitEvent>;
  onReset?: EventListener<Event>;
  onInvalid?: EventListener<Event>;
  onSelect?: EventListener<Event>;

  // Clipboard
  onCopy?: EventListener<ClipboardEvent>;
  onCut?: EventListener<ClipboardEvent>;
  onPaste?: EventListener<ClipboardEvent>;

  // Composition
  onCompositionStart?: EventListener<CompositionEvent>;
  onCompositionEnd?: EventListener<CompositionEvent>;
  onCompositionUpdate?: EventListener<CompositionEvent>;

  // Drag & drop
  onDrag?: EventListener<DragEvent>;
  onDragStart?: EventListener<DragEvent>;
  onDragEnd?: EventListener<DragEvent>;
  onDragEnter?: EventListener<DragEvent>;
  onDragLeave?: EventListener<DragEvent>;
  onDragOver?: EventListener<DragEvent>;
  onDrop?: EventListener<DragEvent>;

  // Touch
  onTouchStart?: EventListener<TouchEvent>;
  onTouchMove?: EventListener<TouchEvent>;
  onTouchEnd?: EventListener<TouchEvent>;
  onTouchCancel?: EventListener<TouchEvent>;

  // Pointer
  onPointerDown?: EventListener<PointerEvent>;
  onPointerMove?: EventListener<PointerEvent>;
  onPointerUp?: EventListener<PointerEvent>;
  onPointerCancel?: EventListener<PointerEvent>;
  onPointerEnter?: EventListener<PointerEvent>;
  onPointerLeave?: EventListener<PointerEvent>;

  // Scroll / wheel
  onScroll?: EventListener<Event>;
  onWheel?: EventListener<WheelEvent>;

  // Media
  onLoad?: EventListener<Event>;
  onError?: EventListener<Event>;

  // Animation / transition
  onAnimationStart?: EventListener<AnimationEvent>;
  onAnimationEnd?: EventListener<AnimationEvent>;
  onAnimationIteration?: EventListener<AnimationEvent>;
  onTransitionEnd?: EventListener<TransitionEvent>;
}

/** Ref callback or RefObject — bound via the same machinery as templates. */
export type RefHandler<T extends Element = Element> =
  | ((el: T | null) => void)
  | { current: T | null };

/** Props valid on any HTML element. */
export interface HTMLAttributes<E extends Element = Element>
  extends AriaAttributes,
          DOMEventHandlers<E> {
  // Common attributes
  id?: Bindable<string>;
  class?: Bindable<string>;
  className?: Bindable<string>;
  style?: Bindable<string>;
  title?: Bindable<string>;
  lang?: Bindable<string>;
  dir?: Bindable<'ltr' | 'rtl' | 'auto'>;
  tabIndex?: Bindable<number>;
  hidden?: Bindable<boolean>;
  draggable?: Bindable<boolean | 'true' | 'false'>;
  spellcheck?: Bindable<boolean | 'true' | 'false'>;
  translate?: Bindable<'yes' | 'no'>;
  contentEditable?: Bindable<boolean | 'true' | 'false' | 'inherit'>;
  inert?: Bindable<boolean>;

  // Flint-specific
  ref?: RefHandler<E>;
  key?: string | number;
  children?: unknown;

  // Escape hatches for arbitrary attributes (data-*, custom)
  [dataAttr: `data-${string}`]: Bindable<string | number | boolean> | undefined;
  [attrOverride: `attr:${string}`]: unknown;
  [propOverride: `prop:${string}`]: unknown;
}

// ─── Element-specific extensions ────────────────────────────────────────────

export interface HTMLAnchorAttributes extends HTMLAttributes<HTMLAnchorElement> {
  href?: Bindable<string>;
  target?: Bindable<'_self' | '_blank' | '_parent' | '_top' | string>;
  rel?: Bindable<string>;
  download?: Bindable<string | boolean>;
  hreflang?: Bindable<string>;
  type?: Bindable<string>;
}

export interface HTMLInputAttributes extends HTMLAttributes<HTMLInputElement> {
  type?: Bindable<
    | 'text' | 'password' | 'email' | 'url' | 'tel' | 'search' | 'number'
    | 'checkbox' | 'radio' | 'date' | 'datetime-local' | 'month' | 'time' | 'week'
    | 'file' | 'hidden' | 'image' | 'range' | 'color' | 'submit' | 'reset' | 'button'
  >;
  value?: Bindable<string | number>;
  defaultValue?: string | number;
  checked?: Bindable<boolean>;
  defaultChecked?: boolean;
  placeholder?: Bindable<string>;
  name?: Bindable<string>;
  disabled?: Bindable<boolean>;
  readonly?: Bindable<boolean>;
  required?: Bindable<boolean>;
  autocomplete?: Bindable<string>;
  autofocus?: Bindable<boolean>;
  min?: Bindable<string | number>;
  max?: Bindable<string | number>;
  step?: Bindable<string | number>;
  minLength?: Bindable<number>;
  maxLength?: Bindable<number>;
  pattern?: Bindable<string>;
  multiple?: Bindable<boolean>;
  accept?: Bindable<string>;
  size?: Bindable<number>;
  form?: Bindable<string>;
}

export interface HTMLTextAreaAttributes extends HTMLAttributes<HTMLTextAreaElement> {
  value?: Bindable<string>;
  defaultValue?: string;
  placeholder?: Bindable<string>;
  name?: Bindable<string>;
  disabled?: Bindable<boolean>;
  readonly?: Bindable<boolean>;
  required?: Bindable<boolean>;
  rows?: Bindable<number>;
  cols?: Bindable<number>;
  autocomplete?: Bindable<string>;
  autofocus?: Bindable<boolean>;
  wrap?: Bindable<'hard' | 'soft' | 'off'>;
  form?: Bindable<string>;
  minLength?: Bindable<number>;
  maxLength?: Bindable<number>;
}

export interface HTMLSelectAttributes extends HTMLAttributes<HTMLSelectElement> {
  value?: Bindable<string | string[]>;
  defaultValue?: string | string[];
  name?: Bindable<string>;
  disabled?: Bindable<boolean>;
  required?: Bindable<boolean>;
  multiple?: Bindable<boolean>;
  size?: Bindable<number>;
  autocomplete?: Bindable<string>;
  autofocus?: Bindable<boolean>;
  form?: Bindable<string>;
}

export interface HTMLOptionAttributes extends HTMLAttributes<HTMLOptionElement> {
  value?: Bindable<string | number>;
  selected?: Bindable<boolean>;
  disabled?: Bindable<boolean>;
  label?: Bindable<string>;
}

export interface HTMLButtonAttributes extends HTMLAttributes<HTMLButtonElement> {
  type?: Bindable<'button' | 'submit' | 'reset'>;
  disabled?: Bindable<boolean>;
  name?: Bindable<string>;
  value?: Bindable<string>;
  form?: Bindable<string>;
  formAction?: Bindable<string>;
  formMethod?: Bindable<'get' | 'post' | 'dialog'>;
  formTarget?: Bindable<string>;
  formNoValidate?: Bindable<boolean>;
  autofocus?: Bindable<boolean>;
}

export interface HTMLFormAttributes extends HTMLAttributes<HTMLFormElement> {
  action?: Bindable<string>;
  method?: Bindable<'get' | 'post' | 'dialog'>;
  enctype?: Bindable<string>;
  target?: Bindable<string>;
  name?: Bindable<string>;
  autocomplete?: Bindable<'on' | 'off'>;
  novalidate?: Bindable<boolean>;
  acceptCharset?: Bindable<string>;
}

export interface HTMLLabelAttributes extends HTMLAttributes<HTMLLabelElement> {
  for?: Bindable<string>;
  form?: Bindable<string>;
}

export interface HTMLImgAttributes extends HTMLAttributes<HTMLImageElement> {
  src?: Bindable<string>;
  alt?: Bindable<string>;
  width?: Bindable<number | string>;
  height?: Bindable<number | string>;
  loading?: Bindable<'lazy' | 'eager'>;
  decoding?: Bindable<'async' | 'sync' | 'auto'>;
  crossorigin?: Bindable<'anonymous' | 'use-credentials'>;
  referrerpolicy?: Bindable<string>;
  srcset?: Bindable<string>;
  sizes?: Bindable<string>;
}

export interface HTMLIframeAttributes extends HTMLAttributes<HTMLIFrameElement> {
  src?: Bindable<string>;
  srcdoc?: Bindable<string>;
  name?: Bindable<string>;
  sandbox?: Bindable<string>;
  allow?: Bindable<string>;
  allowfullscreen?: Bindable<boolean>;
  loading?: Bindable<'lazy' | 'eager'>;
  referrerpolicy?: Bindable<string>;
  width?: Bindable<number | string>;
  height?: Bindable<number | string>;
}

export interface HTMLVideoAttributes extends HTMLAttributes<HTMLVideoElement> {
  src?: Bindable<string>;
  poster?: Bindable<string>;
  controls?: Bindable<boolean>;
  autoplay?: Bindable<boolean>;
  loop?: Bindable<boolean>;
  muted?: Bindable<boolean>;
  preload?: Bindable<'none' | 'metadata' | 'auto'>;
  playsinline?: Bindable<boolean>;
  width?: Bindable<number | string>;
  height?: Bindable<number | string>;
}

export interface HTMLAudioAttributes extends HTMLAttributes<HTMLAudioElement> {
  src?: Bindable<string>;
  controls?: Bindable<boolean>;
  autoplay?: Bindable<boolean>;
  loop?: Bindable<boolean>;
  muted?: Bindable<boolean>;
  preload?: Bindable<'none' | 'metadata' | 'auto'>;
}

export interface HTMLLinkAttributes extends HTMLAttributes<HTMLLinkElement> {
  href?: Bindable<string>;
  rel?: Bindable<string>;
  type?: Bindable<string>;
  media?: Bindable<string>;
  sizes?: Bindable<string>;
  crossorigin?: Bindable<'anonymous' | 'use-credentials'>;
  as?: Bindable<string>;
}

export interface HTMLMetaAttributes extends HTMLAttributes<HTMLMetaElement> {
  name?: Bindable<string>;
  content?: Bindable<string>;
  httpEquiv?: Bindable<string>;
  charset?: Bindable<string>;
}

export interface HTMLScriptAttributes extends HTMLAttributes<HTMLScriptElement> {
  src?: Bindable<string>;
  type?: Bindable<string>;
  async?: Bindable<boolean>;
  defer?: Bindable<boolean>;
  crossorigin?: Bindable<'anonymous' | 'use-credentials'>;
  nomodule?: Bindable<boolean>;
  integrity?: Bindable<string>;
  referrerpolicy?: Bindable<string>;
  noModule?: Bindable<boolean>;
}

export interface HTMLDialogAttributes extends HTMLAttributes<HTMLDialogElement> {
  open?: Bindable<boolean>;
}

export interface HTMLDetailsAttributes extends HTMLAttributes<HTMLDetailsElement> {
  open?: Bindable<boolean>;
}

export interface HTMLProgressAttributes extends HTMLAttributes<HTMLProgressElement> {
  value?: Bindable<number>;
  max?: Bindable<number>;
}

export interface HTMLMeterAttributes extends HTMLAttributes<HTMLMeterElement> {
  value?: Bindable<number>;
  min?: Bindable<number>;
  max?: Bindable<number>;
  low?: Bindable<number>;
  high?: Bindable<number>;
  optimum?: Bindable<number>;
  form?: Bindable<string>;
}

export interface HTMLTableAttributes extends HTMLAttributes<HTMLTableElement> {
  // no special attrs at this granularity
}

export interface HTMLOlAttributes extends HTMLAttributes<HTMLOListElement> {
  type?: Bindable<'1' | 'a' | 'A' | 'i' | 'I'>;
  start?: Bindable<number>;
  reversed?: Bindable<boolean>;
}

export interface HTMLLiAttributes extends HTMLAttributes<HTMLLIElement> {
  value?: Bindable<number>;
}

// Mapping all HTML tag names → their typed attribute interface.
export interface HTMLElementAttributeMap {
  // Document / sections
  html: HTMLAttributes<HTMLHtmlElement>;
  head: HTMLAttributes<HTMLHeadElement>;
  body: HTMLAttributes<HTMLBodyElement>;
  base: HTMLAttributes<HTMLBaseElement>;
  meta: HTMLMetaAttributes;
  title: HTMLAttributes<HTMLTitleElement>;
  link: HTMLLinkAttributes;
  script: HTMLScriptAttributes;
  style: HTMLAttributes<HTMLStyleElement>;

  // Sectioning
  header: HTMLAttributes<HTMLElement>;
  footer: HTMLAttributes<HTMLElement>;
  main: HTMLAttributes<HTMLElement>;
  nav: HTMLAttributes<HTMLElement>;
  section: HTMLAttributes<HTMLElement>;
  article: HTMLAttributes<HTMLElement>;
  aside: HTMLAttributes<HTMLElement>;
  address: HTMLAttributes<HTMLElement>;

  // Headings & paragraphs
  h1: HTMLAttributes<HTMLHeadingElement>;
  h2: HTMLAttributes<HTMLHeadingElement>;
  h3: HTMLAttributes<HTMLHeadingElement>;
  h4: HTMLAttributes<HTMLHeadingElement>;
  h5: HTMLAttributes<HTMLHeadingElement>;
  h6: HTMLAttributes<HTMLHeadingElement>;
  p: HTMLAttributes<HTMLParagraphElement>;
  hr: HTMLAttributes<HTMLHRElement>;
  pre: HTMLAttributes<HTMLPreElement>;
  blockquote: HTMLAttributes<HTMLQuoteElement>;

  // Generic containers
  div: HTMLAttributes<HTMLDivElement>;
  span: HTMLAttributes<HTMLSpanElement>;

  // Text-level
  a: HTMLAnchorAttributes;
  br: HTMLAttributes<HTMLBRElement>;
  b: HTMLAttributes<HTMLElement>;
  i: HTMLAttributes<HTMLElement>;
  em: HTMLAttributes<HTMLElement>;
  strong: HTMLAttributes<HTMLElement>;
  small: HTMLAttributes<HTMLElement>;
  mark: HTMLAttributes<HTMLElement>;
  sub: HTMLAttributes<HTMLElement>;
  sup: HTMLAttributes<HTMLElement>;
  q: HTMLAttributes<HTMLQuoteElement>;
  cite: HTMLAttributes<HTMLElement>;
  abbr: HTMLAttributes<HTMLElement>;
  code: HTMLAttributes<HTMLElement>;
  kbd: HTMLAttributes<HTMLElement>;
  samp: HTMLAttributes<HTMLElement>;
  var: HTMLAttributes<HTMLElement>;
  time: HTMLAttributes<HTMLTimeElement>;
  u: HTMLAttributes<HTMLElement>;
  s: HTMLAttributes<HTMLElement>;
  del: HTMLAttributes<HTMLModElement>;
  ins: HTMLAttributes<HTMLModElement>;

  // Lists
  ul: HTMLAttributes<HTMLUListElement>;
  ol: HTMLOlAttributes;
  li: HTMLLiAttributes;
  dl: HTMLAttributes<HTMLDListElement>;
  dt: HTMLAttributes<HTMLElement>;
  dd: HTMLAttributes<HTMLElement>;

  // Tables
  table: HTMLTableAttributes;
  thead: HTMLAttributes<HTMLTableSectionElement>;
  tbody: HTMLAttributes<HTMLTableSectionElement>;
  tfoot: HTMLAttributes<HTMLTableSectionElement>;
  tr: HTMLAttributes<HTMLTableRowElement>;
  th: HTMLAttributes<HTMLTableCellElement>;
  td: HTMLAttributes<HTMLTableCellElement>;
  caption: HTMLAttributes<HTMLTableCaptionElement>;
  colgroup: HTMLAttributes<HTMLTableColElement>;
  col: HTMLAttributes<HTMLTableColElement>;

  // Forms
  form: HTMLFormAttributes;
  input: HTMLInputAttributes;
  textarea: HTMLTextAreaAttributes;
  select: HTMLSelectAttributes;
  option: HTMLOptionAttributes;
  optgroup: HTMLAttributes<HTMLOptGroupElement>;
  label: HTMLLabelAttributes;
  fieldset: HTMLAttributes<HTMLFieldSetElement>;
  legend: HTMLAttributes<HTMLLegendElement>;
  button: HTMLButtonAttributes;
  output: HTMLAttributes<HTMLOutputElement>;
  datalist: HTMLAttributes<HTMLDataListElement>;
  progress: HTMLProgressAttributes;
  meter: HTMLMeterAttributes;

  // Media
  img: HTMLImgAttributes;
  picture: HTMLAttributes<HTMLPictureElement>;
  source: HTMLAttributes<HTMLSourceElement>;
  video: HTMLVideoAttributes;
  audio: HTMLAudioAttributes;
  track: HTMLAttributes<HTMLTrackElement>;
  iframe: HTMLIframeAttributes;
  canvas: HTMLAttributes<HTMLCanvasElement>;

  // Interactive
  details: HTMLDetailsAttributes;
  summary: HTMLAttributes<HTMLElement>;
  dialog: HTMLDialogAttributes;
  menu: HTMLAttributes<HTMLMenuElement>;

  // Misc
  template: HTMLAttributes<HTMLTemplateElement>;
  slot: HTMLAttributes<HTMLSlotElement> & { name?: Bindable<string> };
  noscript: HTMLAttributes<HTMLElement>;
  figure: HTMLAttributes<HTMLElement>;
  figcaption: HTMLAttributes<HTMLElement>;
}
