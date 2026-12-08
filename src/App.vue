<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppSidebar from './components/AppSidebar.vue'
import TopBar from './components/TopBar.vue'
import ToastHost from './components/ToastHost.vue'
import IssuesDialog from './components/IssuesDialog.vue'
import UpdateDialog from './components/UpdateDialog.vue'
import UndoDialog from './components/UndoDialog.vue'
import DashboardView from './views/DashboardView.vue'
import InboundView from './views/InboundView.vue'
import OutboundView from './views/OutboundView.vue'
import InventoryView from './views/InventoryView.vue'
import ShipmentsView from './views/ShipmentsView.vue'
import LogsView from './views/LogsView.vue'
import { useProjectStore } from './stores/project'
import { useStockStore } from './stores/stock'
import { useUiStore } from './stores/ui'
import { useUpdateStore } from './stores/update'

const project = useProjectStore()
const stock = useStockStore()
const ui = useUiStore()
const update = useUpdateStore()

const views = {
  dashboard: DashboardView,
  inbound: InboundView,
  outbound: OutboundView,
  inventory: InventoryView,
  shipments: ShipmentsView,
  logs: LogsView,
}
const view = computed(() => views[ui.page] ?? DashboardView)

const showIssues = ref(false)

// 每次開啟專案後：有異常檔就跳出還原詢問；有補完中斷交易就提示
watch(
  () => [project.current, project.issues, project.recovered],
  () => {
    if (project.issues.length) showIssues.value = true
    if (project.recovered) {
      ui.ok('偵測到上次未完成的異動（可能因斷電中斷），已自動補完並保持庫存與歷史紀錄一致')
      project.recovered = false
    }
  },
)

/* ---- Ctrl+Z：返回上一步（這次開啟程式之後做的入庫、出貨、損壞、改變地點），先跳出確認視窗 ---- */
const NOT_TEXT = ['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file', 'color']
function onUndoKey(e) {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.isComposing || String(e.key).toLowerCase() !== 'z') return
  if (!project.ready || project.fatal) return
  // 有彈窗開著（包括反悔的確認視窗）：不處理，欄位裡的 Ctrl+Z 照常是復原打字
  if (document.querySelector('.modal-panel')) return
  // 游標在有字的輸入欄位裡：Ctrl+Z 是復原剛剛打的字，不搶；欄位是空的（例如剛出完貨）才當成返回上一步
  const el = document.activeElement
  const typing =
    el &&
    (el.isContentEditable ||
      ((el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !NOT_TEXT.includes(el.type))) && !el.readOnly && el.value !== ''))
  if (typing) return
  e.preventDefault()
  if (e.repeat) return
  if (project.readOnly) return ui.error('資料檔異常，目前為唯讀模式，無法返回上一步')
  const last = stock.lastUndoable
  if (!last) return ui.toast('沒有可以返回的操作（Ctrl+Z 只能返回這次開啟程式之後做的入庫、出貨、損壞與改變地點）', 'ok', 4200)
  ui.askUndo(last.id, 'key')
}
onMounted(() => window.addEventListener('keydown', onUndoKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onUndoKey))

onMounted(async () => {
  await project.init()
  // 開啟程式時檢查更新（等畫面出來再查，不影響開啟速度；查不到就算了），之後每隔幾小時再查一次。
  // 「自動更新」開著時，這一次檢查發現新版本會直接安裝並重新開啟。
  await update.loadInfo()
  if (!project.fatal) update.start()
})
</script>

<template>
  <div v-if="!project.ready" class="on-canvas flex h-full items-center justify-center text-mute">載入中…</div>

  <div v-else-if="project.fatal" class="flex h-full items-center justify-center p-10">
    <div class="panel max-w-xl p-8">
      <h1 class="text-xl font-bold text-signal">無法啟動</h1>
      <p class="mt-3 leading-relaxed whitespace-pre-line">{{ project.fatal }}</p>
    </div>
  </div>

  <div v-else class="flex h-full">
    <AppSidebar />
    <div class="flex min-w-0 flex-1 flex-col">
      <TopBar @show-issues="showIssues = true" />
      <main class="on-canvas min-h-0 flex-1 overflow-auto px-7 py-6">
        <component :is="view" :key="`${project.current}:${ui.page}`" />
      </main>
    </div>
  </div>

  <IssuesDialog v-if="showIssues && project.issues.length" @close="showIssues = false" />
  <UpdateDialog v-if="update.show && !(showIssues && project.issues.length)" />
  <UndoDialog v-if="ui.undoAsk" />
  <ToastHost />
</template>
