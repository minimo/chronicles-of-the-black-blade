import { deflecting, dodging, meadow } from './matchups'
import { measure } from './measure'

measure('亡霊 1体 / 避ける 75%', 40, meadow('wraith', 1, dodging(0.75)))
measure('亡霊 1体 / 見切らない', 40, meadow('wraith', 1, dodging(0)))
measure('亡霊 2体 / 避ける 75%', 30, meadow('wraith', 2, dodging(0.75)))
measure('亡霊 2体 / 弾く 75%', 30, meadow('wraith', 2, deflecting(0.75)))
measure('亡霊 2体 / 見切らない', 30, meadow('wraith', 2, dodging(0)))
