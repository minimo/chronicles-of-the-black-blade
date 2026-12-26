import type { County } from '../../data/county'

/** 広さを変えて確かめるための郡。遺跡も住人も宝箱もなく、郡になくてもよい物が欠けた形も兼ねる */
export function createTrialCounty (size: number): County {
  const half = size / 2
  return {
    id: 'trial',
    name: '試しの郡',
    seed: 1201,
    spawn: { x: 4, z: 6, yaw: Math.PI },
    land: {
      size,
      undulation: [{ scale: 0.0105, height: 12, offset: 50 }, { scale: 0.034, height: 3.2, offset: 9 }, { scale: 0.075, height: 1.5, offset: 50 }],
      uplands: [{ x: half * 0.45, z: -half * 0.4, height: 14, spread: 30 }],
      flats: [{ x: 0, z: 0, radius: 14, blend: 16, height: 2 }],
      hills: [],
      basins: [],
      ridges: [{ scale: 0.13, height: 7 }, { scale: 0.052, height: 13 }]
    },
    roads: [[[10 - half, 12], [-half / 2, -6], [0, 0], [half / 2, 14], [half - 10, 4]]],
    clearings: [{ x: 0, z: 0, radius: 8, kind: 'dirt' }],
    forests: {
      seed: 5, open: [{ x: 0, z: 0, radius: 16 }],
      groves: [{ x: -half * 0.45, z: half * 0.45, radius: 34, count: 70 }, { x: 0, z: 0, radius: half, count: Math.round(size * 0.3), sparse: true }]
    },
    rocks: { seed: 9, count: Math.round(size * 0.4), outcrops: [] },
    cleared: [],
    landmarks: [{ model: 'tower', x: half + 30, z: -half - 40, yaw: 0.4, scale: 2, sink: 3 }],
    sites: { hamlet: [{ model: 'house_c', x: -9, z: -8, yaw: 0.8 }, { model: 'signpost', x: 5, z: -4 }] },
    furnishings: [{ model: 'barrel', x: 7, z: 3 }],
    masonry: [],
    torches: [{ x: 3, z: 8 }],
    campfires: [{ x: 0, z: 0, height: 0.12, size: 1 }],
    offerings: [],
    settlements: [{ x: 0, z: 0, radius: 16 }],
    homesteads: {},
    herds: [],
    residents: {},
    chests: {},
    inscriptions: {},
    shrines: [{ name: '試しの祠', x: 8, z: -9, yaw: 0.3 }],
    altars: {
      law: {
        name: '試しの祭壇', x: half * 0.45, z: half * 0.4, reach: 2.7,
        glow: { height: 2.6, color: 0xd8e6ff, intensity: 22, distance: 16 }, influence: { inner: 8, outer: 34 }
      }
    },
    placeNames: [{ name: '試しの集落', x: 0, z: 0 }],
    halls: [],
    enemies: [{ kind: 'hound', x: half * 0.5, z: 0 }, { kind: 'wraith', x: -half * 0.5, z: 20 }]
  }
}
