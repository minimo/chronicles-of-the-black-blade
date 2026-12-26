import { dodging, lair } from './matchups'
import { measure } from './measure'

measure('青銅喰い (初めの装備) / 避ける 90%', 20, lair(dodging(0.9)))
measure('青銅喰い (初めの装備) / 避ける 70%', 20, lair(dodging(0.7)))
