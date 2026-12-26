import type { County } from '../county'
import { GRAUEN } from './grauen'

/** すべての郡。記録に残した名前で引く */
export const COUNTIES: ReadonlyMap<string, County> = new Map([GRAUEN].map((county) => [county.id, county]))

/** 旅を始める郡 */
export const FIRST_COUNTY: County = GRAUEN
