import { deflecting, dodging, meadow } from './matchups'
import { measure } from './measure'

measure('野犬 3匹 / 避ける 75%', 30, meadow('hound', 3, dodging(0.75)))
measure('野犬 3匹 / 弾く 75%', 30, meadow('hound', 3, deflecting(0.75)))
measure('野犬 3匹 / 見切らない', 30, meadow('hound', 3, dodging(0)))
