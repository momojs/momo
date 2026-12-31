'use client';

import {
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { ContextMenu as BaseContextMenu } from '@base-ui/react/context-menu';
import { createChangeEventDetails } from '@base-ui/react/internals/createBaseUIEventDetails';

import { useControllableValue } from '../hooks/use-controllable-value.js';
import { useMergedRefs } from '../hooks/use-merged-refs.js';
import { asContentSlots, toSlotProps } from '../shared/content.js';
import type { MenuSurfaceProps } from './menu/surface.js';
import { MenuSurface, SizeContext } from './menu/surface.js';

/** A target area and its menu, with the same surface and content slots as Menu. */
export interface ContextMenuProps
  extends Pick<
      BaseContextMenu.Root.Props,
      | 'open'
      | 'defaultOpen'
      | 'onOpenChange'
      | 'onOpenChangeComplete'
      | 'disabled'
      | 'loopFocus'
      | 'highlightItemOnHover'
      | 'actionsRef'
    >,
    MenuSurfaceProps {
  /** Target element or render callback. Forward the provided attributes and ref. */
  trigger: NonNullable<BaseContextMenu.Trigger.Props['render']>;
  triggerClassName?: string | undefined;
  triggerProps?:
    | Omit<
        BaseContextMenu.Trigger.Props,
        'children' | 'className' | 'render' | 'key'
      >
    | undefined;
  /** Called for accepted open-state changes after onOpenChange has run. */
  onChange?: ((open: boolean) => void) | undefined;
}

/**
 * Opens a menu at the pointer on right click or long press. Shift+F10 and
 * the context menu key open it at the focused target.
 *
 * @param props Target, menu items, optional surface content and open-state callbacks.
 * @returns The composed target and its animated menu in a portal.
 * @example
 * <ContextMenu trigger={<div>Project</div>}>
 *   <MenuItem onClick={rename}>Rename</MenuItem>
 *   <MenuItem onClick={duplicate}>Duplicate</MenuItem>
 * </ContextMenu>
 */
export function ContextMenu({
  trigger,
  triggerClassName,
  triggerProps,
  open,
  defaultOpen = false,
  onOpenChange,
  onChange,
  onOpenChangeComplete,
  disabled,
  loopFocus,
  highlightItemOnHover,
  actionsRef,
  size = 'md',
  positionerProps,
  popupProps,
  ...surface
}: ContextMenuProps) {
  const [requestedOpen, setOpen] = useControllableValue({
    value: open,
    defaultValue: defaultOpen && !disabled,
    onChange,
  });
  const isOpen = requestedOpen && !disabled;
  const id = useId();
  const slots = asContentSlots<{ trigger: BaseContextMenu.Trigger.Props }>({
    trigger: { ...triggerProps, render: trigger },
  });
  const target = toSlotProps(slots.trigger);
  const triggerId = target.id ?? id;
  const popupId = popupProps?.id ?? `${id}-menu`;
  const triggerRef = useRef<HTMLDivElement>(null);
  const ref = useMergedRefs(triggerRef, target.ref);
  // Base UI supplies a virtual pointer anchor only for right clicks and long presses.
  const [anchorToTrigger, setAnchorToTrigger] = useState(true);
  const longPressCanceled = useRef(false);

  function handleOpenChange(
    next: boolean,
    details: BaseContextMenu.Root.ChangeEventDetails,
  ) {
    if (
      next &&
      (disabled ||
        (details.event.type === 'touchstart' && longPressCanceled.current))
    ) {
      details.cancel();
      return;
    }
    onOpenChange?.(next, details);
    if (!details.isCanceled) {
      if (next) setAnchorToTrigger(details.event.type === 'keydown');
      setOpen(next);
    }
  }

  const closeOnDisable = useEffectEvent(() => {
    if (requestedOpen) {
      handleOpenChange(false, createChangeEventDetails('imperative-action'));
    }
  });
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    if (disabled) {
      // Toggling disabled alone does not clear Base UI's pending touch timer.
      longPressCanceled.current = true;
      if (wasOpen.current) closeOnDisable();
    }
    wasOpen.current = isOpen;
  }, [disabled, isOpen]);

  return (
    <SizeContext.Provider value={size}>
      <BaseContextMenu.Root
        open={isOpen}
        onOpenChange={handleOpenChange}
        onOpenChangeComplete={onOpenChangeComplete}
        disabled={disabled}
        loopFocus={loopFocus}
        highlightItemOnHover={highlightItemOnHover}
        actionsRef={actionsRef}
      >
        <BaseContextMenu.Trigger
          tabIndex={disabled ? undefined : 0}
          aria-haspopup={disabled ? undefined : 'menu'}
          aria-expanded={disabled ? undefined : isOpen}
          aria-controls={isOpen ? popupId : undefined}
          {...target}
          id={triggerId}
          ref={ref}
          data-slot='context-menu-trigger'
          className={triggerClassName}
          onTouchStart={(event) => {
            target.onTouchStart?.(event);
            if (!disabled && event.touches.length === 1)
              longPressCanceled.current = false;
          }}
          onKeyDown={(event) => {
            target.onKeyDown?.(event);
            if (
              !disabled &&
              !event.defaultPrevented &&
              !event.baseUIHandlerPrevented &&
              (event.key === 'ContextMenu' ||
                (event.shiftKey && event.key === 'F10'))
            ) {
              event.preventDefault();
              handleOpenChange(
                true,
                createChangeEventDetails(
                  'trigger-press',
                  event.nativeEvent,
                  event.currentTarget,
                ),
              );
            }
          }}
        />
        <MenuSurface
          {...surface}
          size={size}
          open={isOpen}
          fallbackLabelId={triggerId}
          popupProps={{ ...popupProps, id: popupId }}
          positionerProps={{
            anchor: anchorToTrigger ? triggerRef : undefined,
            ...positionerProps,
          }}
        />
      </BaseContextMenu.Root>
    </SizeContext.Provider>
  );
}
