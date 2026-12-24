type Handler<T> = (payload: T) => void

export class EventEmitter<Events extends Record<string, unknown>> {
  private readonly handlers: { [K in keyof Events]?: Set<Handler<Events[K]>> } = {}

  /** 購読を登録し、解除用の関数を返す */
  on<K extends keyof Events> (type: K, handler: Handler<Events[K]>): () => void {
    const set = this.handlers[type] ?? new Set<Handler<Events[K]>>()
    this.handlers[type] = set
    set.add(handler)
    return () => set.delete(handler)
  }

  emit<K extends keyof Events> (type: K, payload: Events[K]): void {
    this.handlers[type]?.forEach((handler) => handler(payload))
  }

  clear (): void {
    for (const type in this.handlers) this.handlers[type]?.clear()
  }
}
