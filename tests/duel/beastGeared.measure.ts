import { deflecting, dodging, FORGED_SHOP_GEAR, FORGED_STARTING_GEAR, lair, SHOP_GEAR } from './matchups'
import { measure } from './measure'

measure('青銅喰い (店の武具) / 避ける 70%', 20, lair(dodging(0.7), SHOP_GEAR))
measure('青銅喰い (店の武具) / 弾く 70%', 20, lair(deflecting(0.7), SHOP_GEAR))
measure('青銅喰い (店の武具) / 見切らない', 20, lair(dodging(0), SHOP_GEAR))
measure('青銅喰い (初めの装備 +2) / 見切らない', 20, lair(dodging(0), FORGED_STARTING_GEAR))
measure('青銅喰い (店の武具 +2) / 見切らない', 20, lair(dodging(0), FORGED_SHOP_GEAR))
