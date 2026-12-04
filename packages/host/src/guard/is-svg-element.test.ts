import { expect, test } from 'bun:test';

import { isSVGElement } from './is-svg-element';

test('recognizes SVGElement instances and rejects other values', () => {
  expect(isSVGElement({})).toBe(false);
  expect(isSVGElement(null)).toBe(false);
  expect(isSVGElement(undefined)).toBe(false);

  const previous = globalThis.SVGElement;
  class SVGElement {}
  class SVGSVGElement extends SVGElement {}
  class HTMLElement {}
  globalThis.SVGElement = SVGElement as unknown as typeof globalThis.SVGElement;

  try {
    expect(isSVGElement(new SVGElement())).toBe(true);
    expect(isSVGElement(new SVGSVGElement())).toBe(true);
    expect(isSVGElement(new HTMLElement())).toBe(false);
    expect(isSVGElement('svg')).toBe(false);
  } finally {
    if (previous === undefined) {
      Reflect.deleteProperty(globalThis, 'SVGElement');
    } else {
      globalThis.SVGElement = previous;
    }
  }
});
