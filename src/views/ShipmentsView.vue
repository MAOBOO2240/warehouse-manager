<script setup>
// 出貨列表：只列「出貨」的紀錄，依日期分組（最新的在前），每天與全部各有合計。
// 資料就是歷史紀錄裡類型為出貨的那些。出錯的那一筆可以按最右邊的「反悔」（或剛出完貨按 Ctrl+Z）：
// 數量加回庫存，那一筆從這裡消失（歷史紀錄保留原本那一筆，並多記一筆「反悔」）。
import { computed, ref } from 'vue'
import PageHeader from '../components/PageHeader.vue'
import DateField from '../components/DateField.vue'
import { useStockStore } from '../stores/stock'
import { useUiStore } from '../stores/ui'
import { useProjectStore } from '../stores/project'
import { fmtClock, fmtInt, fmtTime, localDate, locLabel, todayStamp } from '../utils/format'
import { saveCsv } from '../utils/csv'
import { dayText, useDayLabels, useTextClamp } from '../composables/useLogList'

const stock = useStockStore()
const ui = useUiStore()
const project = useProjectStore()

const DISPLAY_LIMIT = 500

/** 所有出貨紀錄（舊的在前）；反悔過的不算出貨，不列 */
const shipped = computed(() => stock.liveLogs.filter((l) => l.action_type === 'OUTBOUND'))
/** 反悔過的出貨有幾筆（只在歷史紀錄看得到） */
const undoneCount = computed(() => stock.logs.reduce((n, l) => n + (l.action_type === 'OUTBOUND' && stock.undoneIds.has(l.id) ? 1 : 0), 0))
// 從來沒有從指定的存放地點出過貨時，品項底下不顯示地點（全部都是「未指定」）
const hasLoc = computed(() => shipped.value.some((l) => l.location_id))
/** 出貨的件數（紀錄裡的異動數量是負的） */
const qtyOf = (l) => -l.delta
// 出貨紀錄的「原因」程式固定寫「出貨」，這一頁每一列都是出貨，不用再寫一次；其他內容（舊資料）才顯示
const reasonOf = (l) => (l.reason && l.reason !== '出貨' ? l.reason : '')

const from = ref('')
const to = ref('')
const q = ref('')

/* ---- 期間：常用的幾種一鍵帶入起訖日期；自己改了日期就都不亮 ---- */
const { today, dayFromNow, dayTag } = useDayLabels()
const PRESETS = [
  { id: 'all', label: '全部', title: '不限日期' },
  { id: 'today', label: '今天', title: '只看今天出貨的' },
  { id: 'week', label: '最近 7 天', title: '今天往前算 7 天（含今天）' },
  { id: 'month', label: '本月', title: '這個月 1 號到今天' },
]
const ranges = computed(() => ({
  all: ['', ''],
  today: [today.value, today.value],
  week: [dayFromNow(-6), today.value],
  month: [`${today.value.slice(0, 8)}01`, today.value],
}))
const preset = computed(() => PRESETS.find((p) => ranges.value[p.id][0] === from.value && ranges.value[p.id][1] === to.value)?.id ?? '')
function usePreset(id) {
  ;[from.value, to.value] = ranges.value[id]
}

// 篩選：起訖日期（本機日期）、品項名稱 / 存放地點 / 原因 / 備註；最新的在前
const filtered = computed(() => {
  const k = q.value.trim().toLowerCase()
  return shipped.value
    .filter((l) => {
      const d = localDate(l.timestamp)
      if (from.value && d < from.value) return false
      if (to.value && d > to.value) return false
      if (k) {
        const hay = [l.product_name, l.location_id, l.note, reasonOf(l)]
        if (!hay.some((v) => String(v ?? '').toLowerCase().includes(k))) return false
      }
      return true
    })
    .reverse()
})

function reset() {
  from.value = ''
  to.value = ''
  q.value = ''
}

/* ---- 合計：符合條件的出貨總共幾件、幾筆、幾種品項（不受畫面顯示筆數的上限影響） ---- */
const summary = computed(() => ({
  qty: filtered.value.reduce((t, l) => t + qtyOf(l), 0),
  count: filtered.value.length,
  products: new Set(filtered.value.map((l) => l.product_id)).size,
}))

/**
 * 畫面上的列（最多 DISPLAY_LIMIT 筆）依本機日期分組，每一天開頭一條色帶：日期、星期、當天幾筆共幾件。
 * total、qty 是那一天符合條件的全部；最後一天可能因為顯示上限只列出其中一部分。
 */
const groups = computed(() => {
  const out = []
  let g = null
  let left = DISPLAY_LIMIT
  for (const l of filtered.value) {
    const day = localDate(l.timestamp)
    if (!g || g.day !== day) {
      if (left <= 0) break
      g = { key: l.id, day, label: dayText(day), tag: dayTag(day), rows: [], total: 0, qty: 0 }
      out.push(g)
    }
    g.total += 1
    g.qty += qtyOf(l)
    if (left > 0) {
      g.rows.push(l)
      left -= 1
    }
  }
  return out
})

/* ---- 太長的品項名稱、備註先截成兩行；真的被截到的那一列會多一顆「展開全文」 ---- */
const scroller = ref(null)
const { clamped, opened, clampOf, toggle } = useTextClamp(scroller, groups)

async function exportCsv() {
  try {
    const range = from.value || to.value ? `_${from.value || '起'}至${to.value || '今'}` : ''
    const path = await saveCsv(
      `${project.current}_出貨列表${range}_${todayStamp()}.csv`,
      ['流水號', '時間', '品項', '存放地點', '出貨數量', '出貨後結存', '原因', '備註'],
      [...filtered.value].reverse().map((l) => [
        l.id, fmtTime(l.timestamp), l.product_name, locLabel(l.location_id), qtyOf(l), l.balance_after, l.reason, l.note,
      ]),
    )
    if (path) ui.ok(`已匯出 ${filtered.value.length} 筆出貨紀錄：\n${path}`)
  } catch (err) {
    ui.error(err)
  }
}
</script>

<template>
  <PageHeader title="出貨列表" hint="已出貨的紀錄，依日期分組；出錯的可按右邊的「反悔」加回庫存，剛做完時也可按 Ctrl+Z 返回">
    <button type="button" class="btn-primary" :disabled="!filtered.length" @click="exportCsv">匯出 CSV</button>
  </PageHeader>

  <div class="panel mb-5 flex flex-wrap items-end gap-4 p-5">
    <DateField id="sh-from" v-model="from" label="起始日期" class="w-48" />
    <DateField id="sh-to" v-model="to" label="結束日期" class="w-48" />
    <div class="min-w-52 flex-1">
      <label class="field-label" for="sh-q">{{ hasLoc ? '品項、存放地點或備註' : '品項或備註' }}</label>
      <input id="sh-q" v-model="q" class="field rounded-full" placeholder="輸入關鍵字" />
    </div>
    <button type="button" class="btn-ghost mb-0.5" :disabled="!from && !to && !q" @click="reset">清除條件</button>
  </div>

  <div class="panel overflow-hidden">
    <!-- 左邊是合計（符合條件的出貨總共幾件、幾筆、幾種品項），右邊一鍵切換期間 -->
    <div class="flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-2 text-[14px]" style="box-shadow: inset 0 -1px 0 var(--color-line)">
      <div class="flex flex-wrap items-baseline gap-x-6 gap-y-1.5" role="group" aria-label="符合條件的出貨合計">
        <div class="flex items-baseline gap-1.5 whitespace-nowrap">
          <span class="mr-0.5 h-2 w-2 shrink-0 self-center rounded-full bg-accent" aria-hidden="true" />
          <span class="text-ink-2">合計出貨</span>
          <span class="num text-[18px] font-semibold text-ink">{{ fmtInt(summary.qty) }}</span>
          <span class="text-ink-2">件</span>
        </div>
        <div class="flex items-baseline gap-1.5 whitespace-nowrap text-ink-2">
          <span class="num text-[16px] font-semibold text-ink">{{ fmtInt(summary.count) }}</span> 筆
        </div>
        <div class="flex items-baseline gap-1.5 whitespace-nowrap text-ink-2">
          <span class="num text-[16px] font-semibold text-ink">{{ fmtInt(summary.products) }}</span> 種品項
        </div>
      </div>
      <div class="seg ml-auto" role="group" aria-label="期間" :style="{ '--tone': 'var(--color-accent)', '--tone-fg': 'var(--color-on-accent)' }">
        <button
          v-for="p in PRESETS"
          :key="p.id"
          type="button"
          class="seg-item px-3.5 py-1 text-[13px]"
          :class="preset === p.id ? 'is-on' : ''"
          :aria-pressed="preset === p.id"
          :title="p.title"
          @click="usePreset(p.id)"
        >
          {{ p.label }}
        </button>
      </div>
    </div>

    <!-- 高度：預設視窗下整頁剛好放得下（只有表格自己捲動）；視窗很矮時至少留 20rem，改成整頁一起捲 -->
    <div ref="scroller" class="max-h-[max(20rem,calc(100vh-27.75rem))] overflow-x-hidden overflow-y-auto">
      <table class="table-base table-fixed">
        <!-- 時間、出貨數量、剩餘、操作固定寬度；品項與備註分剩下的寬度，視窗再窄也不用左右捲動 -->
        <colgroup>
          <col class="w-[76px]" />
          <col />
          <col class="w-[96px]" />
          <col class="w-[104px]" />
          <col class="w-[22%]" />
          <col class="w-[92px]" />
        </colgroup>
        <thead>
          <tr>
            <th class="pr-2">時間</th>
            <th class="px-2">品項</th>
            <th class="px-2 text-right">出貨數量</th>
            <th class="px-2 text-right">出貨後剩餘</th>
            <th class="pl-4">備註</th>
            <th class="pr-4 pl-2 text-center">操作</th>
          </tr>
        </thead>
        <template v-for="g in groups" :key="g.key">
          <!-- 每一天開頭的日期色帶（自己一個 tbody，底下的列才會從第一列開始算斑馬底色） -->
          <tbody>
            <tr class="day-row">
              <td colspan="6" class="py-2 text-[13px] leading-normal font-semibold text-ink-2">
                <div class="flex items-baseline gap-2">
                  <span v-if="g.tag" class="font-bold text-ink">{{ g.tag }}</span>
                  <span class="num">{{ g.label }}</span>
                  <span class="ml-auto font-normal whitespace-nowrap">
                    <span class="num">{{ fmtInt(g.total) }}</span> 筆・共 <span class="num text-[14px] font-semibold text-ink">{{ fmtInt(g.qty) }}</span> 件<template v-if="g.rows.length < g.total">（畫面顯示其中 <span class="num">{{ fmtInt(g.rows.length) }}</span> 筆）</template>
                  </span>
                </div>
              </td>
            </tr>
          </tbody>
          <tbody>
            <tr v-for="l in g.rows" :key="l.id">
              <!-- 日期已經寫在上面的色帶，這裡只寫幾點幾分（滑鼠停留看完整時間與流水號） -->
              <td class="num py-2.5 pr-2 whitespace-nowrap text-ink-2" :title="`${fmtTime(l.timestamp)}・${l.id}`">{{ fmtClock(l.timestamp) }}</td>
              <td class="px-2 py-2.5">
                <div class="text-[15px] leading-snug font-semibold break-words" :class="clampOf(l.id)" :data-clamp="l.id" :title="l.product_name">{{ l.product_name }}</div>
                <div v-if="hasLoc" class="mt-1 flex items-start gap-1 text-[12.5px] leading-snug text-mute">
                  <svg viewBox="0 0 24 24" class="mt-[2.5px] h-3 w-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
                    <circle cx="12" cy="10" r="2.3" />
                  </svg>
                  <span class="min-w-0 break-words" :class="l.location_id ? '' : 'italic'">{{ locLabel(l.location_id) }}</span>
                </div>
              </td>
              <td class="num px-2 py-2.5 text-right text-[17px] font-semibold whitespace-nowrap">{{ fmtInt(qtyOf(l)) }}</td>
              <td class="num px-2 py-2.5 text-right whitespace-nowrap text-ink-2">{{ fmtInt(l.balance_after) }}</td>
              <td class="py-2.5 pl-4">
                <div v-if="reasonOf(l)" class="text-[13.5px] leading-snug break-words" :class="clampOf(l.id)" :data-clamp="l.id" :title="l.reason">{{ l.reason }}</div>
                <div v-if="l.note" class="text-[13.5px] leading-snug break-words" :class="[clampOf(l.id), reasonOf(l) ? 'mt-0.5 text-ink-2' : '']" :data-clamp="l.id" :title="l.note">{{ l.note }}</div>
                <button
                  v-if="clamped.has(l.id) || opened.has(l.id)"
                  type="button"
                  class="mt-1.5 rounded-full bg-raised px-3 py-1 text-[12.5px] leading-snug font-semibold text-ink-2 transition-colors hover:bg-hover hover:text-ink"
                  :aria-expanded="opened.has(l.id)"
                  @click="toggle(l.id)"
                >{{ opened.has(l.id) ? '收合' : '展開全文' }}</button>
              </td>
              <!-- 反悔這筆出貨：先跳出確認視窗，確認後數量加回庫存、這一列消失 -->
              <td class="py-2.5 pr-4 pl-2 text-center">
                <button
                  type="button"
                  class="act gap-1"
                  style="--tone: var(--color-slate)"
                  title="反悔這筆出貨：把數量加回庫存（會先確認）"
                  :disabled="project.readOnly"
                  @click="ui.askUndo(l.id)"
                >
                  <svg viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 5 4 9.5 8.5 14M4 9.5h10.5a5.5 5.5 0 0 1 0 11H10" /></svg>
                  反悔
                </button>
              </td>
            </tr>
          </tbody>
        </template>
        <tbody v-if="!filtered.length">
          <tr>
            <td colspan="6" class="py-10 text-center text-mute">
              <template v-if="shipped.length">沒有符合條件的出貨紀錄</template>
              <template v-else>
                還沒有任何出貨紀錄；到「出庫/損壞」出貨之後，會自動列在這裡
                <div class="mt-3"><button type="button" class="btn-ghost btn-sm" @click="ui.go('outbound')">前往出庫</button></div>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="px-6 py-3.5 text-right text-[13px] text-mute" style="box-shadow: inset 0 1px 0 var(--color-line)">
      <span v-if="undoneCount" class="float-left">另有 <span class="num">{{ fmtInt(undoneCount) }}</span> 筆出貨已反悔，不列在這裡（「歷史紀錄」看得到）</span>
      符合條件 <span class="num">{{ fmtInt(filtered.length) }}</span> 筆
      <span v-if="filtered.length > DISPLAY_LIMIT" class="text-mute">（畫面顯示最新 {{ DISPLAY_LIMIT }} 筆，上方合計與匯出 CSV 包含全部）</span>
    </div>
  </div>
</template>

<style scoped>
/* 每一天開頭的日期列：安靜的一條色帶，不跟著斑馬底色、滑鼠停留變色 */
.day-row td {
  background: color-mix(in oklab, var(--color-ink) 7%, var(--color-panel));
}
</style>
