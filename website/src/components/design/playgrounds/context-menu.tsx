'use client';

import { useState } from 'react';

import {
  ArrowReloadHorizontalIcon,
  File01Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';

import { useSiteTranslations } from '@/lib/site-translations';

import { ContextMenu } from '../../../../../packages/design/src/components/context-menu';
import {
  MenuCheckboxItem,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSubmenu,
} from '../../../../../packages/design/src/components/menu';
import type { ControlSizeValue } from './shared';
import {
  CheckboxControl,
  controlSizeOptions,
  PlaygroundFrame,
  SelectControl,
} from './shared';

const recentFiles = ['menu.tsx', 'README.md', '.gitignore', 'button.tsx'];
const filesByName = [...recentFiles].sort((a, b) => a.localeCompare(b, 'en'));

export function ContextMenuPlayground() {
  const t = useSiteTranslations();
  const [size, setSize] = useState<ControlSizeValue>('md');
  const [disabled, setDisabled] = useState(false);
  const [showHeader, setShowHeader] = useState(true);
  const [showHidden, setShowHidden] = useState(false);
  const [sort, setSort] = useState<'date' | 'name'>('date');
  const files = sort === 'date' ? recentFiles : filesByName;
  const sortLabel = sort === 'date' ? t('更新时间') : t('文件名');

  return (
    <PlaygroundFrame
      controls={
        <>
          <SelectControl
            label='Size'
            value={size}
            options={controlSizeOptions}
            onChange={setSize}
          />
          <CheckboxControl
            label='Header'
            checked={showHeader}
            onChange={setShowHeader}
          />
          <CheckboxControl
            label='Disabled'
            checked={disabled}
            onChange={setDisabled}
          />
        </>
      }
    >
      <ContextMenu
        size={size}
        disabled={disabled}
        className='w-64'
        title={t('文件列表')}
        slots={{ header: showHeader ? <header /> : false }}
        popupProps={{ 'aria-label': t('文件列表') }}
        trigger={
          <div
            role='group'
            aria-label={t('文件列表')}
            className='grid w-full max-w-sm select-none gap-momo-sm rounded-momo-lg border border-momo-border-default border-dashed p-momo-md outline-none focus-visible:ring-2 focus-visible:ring-momo-ring-focus/45 data-popup-open:bg-momo-bg-surface-muted'
          >
            <div className='flex items-center justify-between gap-momo-sm'>
              <span className='font-medium text-momo-body-sm'>
                {t('文件列表')}
              </span>
              <span className='text-momo-caption text-momo-fg-muted'>
                {sortLabel}
              </span>
            </div>
            <ul className='grid gap-momo-xs' aria-live='polite'>
              {files
                .filter((file) => showHidden || !file.startsWith('.'))
                .map((file) => (
                  <li
                    key={file}
                    className='flex items-center gap-momo-xs text-momo-body-sm'
                  >
                    <HugeiconsIcon icon={File01Icon} size={16} aria-hidden />
                    {file}
                  </li>
                ))}
            </ul>
            <p className='text-momo-caption text-momo-fg-muted'>
              {disabled
                ? t('自定义菜单已禁用，可使用系统菜单。')
                : t('右键点击或长按此区域，也可以聚焦后按 Shift + F10。')}
            </p>
          </div>
        }
      >
        <MenuCheckboxItem checked={showHidden} onCheckedChange={setShowHidden}>
          {t('显示隐藏文件')}
        </MenuCheckboxItem>
        <MenuSubmenu label={t('排序方式')} triggerProps={{ extra: sortLabel }}>
          <MenuRadioGroup value={sort} onValueChange={setSort}>
            <MenuRadioItem value='date'>{t('更新时间')}</MenuRadioItem>
            <MenuRadioItem value='name'>{t('文件名')}</MenuRadioItem>
          </MenuRadioGroup>
        </MenuSubmenu>
        <MenuSeparator />
        <MenuItem
          icon={<HugeiconsIcon icon={ArrowReloadHorizontalIcon} size={16} />}
          disabled={!showHidden && sort === 'date'}
          onClick={() => {
            setShowHidden(false);
            setSort('date');
          }}
        >
          {t('重置设置')}
        </MenuItem>
      </ContextMenu>
    </PlaygroundFrame>
  );
}
