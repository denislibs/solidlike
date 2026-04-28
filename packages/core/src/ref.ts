/**
 * Imperative handle to a DOM element bound via the magic `ref=` attribute.
 * Created by {@link ref}. Set on mount, cleared to `null` on unmount.
 */
export interface RefObject<T> { current: T | null; }

/**
 * Either a {@link RefObject} or a callback function notified with the element on mount and `null` on unmount.
 */
export type Ref<T> = RefObject<T> | ((el: T | null) => void);

/**
 * Create a fresh {@link RefObject} initialised with `current: null`.
 *
 * @example
 * ```ts
 * class SearchBox extends Component {
 *   inputRef = ref<HTMLInputElement>();
 *   onMount() { this.inputRef.current?.focus(); }
 *   render() { return html`<input ref=${this.inputRef}>`; }
 * }
 * ```
 */
export function ref<T = Element>(): RefObject<T> {
  return { current: null };
}
