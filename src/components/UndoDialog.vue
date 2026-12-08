<script setup>
// 反悔（返回）的確認視窗：出貨列表每一列的「反悔」和 Ctrl+Z 都開這一個（ui.undoAsk = { id, via }）。
// 原本的紀錄不刪不改：數量加回去／扣回來，歷史紀錄多一筆「反悔」；出貨列表與各種合計不再計入。
import { computed, onMounted, ref, watch } from 'vue'
import ModalDialog from './ModalDialog.vue'
import ActionBadge from './ActionBadge.vue'
import { useStockStore } from '../stores/stock'
import { useProjectStore } from '../stores/project'
import { useUiStore } from '../stores/ui'
import { actionLabel, fmtInt, fmtTime, locLabel } from '../utils/format'

const stock = useStockStore()
const project = useProjectStore()
const ui = useUiStore()

const close = () => (ui.undoAsk = null)
const viaKey = computed(() => ui.undoAsk?.via === 'key')

/** 要反悔的那一筆紀錄；已經不在、或已經反悔過（例如同時從別的地方反悔了）就是 null */
const log = computed(() => {
  const id = ui.undoAsk?.id
  if (!id || stock.undoneIds.has(id)) return null
  return stock.logs.find((l) => l.id === id) ?? null
})
// 紀錄不見了就自己關掉
watch(log, (l) => !l && close(), { immediate: true })

const type = computed(() => log.value?.action_type ?? '')
const label = computed(() => actionLabel(type.value))
// 這個專案有沒有用存放地點：都沒用過就不提「未指定」
const showLoc = computed(() => stock.usesLocations)
const where = (loc) => `「${locLabel(loc)}」`

/** 移動地點：一出一入兩筆一起反悔 */
const pair = computed(() => (type.value === 'TRANSFER' && log.value ? stock.transferPair(log.value) : null))

/**
 * 反悔之後會怎樣：text 是說明；blocked 是不能反悔的原因（東西已經不夠扣回來）。
 * 數量的加減交給後端，這裡只是先算給使用者看。
 */
const plan = computed(() => {
  const l = log.value
  if (!l) return { text: '', blocked: '' }
  const q = Math.abs(l.delta)
  const now = stock.qty(l.product_id, l.location_id)
  const range = (a, b) => `${fmtInt(a)} → ${fmtInt(b)} 件`
  if (type.value === 'OUTBOUND' || type.value === 'DAMAGE') {
    return { text: `會把 ${fmtInt(q)} 件加回${showLoc.value ? where(l.location_id) : '庫存'}（${range(now, now + q)}）`, blocked: '' }
  }
  if (type.value === 'INBOUND') {
    if (now < q) {
      return { text: '', blocked: `${showLoc.value ? where(l.location_id) : '現在'}只剩 ${fmtInt(now)} 件，這次入庫的 ${fmtInt(q)} 件已經有一部分出掉了，沒辦法整筆扣回來` }
    }
    return { text: `會把這次入庫的 ${fmtInt(q)} 件扣回來（${showLoc.value ? where(l.location_id) : ''}${range(now, now - q)}）`, blocked: '' }
  }
  if (type.value === 'TRANSFER') {
    const p = pair.value
    if (!p) return { text: '', blocked: '找不到這次移動的另一筆紀錄，無法反悔' }
    if (String(p.out.reason).startsWith('移除存放地點')) {
      return { text: '', blocked: '移除存放地點時的移動不能反悔；要搬回去請到「出庫/損壞」選「改變地點」' }
    }
    const there = stock.qty(l.product_id, p.in.location_id)
    if (there < q) {
      return { text: '', blocked: `${where(p.in.location_id)}只剩 ${fmtInt(there)} 件，當初移過去的 ${fmtInt(q)} 件已經有一部分不在了，沒辦法搬回去` }
    }
    return { text: `會把 ${fmtInt(q)} 件從${where(p.in.location_id)}搬回${where(p.out.location_id)}`, blocked: '' }
  }
  return { text: '', blocked: '這種紀錄不能反悔' }
})

const busy = ref(false)
const canSubmit = computed(() => !!log.value && !plan.value.blocked && !busy.value && !project.readOnly)

async function submit() {
  const l = log.value
  if (!l || !canSubmit.value) return
  busy.value = true
  try {
    // 反悔成功後這一筆就不在「可以反悔的紀錄」裡了（log 變成 null），要用的資料先記下來
    const q = fmtInt(Math.abs(l.delta))
    const [kind, name, p] = [type.value, label.value, pair.value]
    const done =
      kind === 'INBOUND'
        ? `${q} 件已扣回`
        : kind === 'TRANSFER'
          ? `${q} 件已搬回${where(p.out.location_id)}`
          : `${q} 件已加回${showLoc.value ? where(l.location_id) : '庫存'}`
    await stock.undo(l.id)
    ui.ok(`已反悔${name}：${l.product_name} ${done}`)
    close()
  } catch (err) {
    ui.error(err)
  } finally {
    busy.value = false
  }
}

// 一打開焦點就在確認鈕上：Ctrl+Z 之後按 Enter 就完成，Esc 取消
const okBtn = ref(null)
onMounted(() => okBtn.value?.focus())
</script>

<template>
  <ModalDialog v-if="log" :title="viaKey ? `返回上一步：${label}` : `反悔這筆${label}`" :subtitle="log.product_name" tone="safety" @close="close">
    <template #icon>
      <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 5 4 9.5 8.5 14M4 9.5h10.5a5.5 5.5 0 0 1 0 11H10" /></svg>
    </template>

    <div class="space-y-4">
      <!-- 要反悔的是哪一筆 -->
      <div class="tone-card">
        <div class="flex items-center gap-3">
          <ActionBadge :type="type" />
          <span class="num text-[13px] text-ink-2">{{ fmtTime(log.timestamp) }}</span>
        </div>
        <p class="mt-2.5 text-[16px] leading-snug font-semibold break-words">{{ log.product_name }}</p>
        <p class="mt-1 text-[14.5px] text-ink-2">
          <span class="num text-[18px] font-semibold text-ink">{{ fmtInt(Math.abs(log.delta)) }}</span> 件
          <template v-if="pair">・{{ locLabel(pair.out.location_id) }} → {{ locLabel(pair.in.location_id) }}</template>
          <template v-else-if="showLoc">・{{ locLabel(log.location_id) }}</template>
        </p>
        <p v-if="log.note" class="mt-1 text-[13px] break-words text-mute">備註：{{ log.note }}</p>
      </div>

      <p v-if="plan.blocked" class="pl-1 text-[14px] leading-relaxed font-semibold text-signal" role="alert">{{ plan.blocked }}</p>
      <p v-else class="pl-1 text-[15px] leading-relaxed font-semibold">{{ plan.text }}</p>

      <p class="pl-1 text-[12.5px] leading-relaxed text-mute">
        歷史紀錄會保留原本那一筆，並多記一筆「反悔」；{{ type === 'OUTBOUND' ? '出貨列表和' : '' }}各種合計不再計入這一筆。
      </p>
      <p v-if="project.readOnly" class="pl-1 text-[13px] font-semibold text-signal" role="alert">資料檔異常，目前為唯讀模式，無法反悔</p>
    </div>

    <template #footer>
      <button type="button" class="btn-ghost" :disabled="busy" @click="close">取消</button>
      <button ref="okBtn" type="button" class="btn-primary" :disabled="!canSubmit" @click="submit">
        {{ busy ? '處理中…' : viaKey ? '返回這一步' : '確認反悔' }}
      </button>
    </template>
  </ModalDialog>
</template>
