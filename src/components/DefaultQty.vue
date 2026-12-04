<script setup>
// 品項的「預設數量」：選到這個品項時自動帶入數量欄的數字。
// 第一次入庫時會自動記下那次的數量（products.json 的 first_qty），之後可以在這裡改。
import { computed, nextTick, ref, watch } from 'vue'
import { useProductStore } from '../stores/products'
import { useProjectStore } from '../stores/project'
import { useUiStore } from '../stores/ui'
import { fmtInt, parseQty } from '../utils/format'

const props = defineProps({
  productId: { type: String, required: true },
})
// changed(n)：預設數量改好了，n 是新的數字
const emit = defineEmits(['changed'])

const products = useProductStore()
const project = useProjectStore()
const ui = useUiStore()

const product = computed(() => products.get(props.productId))
const current = computed(() => (product.value?.first_qty > 0 ? product.value.first_qty : 0))

const editing = ref(false)
const draft = ref('')
const busy = ref(false)
const inputEl = ref(null)
const parsed = computed(() => parseQty(draft.value))

// 換了品項就收起來，不會把上一個品項打到一半的數字存到這個品項
watch(
  () => props.productId,
  () => (editing.value = false),
)

async function start() {
  if (project.readOnly) return ui.error('資料檔異常，目前為唯讀模式')
  draft.value = current.value ? String(current.value) : ''
  editing.value = true
  await nextTick()
  inputEl.value?.focus()
  inputEl.value?.select()
}

function cancel() {
  editing.value = false
}

async function save() {
  const n = parsed.value
  if (!n || busy.value) return
  if (n === current.value) return cancel()
  busy.value = true
  try {
    await products.setDefaultQty(props.productId, n)
    editing.value = false
    ui.ok(`「${product.value?.name ?? ''}」的預設數量已改成 ${fmtInt(n)} 件`)
    emit('changed', n)
  } catch (err) {
    ui.error(err)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div v-if="product" class="text-[12.5px] text-mute">
    <div v-if="!editing" class="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span v-if="current" title="選到這個品項時自動帶入的數量（第一次入庫時記下的，可以更改）">
        預設數量 <span class="num text-[14px] font-semibold text-ink-2">{{ fmtInt(current) }}</span> 件
      </span>
      <span v-else>還沒有預設數量</span>
      <button type="button" class="act px-2 py-0.5 text-[12.5px]" title="更改這個品項自動帶入的數量" @click="start">
        {{ current ? '更改' : '設定' }}
      </button>
    </div>
    <div v-else>
      <div class="flex items-center gap-1.5">
        <span class="shrink-0">預設數量</span>
        <!-- Enter 儲存、Esc 取消：都不往外傳（不會送出外面的表單，也不會關掉彈窗） -->
        <input
          ref="inputEl"
          v-model="draft"
          class="field num h-8 w-0 min-w-16 flex-1 rounded-full px-3 py-1 text-[14px]"
          inputmode="numeric"
          aria-label="預設數量"
          @keydown.enter.prevent.stop="save"
          @keydown.esc.prevent.stop="cancel"
        />
        <button type="button" class="act shrink-0 px-2.5 py-1 text-[12.5px]" :disabled="!parsed || busy" :class="!parsed || busy ? 'opacity-45' : ''" @click="save">儲存</button>
        <button type="button" class="shrink-0 rounded-full px-2 py-1 text-[12.5px] font-semibold text-mute hover:bg-hover hover:text-ink" @click="cancel">取消</button>
      </div>
      <p v-if="draft.trim() && !parsed" class="mt-1 text-signal">請輸入大於 0 的整數</p>
    </div>
  </div>
</template>
