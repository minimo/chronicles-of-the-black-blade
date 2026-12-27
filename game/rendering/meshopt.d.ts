declare module 'three/addons/libs/meshopt_simplifier.module.js' {
  type Index = Uint16Array | Uint32Array
  export const MeshoptSimplifier: {
    supported: boolean
    ready: Promise<void>
    simplify (indices: Index, positions: Float32Array, stride: number, count: number, error: number, flags: string[]): [Index, number]
    simplifyWithAttributes (
      indices: Index, positions: Float32Array, stride: number, attributes: Float32Array, attributeStride: number,
      weights: number[], lock: Uint8Array | null, count: number, error: number, flags: string[]
    ): [Index, number]
    compactMesh (indices: Index): [Uint32Array, number]
  }
}
