/**
 * Tagged template literal that returns a constructable {@link CSSStyleSheet}.
 * Used as `static styles = css\`...\`` on a {@link Component} subclass; the
 * sheet is shared across all instances via `adoptedStyleSheets`.
 *
 * @example
 * ```ts
 * class Card extends Component {
 *   static tagName = 'my-card';
 *   static styles = css`:host { display: block; padding: 8px; }`;
 *   render() { return html`<slot></slot>`; }
 * }
 * ```
 */
export function css(strings: TemplateStringsArray, ...values: unknown[]): CSSStyleSheet {
  let cssText = '';
  for (let i = 0; i < strings.length; i++) {
    cssText += strings[i];
    if (i < strings.length - 1) cssText += String(values[i]);
  }
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(cssText);
  return sheet;
}
