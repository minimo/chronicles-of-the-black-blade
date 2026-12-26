import { deflecting, dodging, lair } from './matchups'
import { measure } from './measure'

// 1戦が長いので、beast.measure.ts と分けて並行に測る
measure('青銅喰い (初めの装備) / 弾く 70%', 20, lair(deflecting(0.7)))
measure('青銅喰い (初めの装備) / 見切らない', 20, lair(dodging(0)))
