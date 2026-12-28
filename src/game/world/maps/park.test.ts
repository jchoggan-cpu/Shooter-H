import { expect, it } from 'vitest';
import { validateMap } from '../mapValidation';
import { parkMap } from './park';
it('x', () => { console.log(parkMap.solids.length, parkMap.kit!.length, parkMap.swingers!.length, parkMap.underground!.lamps!.length); expect(validateMap(parkMap)).toEqual([]); });
