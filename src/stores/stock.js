import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api } from '../api'
import { useProjectStore } from './project'
import { useProductStore } from './products'
import { useRemarkStore } from './remarks'
import { useRowOrderStore } from './rowOrder'

/** 存放地點的排列：依名稱（數字照大小），「未指定」（空白）排最後 */
export const locCompare = (a, b) => (a === '') - (b === '') || a.localeCompare(b, 'zh-Hant', { numeric: true })

/** 即時庫存與異動流水帳。所有數量變動都經由 Rust 端交易 API，前端不直接寫檔。 */
export const useStockStore = defineStore('stock', () => {
  const inventory = ref([])
  const logs = ref([])

  const key = (pid, loc) => `${pid}\u0000${loc}`
  const qtyMap = computed(() => new Map(inventory.value.map((r) => [key(r.product_id, r.location_id), r.quantity])))

  const totalByProduct = computed(() => {
    const m = new Map()
    for (const r of inventory.value) m.set(r.product_id, (m.get(r.product_id) || 0) + r.quantity)
    return m
  })

  /** 被移除的存放地點 → 移除時間（config.json 的 removed_locations） */
  const removedAt = computed(() => useProjectStore().config?.removed_locations ?? {})

  /**
   * 曾使用過的存放地點（不含空白），供入庫時快速選擇。
   * 被移除過的地點：歷史紀錄仍然提到它，但要等「移除之後」又有異動（或現在有庫存）才會再出現。
   */
  const knownLocations = computed(() => {
    const removed = removedAt.value
    const set = new Set()
    for (const r of inventory.value) if (r.location_id) set.add(r.location_id)
    for (const l of logs.value) {
      const loc = l.location_id
      if (!loc || set.has(loc)) continue
      const when = removed[loc]
      if (!when || String(l.timestamp) > when) set.add(loc)
    }
    return [...set].sort(locCompare)
  })

  /** 這個專案有沒有用存放地點（都沒填過的專案，入出庫畫面就不顯示「未指定」這些字） */
  const usesLocations = computed(() => knownLocations.value.length > 0)

  /**
   * 庫存清單上的存放地點：[{ loc, items（幾列）, stocked（其中有庫存的幾列）, qty（件數） }]，依名稱排序、「未指定」排最後。
   * 出貨、損壞到 0 的品項還留在清單上（數量 0 的列），所以只剩這種列的地點也在這裡，qty 是 0。
   */
  const locationStats = computed(() => {
    const m = new Map()
    for (const r of inventory.value) {
      if (r.quantity < 0) continue
      let s = m.get(r.location_id)
      if (!s) m.set(r.location_id, (s = { loc: r.location_id, items: 0, stocked: 0, qty: 0 }))
      s.items += 1
      if (r.quantity > 0) s.stocked += 1
      s.qty += r.quantity
    }
    return [...m.values()].sort((a, b) => locCompare(a.loc, b.loc))
  })

  /** 用過、但庫存清單上已經沒有任何一列的存放地點（還會出現在建議清單裡，可以移除） */
  const emptyLocations = computed(() => {
    const live = new Set(locationStats.value.map((s) => s.loc))
    return knownLocations.value.filter((l) => !live.has(l))
  })

  function qty(pid, loc) {
    return qtyMap.value.get(key(pid, loc ?? '')) || 0
  }

  function total(pid) {
    return totalByProduct.value.get(pid) || 0
  }

  /** 某品項有庫存的存放地點（數量由多到少） */
  function rowsOfProduct(pid) {
    return inventory.value.filter((r) => r.product_id === pid && r.quantity > 0).sort((a, b) => b.quantity - a.quantity)
  }

  /* ---- 反悔（返回）：原本的紀錄不刪不改，另外追加一筆類型 UNDO 的紀錄，它的 undo_of 指回被反悔的那一筆 ---- */
  /** 已經被反悔的紀錄（流水號） */
  const undoneIds = computed(() => {
    const set = new Set()
    for (const l of logs.value) if (l.undo_of) set.add(l.undo_of)
    return set
  })
  /** 算數量、筆數用的紀錄：不含被反悔的，也不含反悔本身那幾筆（等於那件事沒發生過） */
  const liveLogs = computed(() => {
    const undone = undoneIds.value
    return undone.size ? logs.value.filter((l) => l.action_type !== 'UNDO' && !undone.has(l.id)) : logs.value
  })

  /**
   * 這次開啟程式之後做過的入庫、出貨、損壞、改變地點（最新的在最後），Ctrl+Z 從這裡找上一步。
   * 只記流水號；換專案後另一個專案的不會被拿來用。
   */
  const UNDOABLE = ['INBOUND', 'OUTBOUND', 'DAMAGE', 'TRANSFER']
  const recent = ref([])
  /** Ctrl+Z 會返回的那一筆紀錄；沒有就是 null */
  const lastUndoable = computed(() => {
    const current = useProjectStore().current
    const undone = undoneIds.value
    for (let i = recent.value.length - 1; i >= 0; i--) {
      const r = recent.value[i]
      if (r.project !== current || undone.has(r.id)) continue
      const log = logs.value.find((l) => l.id === r.id)
      if (log) return log
    }
    return null
  })
  /** 移動地點一次記一出一入兩筆（相連，移出在前）：給其中一筆，回傳 { out, in }；找不到另一筆時回傳 null */
  function transferPair(log) {
    const i = logs.value.indexOf(log)
    const other = logs.value[log.delta < 0 ? i + 1 : i - 1]
    if (i < 0 || !other || other.action_type !== 'TRANSFER' || other.product_id !== log.product_id || other.timestamp !== log.timestamp || other.delta !== -log.delta) return null
    return log.delta < 0 ? { out: log, in: other } : { out: other, in: log }
  }
  /** 反悔某一筆紀錄（數量加回去／扣回來，歷史紀錄多一筆「反悔」） */
  function undo(logId) {
    return apply({ kind: 'UNDO', log_id: logId })
  }

  /** 送出交易；成功後以後端回傳的資料取代前端狀態 */
  async function apply(tx) {
    const project = useProjectStore()
    project.assertWritable()
    const res = await api.applyTransaction(project.current, tx)
    inventory.value = res.inventory
    logs.value = [...logs.value, ...res.new_logs]
    if (UNDOABLE.includes(tx.kind) && res.new_logs.length) {
      recent.value = [...recent.value.slice(-49), { project: project.current, id: res.new_logs[0].id }]
    }
    if (res.products) useProductStore().items = res.products
    // 移除存放地點時，設定、註記與排列順序也跟著更新
    if (res.config) project.config = res.config
    if (res.remarks) useRemarkStore().items = res.remarks
    if (res.row_order) useRowOrderStore().items = res.row_order
    return res.new_logs
  }

  /**
   * 把數量為 0 的列從庫存清單移除（出貨、損壞到 0 的品項會留在清單上）。
   * loc 不給＝這個品項所有數量為 0 的列。不會動到歷史紀錄；之後再入庫就會重新出現。
   */
  function removeEmpty(pid, loc) {
    return apply({ kind: 'REMOVE_EMPTY', product_id: pid, ...(loc === undefined || loc === null ? {} : { location_id: loc }) })
  }

  /**
   * 移除存放地點：這個地點的庫存全部移到 to（空白＝未指定），註記與排列順序跟著搬；
   * 之後這個地點不再出現在清單與建議裡（再用同一個名稱入庫就會重新出現）。
   */
  function removeLocation(loc, to = '', note = '') {
    return apply({ kind: 'REMOVE_LOCATION', location_id: loc, to_location_id: to, note })
  }

  return {
    inventory, logs, qty, total, totalByProduct, knownLocations, usesLocations, locationStats, emptyLocations,
    rowsOfProduct, apply, removeLocation, removeEmpty,
    undoneIds, liveLogs, lastUndoable, transferPair, undo,
  }
})
