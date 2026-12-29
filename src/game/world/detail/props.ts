import { ARCADE_PROPS } from './arcadeProps';
import { BUILD_PROPS } from './buildProps';
import { SHOP_PROPS } from './shopProps';
import type { PropBuilder } from './propTypes';

/** Every prop a map can place, by kind. */
export const PROPS: Record<string, PropBuilder> = { ...ARCADE_PROPS, ...SHOP_PROPS, ...BUILD_PROPS };
