// A binary min-heap for shortest paths over the street and railway graphs.
export class Queue {
  private items: { id: number; cost: number }[] = []
  add(id: number, cost: number) {
    const list = this.items
    let i = list.length
    while (i) {
      const parent = (i - 1) >> 1
      if (list[parent].cost <= cost) break
      list[i] = list[parent]
      i = parent
    }
    list[i] = { id, cost }
  }
  take() {
    const list = this.items
    const first = list[0]
    const last = list.pop()
    if (last && list.length) {
      let i = 0
      while (i * 2 + 1 < list.length) {
        let child = i * 2 + 1
        if (child + 1 < list.length && list[child + 1].cost < list[child].cost) child++
        if (list[child].cost >= last.cost) break
        list[i] = list[child]
        i = child
      }
      list[i] = last
    }
    return first
  }
}
