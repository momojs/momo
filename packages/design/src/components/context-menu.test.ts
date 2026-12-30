import { expect, expectTypeOf, test } from 'bun:test';

import { createElement as h } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';

import type { ContextMenuProps } from './context-menu';
import { ContextMenu } from './context-menu';
import { MenuItem } from './menu';

test('SSR composes an existing target without inserting a button or portal', () => {
  const markup = renderToStaticMarkup(
    h(
      ContextMenu,
      {
        trigger: h('section', { id: undefined }, 'Project files'),
        triggerProps: { id: 'files', 'aria-label': 'Files' },
      },
      h(MenuItem, null, 'Rename'),
    ),
  );
  expect(markup).toStartWith('<section ');
  expect(markup).toContain('id="files"');
  expect(markup).toContain('aria-haspopup="menu"');
  expect(markup).toContain('aria-expanded="false"');
  expect(markup).not.toContain('aria-controls');
  expect(markup).toEndWith('>Project files</section>');
});

test('the render callback gets the initial state and retains an explicit tab order', () => {
  const props: ContextMenuProps = {
    trigger: (props, state) => {
      expectTypeOf(state.open).toEqualTypeOf<boolean>();
      return h('div', { ...props, 'data-active': state.open });
    },
    triggerProps: { tabIndex: -1 },
    defaultOpen: true,
    title: 'Project',
    slots: { header: h('header'), title: h('h3'), footer: false },
  };
  const markup = renderToStaticMarkup(h(ContextMenu, props));
  expect(markup).toContain('data-active="true"');
  expect(markup).toContain('tabindex="-1"');
  expect(markup).not.toContain('menu-popup');
});
