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
