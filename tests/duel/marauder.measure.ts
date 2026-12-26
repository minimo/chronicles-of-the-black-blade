import { deflecting, dodging, meadow } from './matchups'
import { measure } from './measure'

measure('略奪者 1人 / 避ける 75%', 40, meadow('marauder', 1, dodging(0.75)))
measure('略奪者 1人 / 弾く 75%', 40, meadow('marauder', 1, deflecting(0.75)))
measure('略奪者 1人 / 見切らない', 40, meadow('marauder', 1, dodging(0)))
measure('略奪者 3人 / 避ける 75%', 30, meadow('marauder', 3, dodging(0.75)))
measure('略奪者 3人 / 弾く 75%', 30, meadow('marauder', 3, deflecting(0.75)))
measure('略奪者 3人 / 見切らない', 30, meadow('marauder', 3, dodging(0)))
