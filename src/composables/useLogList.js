// 歷史紀錄、出貨列表共用：
//   useDayLabels——依日期分組要用的「今天／昨天」與日期文字
//   useTextClamp——太長的文字先截成兩行，真的被截到的那一列多一顆「展開全文」
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { localDate } from '../utils/format'

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

/** 本機日期「2026-11-17」→「2026/11/17（二）」 */
export function dayText(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!m) return '日期不明'
  const weekday = WEEKDAYS[new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay()]
  return `${m[1]}/${m[2]}/${m[3]}（${weekday}）`
}

/**
 * 「今天／昨天」的標示：程式一直開著、過了午夜也要跟著換，所以每分鐘對一次時間。
 * dayFromNow(-6)＝六天前的本機日期（'YYYY-MM-DD'）；dayTag(day)＝'今天'、'昨天' 或 ''。
 */
export function useDayLabels() {
  const now = ref(Date.now())
  let clock = 0
  onMounted(() => (clock = setInterval(() => (now.value = Date.now()), 60_000)))
  onBeforeUnmount(() => clearInterval(clock))
  function dayFromNow(shift) {
    const d = new Date(now.value)
    d.setDate(d.getDate() + shift)
    return localDate(d.toISOString())
  }
  const today = computed(() => dayFromNow(0))
  const yesterday = computed(() => dayFromNow(-1))
  const dayTag = (day) => (day === today.value ? '今天' : day === yesterday.value ? '昨天' : '')
  return { today, yesterday, dayFromNow, dayTag }
}

const CLAMP = 'line-clamp-2'

/**
 * 太長的品項名稱、原因、備註先截成兩行；真的被截到的那一列會多一顆「展開全文」，點一下整列展開。
 * 要截短的元素標上 :class="clampOf(id)" 與 :data-clamp="id"（同一列的幾段文字用同一個 id）。
 * scroller：包住整張表的元素（ref）；source：內容換了就要重新量的資料（例如分組後的列）。
 */
export function useTextClamp(scroller, source) {
  const clamped = shallowRef(new Set()) // 有文字被截短的列
  const opened = shallowRef(new Set()) // 已展開的列
  const clampOf = (id) => (opened.value.has(id) ? '' : CLAMP)

  /**
   * 找出哪幾列的文字真的被截短了。被截掉的部分，各版本的瀏覽器核心量法不一樣，
   * 所以另外排一份「不截短、一樣寬」的文字來比高度（兩邊都是未縮放的 CSS px，不受文字大小設定影響）。
   */
  function measure() {
    const root = scroller.value
    if (!root) return
    // 字數 × 字寬還排不滿一行的一定沒被截，不用量
    const els = [...root.querySelectorAll('[data-clamp]')].filter(
      (el) => !opened.value.has(el.dataset.clamp) && el.textContent.length * 15 > el.clientWidth,
    )
    const next = new Set()
    if (els.length) {
      const box = document.createElement('div')
      box.style.cssText = 'position:fixed;top:0;left:-99999px;visibility:hidden;pointer-events:none'
      const copies = els.map((el) => {
        const copy = document.createElement('div')
        copy.className = el.className.replace(CLAMP, '')
        // 窄 1px：寧可多出現一顆按鈕，也不要漏掉剛好被截到的
        copy.style.width = `${Math.max(1, el.clientWidth - 1)}px`
        copy.textContent = el.textContent
        box.appendChild(copy)
        return copy
      })
      document.body.appendChild(box)
      els.forEach((el, i) => {
        if (copies[i].offsetHeight > el.clientHeight + 1) next.add(el.dataset.clamp)
      })
      box.remove()
    }
    const prev = clamped.value
    if (next.size !== prev.size || [...next].some((id) => !prev.has(id))) clamped.value = next
  }

  function toggle(id) {
    const next = new Set(opened.value)
    if (!next.delete(id)) next.add(id)
    opened.value = next
  }

  // 內容換了、展開或收合之後重新量；視窗或文字大小改變時欄寬會變，也要重新量
  watch([source, opened], measure, { flush: 'post' })
  let ro = null
  let raf = 0
  onMounted(() => {
    measure()
    if (typeof ResizeObserver === 'undefined' || !scroller.value) return
    ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(measure)
    })
    ro.observe(scroller.value)
  })
  onBeforeUnmount(() => {
    ro?.disconnect()
    cancelAnimationFrame(raf)
  })

  return { clamped, opened, clampOf, toggle }
}
