/**
 * @flint/dom-runtime — compiled-JSX target runtime.
 *
 * The companion to @flint/jsx-compiler: the compiler emits imperative DOM
 * code that imports these helpers. Solid-grade per-call-site specialisation
 * without the Part allocation overhead of @flint/template's runtime path.
 *
 * NOT used by hand. Use `html\`\`` (from @flint/template) for tagged templates
 * or write JSX and let the @flint/vite plugin invoke the compiler for you.
 */
export { _$template } from './template.js';
export { _$effect, _$untrack } from './effect-bridge.js';
export { _$insert } from './insert.js';
export {
  _$className,
  _$setAttr,
  _$setAttrNS,
  _$setBool,
  _$setProp,
  _$style,
  _$styleProp,
  _$classList,
} from './setters.js';
export { _$on, _$delegateEvents } from './events.js';
export { _$ref } from './refs.js';
export { _$use } from './use.js';
export { _$spread } from './spread.js';
export { _$mapArray } from './map-array.js';
export { _$createComponent } from './component.js';
export { _$mergeProps } from './merge-props.js';
