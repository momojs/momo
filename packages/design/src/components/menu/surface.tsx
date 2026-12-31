'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useDirection } from '@base-ui/react/direction-provider';
import { Menu as BaseMenu } from '@base-ui/react/menu';
import {
  AnimatePresence,
  MotionConfig,
  motion,
  useIsPresent,
} from 'motion/react';

import type { HighlightLayer } from '../../hooks/use-highlight.js';
import { useHighlightLayer } from '../../hooks/use-highlight.js';
import { useMergedRefs } from '../../hooks/use-merged-refs.js';
import { pose, useFeel } from '../../motion/index.js';
import type {
  ContentContainerProps,
  ContentProps,
  ContentSlotsProps,
} from '../../shared/content.js';
import {
  asContentSlots,
  ContentContainer,
  hasContent,
} from '../../shared/content.js';
import type { ControlSize } from '../../shared/control.js';
import { asClass } from '../../shared/index.js';
import { cva, cx } from '../../tailwind/index.js';
import { Highlight } from '../highlight.js';

export const SizeContext = createContext<ControlSize>('md');
const variants = {
  popup: cva({
    base: 'relative flex max-h-(--available-height) min-w-40 max-w-(--available-width) flex-col rounded-momo-lg border border-momo-border-default bg-momo-bg-overlay font-momo-body text-momo-body-sm text-momo-fg-default shadow-lg outline-none',
  }),
  content: cva({
    base: 'relative isolate min-h-0 overflow-y-auto overscroll-contain p-momo-xxs',
  }),
  header: cva({
    base: 'grid shrink-0 gap-momo-xxs px-momo-sm pt-momo-sm pb-momo-xs',
  }),
  title: cva({ base: 'font-medium text-momo-body-sm text-momo-fg-default' }),
  description: cva({ base: 'text-momo-caption text-momo-fg-muted' }),
  footer: cva({
    base: 'relative isolate shrink-0 border-t border-momo-border-muted p-momo-xxs text-momo-caption text-momo-fg-muted',
  }),
  arrow: cva({
    base: 'absolute size-2.5 border-l border-t border-momo-border-default bg-momo-bg-overlay data-[side=bottom]:-top-1.5 data-[side=bottom]:rotate-45 data-[side=top]:-bottom-1.5 data-[side=top]:rotate-225 data-[side=left]:-right-1.5 data-[side=left]:rotate-135 data-[side=right]:-left-1.5 data-[side=right]:rotate-315',
  }),
};

/** Surface content nodes follow the same contract as Popover and Section. */
export interface MenuContentSlots {
  header: ContentContainerProps;
  title: ContentContainerProps;
  description: ContentContainerProps;
  content: ContentContainerProps;
  footer: ContentContainerProps;
}

export type ItemVariant = 'default' | 'danger';
interface HighlightContextValue {
  setTarget: (target: HTMLElement, variant: ItemVariant) => void;
  clear: HighlightLayer<HTMLElement>['clear'];
}
export const HighlightContext = createContext<HighlightContextValue | null>(
  null,
);
const MeasurementsContext = createContext<Set<() => void> | null>(null);

/** Each scroll region owns a highlight, including regions inside portaled submenus. */
function MenuRegion({
  className,
  children,
  ref,
  onScroll,
  ...props
}: ContentContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const present = useIsPresent();
  const layer = useHighlightLayer(containerRef, { enabled: present });
  const { setTarget, clear, flush } = layer;
  const [variant, setVariant] = useState<ItemVariant>('default');
  const activate = useCallback(
    (target: HTMLElement, next: ItemVariant) => {
      setVariant(next);
      setTarget(target);
    },
    [setTarget],
  );
  const context = useMemo(
    () => ({ setTarget: activate, clear }),
    [activate, clear],
  );
  const mergedRef = useMergedRefs(containerRef, ref);
  const measurements = useContext(MeasurementsContext);
  useEffect(() => {
    measurements?.add(flush);
    return () => {
      measurements?.delete(flush);
    };
  }, [measurements, flush]);
  return (
    <HighlightContext.Provider value={context}>
      <ContentContainer
        {...props}
        ref={mergedRef}
        className={className}
        onScroll={(event) => {
          onScroll?.(event);
          flush();
        }}
      >
        <Highlight
          aria-hidden
          data-slot='menu-highlight'
          className={cx(
            'rounded-momo-sm',
            variant === 'danger'
              ? 'bg-momo-bg-danger/10'
              : 'bg-momo-bg-surface-muted',
          )}
          highlightStyle={layer.style}
        />
        {children}
      </ContentContainer>
    </HighlightContext.Provider>
  );
}

/** Shared positioning and appearance for dropdowns, context menus and nested menus. */
export interface MenuSurfaceProps
  extends Pick<
      BaseMenu.Positioner.Props,
      'side' | 'align' | 'sideOffset' | 'alignOffset'
    >,
    ContentProps,
    ContentSlotsProps<MenuContentSlots> {
  /** Item density. Submenus inherit their parent's size. Defaults to md. */
  size?: ControlSize | undefined;
  /** Classes on the popup surface; use these to set a preferred width. */
  className?: string | undefined;
  positionerClassName?: string | undefined;
  /** Shows an arrow pointing to the trigger. Defaults to false. */
  showArrow?: boolean | undefined;
  portalProps?:
    | Omit<BaseMenu.Portal.Props, 'children' | 'keepMounted'>
    | undefined;
  positionerProps?:
    | Omit<
        BaseMenu.Positioner.Props,
        'children' | 'className' | 'hidden' | 'render'
      >
    | undefined;
  /** Motion owns render so the popup retains its entrance and exit animation. */
  popupProps?:
    | Omit<BaseMenu.Popup.Props, 'children' | 'className' | 'hidden' | 'render'>
    | undefined;
  arrowProps?: Omit<BaseMenu.Arrow.Props, 'children'> | undefined;
}

export function MenuSurface({
  open,
  fallbackLabelId,
  title,
  description,
  footer,
  slots: slotConfig,
  children,
  size,
  side,
  align = 'start',
  sideOffset,
  alignOffset,
  className,
  positionerClassName,
  showArrow = false,
  portalProps,
  positionerProps,
  popupProps,
  arrowProps,
}: MenuSurfaceProps & { open: boolean; fallbackLabelId?: string | undefined }) {
  const direction = useDirection();
  const present = useIsPresent();
  const { theme, reduced, transition, mode } = useFeel('ui');
  const slots = asContentSlots<MenuContentSlots>(slotConfig);
  const titleId = useId();
  const descriptionId = useId();
  const showTitle =
    slots.header !== false && hasContent(title) && slots.title !== false;
  const showDescription =
    slots.header !== false &&
    hasContent(description) &&
    slots.description !== false;
  const titleAttributes =
    showTitle && slots.title !== false
      ? { id: slots.title?.id ?? titleId }
      : undefined;
  const labelId =
    popupProps?.['aria-labelledby'] ??
    (popupProps?.['aria-label']
      ? undefined
      : (titleAttributes?.id ?? fallbackLabelId));
  const descriptionAttributes =
    showDescription && slots.description !== false
      ? { id: slots.description?.id ?? descriptionId }
      : undefined;
  const measurements = useRef(new Set<() => void>());
  const closed = {
    opacity: 0,
    scale: reduced ? 1 : 0.98,
    y: reduced ? 0 : -theme.travel.hover,
  };
  return (
    <MeasurementsContext.Provider value={measurements.current}>
      <MotionConfig transition={transition}>
        {/* A closed submenu has no exit animation for its parent to await. */}
        <AnimatePresence propagate={open}>
          {present && open && (
            <BaseMenu.Portal {...portalProps} key='portal' keepMounted>
              <BaseMenu.Positioner
                dir={direction}
                side={side}
                align={align}
                sideOffset={sideOffset}
                alignOffset={alignOffset}
                {...positionerProps}
                data-slot='menu-positioner'
                className={asClass('z-50 isolate', positionerClassName)}
              >
                <BaseMenu.Popup
                  {...(descriptionAttributes && {
                    'aria-describedby': descriptionAttributes.id,
                  })}
                  {...popupProps}
                  {...((labelId || popupProps?.['aria-label']) && {
                    'aria-labelledby': labelId,
                  })}
                  data-slot='menu-popup'
                  data-size={size}
                  className={variants.popup({ className })}
                  render={
                    <motion.div
                      initial={closed}
                      animate={pose({ opacity: 1, scale: 1, y: 0 }, mode)}
                      exit={{ ...closed, transition }}
                      transition={transition}
                      onAnimationComplete={() =>
                        measurements.current.forEach((flush) => flush())
                      }
                      style={{
                        transformOrigin: 'var(--transform-origin)',
                        willChange: 'transform, opacity',
                      }}
                    />
                  }
                >
                  {showArrow && (
                    <BaseMenu.Arrow
                      {...arrowProps}
                      data-slot='menu-arrow'
                      className={asClass(
                        variants.arrow(),
                        arrowProps?.className,
                      )}
                    />
                  )}
                  {slots.header !== false && (showTitle || showDescription) && (
                    <ContentContainer
                      {...slots.header}
                      data-slot='menu-header'
                      className={cx(variants.header(), slots.header?.className)}
                    >
                      {showTitle && slots.title !== false && (
                        <ContentContainer
                          {...slots.title}
                          {...titleAttributes}
                          data-slot='menu-title'
                          className={cx(
                            variants.title(),
                            slots.title?.className,
                          )}
                        >
                          {title}
                        </ContentContainer>
                      )}
                      {showDescription && slots.description !== false && (
                        <ContentContainer
                          {...slots.description}
                          {...descriptionAttributes}
                          data-slot='menu-description'
                          className={cx(
                            variants.description(),
                            slots.description?.className,
                          )}
                        >
                          {description}
                        </ContentContainer>
                      )}
                    </ContentContainer>
                  )}
                  {hasContent(children) && slots.content !== false && (
                    <MenuRegion
                      {...slots.content}
                      data-slot='menu-content'
                      className={cx(
                        variants.content(),
                        slots.content?.className,
                      )}
                    >
                      {children}
                    </MenuRegion>
                  )}
                  {hasContent(footer) && slots.footer !== false && (
                    <MenuRegion
                      {...slots.footer}
                      data-slot='menu-footer'
                      className={cx(variants.footer(), slots.footer?.className)}
                    >
                      {footer}
                    </MenuRegion>
                  )}
                </BaseMenu.Popup>
              </BaseMenu.Positioner>
            </BaseMenu.Portal>
          )}
        </AnimatePresence>
      </MotionConfig>
    </MeasurementsContext.Provider>
  );
}
