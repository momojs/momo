import type { JSX } from 'react';

import { motion as motionComponent } from 'motion/react';

type OptionalUndefined<Props> = {
  [Key in keyof Props]: Record<never, never> extends Pick<Props, Key>
    ? Props[Key] | undefined
    : Props[Key];
};

type ExactOptionalComponent<Component> = Component extends (
  props: infer Props,
) => infer Result
  ? (props: OptionalUndefined<Props>) => Result
  : Component;

type ExactOptionalMotion = {
  [Key in keyof typeof motionComponent]: Key extends keyof JSX.IntrinsicElements
    ? ExactOptionalComponent<(typeof motionComponent)[Key]>
    : (typeof motionComponent)[Key];
};

/** Motion 12 adapter for React props under exactOptionalPropertyTypes. */
export const motion = motionComponent as ExactOptionalMotion;
