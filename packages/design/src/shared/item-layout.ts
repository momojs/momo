import { cx } from '../tailwind/index.js';

// Explicit tracks reserve both ends even when an icon or indicator is absent.
export const itemLayout = {
  row: 'relative z-1 grid cursor-default select-none grid-cols-[--spacing(4)_minmax(0,1fr)_fit-content(40%)_--spacing(4)] items-center gap-momo-xs rounded-momo-sm px-momo-sm text-start outline-none transition-colors',
  icon: 'col-start-1 row-start-1 grid size-4 place-items-center',
  content: 'col-start-2 row-start-1 min-w-0',
  auxiliary:
    'col-start-3 row-start-1 min-w-0 text-momo-caption text-momo-fg-muted',
  indicator: 'col-start-4 row-start-1 grid size-4 place-items-center',
  labelInset:
    'ps-[calc(var(--spacing-momo-sm)+--spacing(4)+var(--spacing-momo-xs))]',
  customContent: 'col-span-3 col-start-1 row-start-1 min-w-0',
};

export const optionLayout = {
  icon: cx(itemLayout.icon, 'text-momo-fg-muted'),
  text: cx(itemLayout.content, 'truncate'),
  extra: cx(itemLayout.auxiliary, 'truncate'),
};
