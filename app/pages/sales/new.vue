<script setup lang="ts">
import type {
  BanknoteInputDto,
  BanknoteSearchResultDto,
  CustomerDirectoryItemDto,
  PaymentMethod,
} from '~/types/database'

const { formatUsd, formatVes } = useFormatters()

const [{ data: customersData, refresh: refreshCustomers }, { data: inHandNotesData, refresh: refreshInHand }] =
  await Promise.all([
    useFetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
    useFetch<{ items: BanknoteSearchResultDto[] }>('/api/banknotes/search', {
      query: { status: 'IN_HAND', limit: 200 },
    }),
  ])

const paymentMethod = ref<PaymentMethod>('USD_CASH')
const amountUsd = ref<number>(0)
const amountVes = ref<number>(0)
const customerId = ref<string | null>(null)
const customerFullName = ref('')
const customerPhone = ref('')
const customerNotes = ref('')
const description = ref('')
const banknotes = ref<BanknoteInputDto[]>([])

// Optional change / vuelto
const hasChange = ref(false)
const changeUsd = ref<number>(0)
const changeVes = ref<number>(0)
const changeBanknoteIds = ref<string[]>([])
const selectedChangeNotesTotal = ref<number>(0)

const isSubmitting = ref(false)
const errorMessage = ref<string | null>(null)
const successResult = ref<{
  transactionId: string
  amountUsd: number
  amountVes: number
  changeUsd: number
  changeVes: number
  banknotesInserted: number
  changeBanknotesSpent: number
} | null>(null)

const requiresUsdCash = computed(
  () => paymentMethod.value === 'USD_CASH' || paymentMethod.value === 'MIXED',
)
const requiresVesBank = computed(
  () => paymentMethod.value === 'VES_BANK' || paymentMethod.value === 'MIXED',
)

const banknotesSum = computed(() =>
  banknotes.value.reduce((acc, item) => acc + item.denomination, 0),
)

watch(banknotesSum, (sum) => {
  if (requiresUsdCash.value) {
    amountUsd.value = sum
  }
})

watch(selectedChangeNotesTotal, (total) => {
  if (hasChange.value && total > changeUsd.value) {
    changeUsd.value = total
  }
})

watch(hasChange, (enabled) => {
  if (!enabled) {
    changeUsd.value = 0
    changeVes.value = 0
    changeBanknoteIds.value = []
  }
})

watch(paymentMethod, (method) => {
  errorMessage.value = null
  if (method === 'USD_CASH') {
    amountVes.value = 0
    amountUsd.value = banknotesSum.value
  } else if (method === 'VES_BANK') {
    amountUsd.value = 0
    banknotes.value = []
  }
})

function resetForm() {
  amountUsd.value = 0
  amountVes.value = 0
  customerId.value = null
  customerFullName.value = ''
  customerPhone.value = ''
  customerNotes.value = ''
  description.value = ''
  banknotes.value = []
  hasChange.value = false
  changeUsd.value = 0
  changeVes.value = 0
  changeBanknoteIds.value = []
  errorMessage.value = null
}

async function handleSubmit() {
  errorMessage.value = null
  successResult.value = null

  if (!customerId.value && !customerFullName.value.trim()) {
    errorMessage.value = 'Debes seleccionar un cliente existente o ingresar el nombre del cliente.'
    return
  }

  if (requiresUsdCash.value && banknotes.value.length === 0) {
    errorMessage.value = 'Debes agregar al menos un billete USD con su serial.'
    return
  }

  if (requiresVesBank.value && (!Number.isFinite(amountVes.value) || amountVes.value <= 0)) {
    errorMessage.value = 'Ingresa un monto válido en Bs.D mayor a 0.'
    return
  }

  isSubmitting.value = true
  try {
    const response = await $fetch<{
      success: boolean
      result: {
        transactionId: string
        amountUsd: number
        amountVes: number
        changeUsd: number
        changeVes: number
        banknotesInserted: number
        changeBanknotesSpent: number
      }
    }>('/api/sales', {
      method: 'POST',
      body: {
        paymentMethod: paymentMethod.value,
        amountUsd: requiresUsdCash.value ? Number(amountUsd.value) : 0,
        amountVes: requiresVesBank.value ? Number(amountVes.value) : 0,
        changeUsd: hasChange.value ? Number(changeUsd.value || 0) : 0,
        changeVes: hasChange.value ? Number(changeVes.value || 0) : 0,
        changeBanknoteIds: hasChange.value ? changeBanknoteIds.value : [],
        customerId: customerId.value,
        customerFullName: customerFullName.value.trim() || null,
        customerPhone: customerPhone.value.trim() || null,
        customerNotes: customerNotes.value.trim() || null,
        description: description.value.trim() || null,
        banknotes: requiresUsdCash.value ? banknotes.value : [],
      },
    })

    successResult.value = response.result
    resetForm()
    await Promise.all([refreshCustomers(), refreshInHand()])
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'Ocurrió un error al registrar la venta.'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">Registrar Venta</h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Cobra en efectivo USD, pago móvil / transferencia Bs.D o pago mixto, con control de vuelto.
        </p>
      </div>
      <NuxtLink to="/" class="btn-secondary text-sm">Volver</NuxtLink>
    </div>

    <!-- Success confirmation -->
    <div
      v-if="successResult"
      class="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200"
    >
      <p class="text-base font-extrabold">Venta registrada con éxito</p>
      <p class="mt-1 text-sm">
        <span v-if="successResult.amountUsd > 0">
          Recibido USD: <strong>{{ formatUsd(successResult.amountUsd) }}</strong>
          ({{ successResult.banknotesInserted }} billetes trazados).
        </span>
        <span v-if="successResult.amountVes > 0" class="ml-1">
          Recibido Banco Bs.D: <strong>{{ formatVes(successResult.amountVes) }}</strong>.
        </span>
        <span v-if="successResult.changeUsd > 0 || successResult.changeVes > 0" class="block mt-1">
          Vuelto entregado:
          <strong v-if="successResult.changeUsd > 0">{{ formatUsd(successResult.changeUsd) }}</strong>
          <strong v-if="successResult.changeVes > 0" class="ml-1">{{ formatVes(successResult.changeVes) }}</strong>
        </span>
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <NuxtLink to="/" class="btn-primary text-sm">Ir al Resumen</NuxtLink>
        <button type="button" class="btn-secondary text-sm" @click="successResult = null">
          Registrar otra venta
        </button>
      </div>
    </div>

    <form class="space-y-5" @submit.prevent="handleSubmit">
      <!-- Payment method selector -->
      <section class="card space-y-3">
        <label class="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Método de pago
        </label>
        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            class="min-h-[52px] rounded-xl border px-4 py-3 text-sm font-bold transition sm:text-base"
            :class="
              paymentMethod === 'USD_CASH'
                ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm dark:border-emerald-400 dark:bg-emerald-500 dark:text-slate-950'
                : 'border-slate-300 bg-white text-slate-700 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            "
            @click="paymentMethod = 'USD_CASH'"
          >
            Efectivo USD
          </button>

          <button
            type="button"
            class="min-h-[52px] rounded-xl border px-4 py-3 text-sm font-bold transition sm:text-base"
            :class="
              paymentMethod === 'VES_BANK'
                ? 'border-blue-600 bg-blue-600 text-white shadow-sm dark:border-blue-400 dark:bg-blue-500 dark:text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            "
            @click="paymentMethod = 'VES_BANK'"
          >
            Banco Bs.D
          </button>

          <button
            type="button"
            class="min-h-[52px] rounded-xl border px-4 py-3 text-sm font-bold transition sm:text-base"
            :class="
              paymentMethod === 'MIXED'
                ? 'border-slate-900 bg-slate-900 text-white shadow-sm dark:border-slate-200 dark:bg-slate-100 dark:text-slate-950'
                : 'border-slate-300 bg-white text-slate-700 hover:border-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            "
            @click="paymentMethod = 'MIXED'"
          >
            Pago Mixto
          </button>
        </div>

        <!-- Amounts -->
        <div class="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2">
          <div v-if="requiresUsdCash">
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Total Efectivo USD recibido
            </label>
            <input
              v-model.number="amountUsd"
              type="number"
              step="1"
              min="0"
              inputmode="numeric"
              class="field-input bg-emerald-50/40 text-xl font-extrabold text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300"
            >
            <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Se sincroniza automáticamente al agregar los billetes abajo.
            </p>
          </div>

          <div v-if="requiresVesBank">
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Monto recibido en Banco (Bs.D) *
            </label>
            <input
              v-model.number="amountVes"
              type="number"
              step="0.01"
              min="0"
              inputmode="decimal"
              placeholder="Ej: 1500.00"
              class="field-input text-xl font-extrabold"
            >
          </div>
        </div>
      </section>

      <!-- Mandatory Customer selector / quick create -->
      <CustomerQuickSelect
        :customers="customersData?.items ?? []"
        :customer-id="customerId"
        :full-name="customerFullName"
        :phone="customerPhone"
        :notes="customerNotes"
        entity-label="Cliente"
        :required="true"
        @update:customer-id="customerId = $event"
        @update:full-name="customerFullName = $event"
        @update:phone="customerPhone = $event"
        @update:notes="customerNotes = $event"
      />

      <!-- Dynamic Banknotes input -->
      <BanknoteInputList
        v-if="requiresUsdCash"
        v-model="banknotes"
        :target-usd="amountUsd"
      />

      <!-- Optional Change / Vuelto -->
      <section class="card space-y-3">
        <label class="flex cursor-pointer items-center justify-between gap-3">
          <div>
            <p class="text-sm font-bold text-slate-900 dark:text-white">
              ¿Entregaste vuelto / cambio en esta venta?
            </p>
            <p class="text-xs text-slate-500 dark:text-slate-400">
              Descuenta automáticamente vuelto en efectivo USD o pago móvil Bs.D.
            </p>
          </div>
          <input
            v-model="hasChange"
            type="checkbox"
            class="h-5 w-5 shrink-0 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
          >
        </label>

        <div v-if="hasChange" class="space-y-4 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Vuelto entregado en USD (Efectivo)
              </label>
              <input
                v-model.number="changeUsd"
                type="number"
                step="0.01"
                min="0"
                inputmode="decimal"
                placeholder="Ej: 10.00"
                class="field-input font-bold"
              >
            </div>
            <div>
              <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                Vuelto entregado en Bs.D (Pago Móvil)
              </label>
              <input
                v-model.number="changeVes"
                type="number"
                step="0.01"
                min="0"
                inputmode="decimal"
                placeholder="Ej: 350.00"
                class="field-input font-bold"
              >
            </div>
          </div>

          <BanknotePickerList
            v-if="changeUsd > 0"
            v-model="changeBanknoteIds"
            :available-banknotes="inHandNotesData?.items ?? []"
            title="Billetes entregados como vuelto (opcional)"
            subtitle="Marca los billetes de tu caja que diste en el vuelto para pasarlos a estado Entregado."
            @update:selected-total="selectedChangeNotesTotal = $event"
          />
        </div>
      </section>

      <!-- Description -->
      <section class="card">
        <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
          Descripción / Producto / Referencia bancaria (opcional)
        </label>
        <input
          v-model="description"
          type="text"
          maxlength="500"
          placeholder="Ej: Calzado deportivo talla 41 - Ref Pago Móvil 839201"
          class="field-input"
        >
      </section>

      <!-- Error -->
      <p
        v-if="errorMessage"
        class="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
      >
        {{ errorMessage }}
      </p>

      <!-- Submit -->
      <button
        type="submit"
        class="btn-primary w-full py-4 text-base sm:text-lg"
        :disabled="isSubmitting"
      >
        {{ isSubmitting ? 'Guardando venta...' : 'Confirmar y Guardar Venta' }}
      </button>
    </form>
  </div>
</template>
