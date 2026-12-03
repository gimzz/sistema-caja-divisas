<script setup lang="ts">
import type {
  BanknoteInputDto,
  BanknoteSearchResultDto,
  CustomerDirectoryItemDto,
  PaymentMethod,
} from '~/types/database'

const route = useRoute()
const { formatUsd, formatVes, dateParamToDateTimeLocal, dateTimeLocalToIso } = useFormatters()

const [{ data: customersData, refresh: refreshCustomers }, { data: inHandNotesData, refresh: refreshInHand }] =
  await Promise.all([
    useFetch<{ items: CustomerDirectoryItemDto[] }>('/api/customers'),
    useFetch<{ items: BanknoteSearchResultDto[] }>('/api/banknotes/search', {
      query: { status: 'IN_HAND', limit: 200 },
    }),
  ])

type IncomeConcept = 'SALE' | 'CAPITAL_BASE' | 'OTHER_INCOME'

const initialMethod: PaymentMethod =
  route.query.method === 'VES_BANK'
    ? 'VES_BANK'
    : route.query.method === 'MIXED'
      ? 'MIXED'
      : 'USD_CASH'

const incomeConcept = ref<IncomeConcept>('SALE')
const transactionType = computed<'SALE' | 'INCOME'>(() =>
  incomeConcept.value === 'SALE' ? 'SALE' : 'INCOME',
)

const paymentMethod = ref<PaymentMethod>(initialMethod)
const amountUsd = ref<number>(0)
const amountVes = ref<number>(0)
const customerId = ref<string | null>(null)
const customerFullName = ref('')
const customerPhone = ref('')
const customerNotes = ref('')
const description = ref('')
const banknotes = ref<BanknoteInputDto[]>([])
const createdAtLocal = ref(
  dateParamToDateTimeLocal(typeof route.query.date === 'string' ? route.query.date : null),
)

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
  transactionType: 'SALE' | 'INCOME'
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

const customerRequired = computed(
  () => transactionType.value === 'SALE' || banknotes.value.length > 0,
)

const banknotesSum = computed(() =>
  banknotes.value.reduce((acc, item) => acc + item.denomination, 0),
)

watch(incomeConcept, (concept) => {
  errorMessage.value = null
  if (concept === 'CAPITAL_BASE' && !description.value.trim()) {
    description.value = 'Ingreso de capital / dinero base a caja o banco'
  } else if (concept === 'SALE' && description.value === 'Ingreso de capital / dinero base a caja o banco') {
    description.value = ''
  }
})

watch(banknotesSum, (sum) => {
  if (requiresUsdCash.value) {
    if (transactionType.value === 'SALE' || sum > amountUsd.value) {
      amountUsd.value = sum
    }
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
    if (transactionType.value === 'SALE') amountUsd.value = banknotesSum.value
  } else if (method === 'VES_BANK') {
    amountUsd.value = 0
    banknotes.value = []
  }
})

function fillOwnerAsOrigin() {
  const existingOwner = customersData.value?.items.find(
    (c) => c.fullName.toLowerCase() === 'propietario / caja',
  )
  if (existingOwner) {
    customerId.value = existingOwner.id
    customerFullName.value = ''
  } else {
    customerId.value = null
    customerFullName.value = 'Propietario / Caja'
  }
}

function resetForm() {
  amountUsd.value = 0
  amountVes.value = 0
  customerId.value = null
  customerFullName.value = ''
  customerPhone.value = ''
  customerNotes.value = ''
  description.value = incomeConcept.value === 'CAPITAL_BASE' ? 'Ingreso de capital / dinero base a caja o banco' : ''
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

  if (customerRequired.value && !customerId.value && !customerFullName.value.trim()) {
    errorMessage.value = 'Debes seleccionar un cliente/origen existente o ingresar un nombre.'
    return
  }

  if (requiresUsdCash.value && transactionType.value === 'SALE' && banknotes.value.length === 0) {
    errorMessage.value = 'Para ventas en USD efectivo debes agregar al menos un billete con su serial.'
    return
  }

  if (requiresUsdCash.value && (!Number.isFinite(amountUsd.value) || amountUsd.value <= 0)) {
    errorMessage.value = 'Ingresa un monto válido en USD mayor a 0.'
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
        transactionType: 'SALE' | 'INCOME'
        amountUsd: number
        amountVes: number
        changeUsd: number
        changeVes: number
        banknotesInserted: number
        changeBanknotesSpent: number
      }
    }>('/api/transactions', {
      method: 'POST',
      body: {
        transactionType: transactionType.value,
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
        createdAt: dateTimeLocalToIso(createdAtLocal.value),
      },
    })

    successResult.value = response.result
    resetForm()
    await Promise.all([refreshCustomers(), refreshInHand()])
  } catch (err: unknown) {
    errorMessage.value =
      (err as { data?: { message?: string }; message?: string })?.data?.message ||
      'Ocurrió un error al registrar el ingreso.'
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h1 class="text-2xl font-extrabold text-slate-900 dark:text-white">
          Registrar Ingreso
        </h1>
        <p class="text-sm text-slate-500 dark:text-slate-400">
          Centraliza toda entrada de dinero al negocio: ventas, capital base en caja/banco u otros ingresos en USD o Bs.D.
        </p>
      </div>
      <NuxtLink to="/" class="btn-secondary text-sm">Volver</NuxtLink>
    </div>

    <!-- Success confirmation -->
    <div
      v-if="successResult"
      class="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200"
    >
      <p class="text-base font-extrabold">
        {{ successResult.transactionType === 'SALE' ? 'Venta registrada con éxito' : 'Ingreso registrado con éxito' }}
      </p>
      <p class="mt-1 text-sm">
        <span v-if="successResult.amountUsd > 0">
          Ingreso USD: <strong>{{ formatUsd(successResult.amountUsd) }}</strong>
          <span v-if="successResult.banknotesInserted > 0">
            ({{ successResult.banknotesInserted }} billetes trazados)
          </span>.
        </span>
        <span v-if="successResult.amountVes > 0" class="ml-1">
          Ingreso Banco Bs.D: <strong>{{ formatVes(successResult.amountVes) }}</strong>.
        </span>
        <span v-if="successResult.changeUsd > 0 || successResult.changeVes > 0" class="mt-1 block">
          Vuelto entregado:
          <strong v-if="successResult.changeUsd > 0">{{ formatUsd(successResult.changeUsd) }}</strong>
          <strong v-if="successResult.changeVes > 0" class="ml-1">{{ formatVes(successResult.changeVes) }}</strong>
        </span>
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <NuxtLink to="/" class="btn-primary text-sm">Ir al Resumen</NuxtLink>
        <NuxtLink to="/calendar" class="btn-secondary text-sm">Ver en Calendario</NuxtLink>
        <button type="button" class="btn-secondary text-sm" @click="successResult = null">
          Registrar otro ingreso
        </button>
      </div>
    </div>

    <form class="space-y-5" @submit.prevent="handleSubmit">
      <!-- Concept + Custom Date + Payment Method -->
      <section class="card space-y-4">
        <div>
          <label class="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Concepto del ingreso
          </label>
          <div class="grid grid-cols-1 gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800 sm:grid-cols-3">
            <button
              type="button"
              class="min-h-[42px] rounded-lg px-3 py-2 text-xs font-bold transition sm:text-sm"
              :class="
                incomeConcept === 'SALE'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              "
              @click="incomeConcept = 'SALE'"
            >
              Venta
            </button>
            <button
              type="button"
              class="min-h-[42px] rounded-lg px-3 py-2 text-xs font-bold transition sm:text-sm"
              :class="
                incomeConcept === 'CAPITAL_BASE'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              "
              @click="incomeConcept = 'CAPITAL_BASE'"
            >
              Capital / Base
            </button>
            <button
              type="button"
              class="min-h-[42px] rounded-lg px-3 py-2 text-xs font-bold transition sm:text-sm"
              :class="
                incomeConcept === 'OTHER_INCOME'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 dark:text-slate-400'
              "
              @click="incomeConcept = 'OTHER_INCOME'"
            >
              Otro Ingreso
            </button>
          </div>
        </div>

        <div>
          <label class="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Fecha y hora del ingreso
          </label>
          <input v-model="createdAtLocal" type="datetime-local" required class="field-input py-2.5 sm:max-w-xs">
        </div>

        <div>
          <label class="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Moneda / Medio de ingreso
          </label>
          <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              class="min-h-[50px] rounded-xl border px-4 py-3 text-sm font-bold transition sm:text-base"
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
              class="min-h-[50px] rounded-xl border px-4 py-3 text-sm font-bold transition sm:text-base"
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
              class="min-h-[50px] rounded-xl border px-4 py-3 text-sm font-bold transition sm:text-base"
              :class="
                paymentMethod === 'MIXED'
                  ? 'border-slate-900 bg-slate-900 text-white shadow-sm dark:border-slate-200 dark:bg-slate-100 dark:text-slate-950'
                  : 'border-slate-300 bg-white text-slate-700 hover:border-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              "
              @click="paymentMethod = 'MIXED'"
            >
              Mixto (USD + Bs.D)
            </button>
          </div>
        </div>

        <!-- Amounts -->
        <div class="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
          <div v-if="requiresUsdCash">
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Total Efectivo USD ingresado *
            </label>
            <input
              v-model.number="amountUsd"
              type="number"
              step="0.01"
              min="0"
              inputmode="decimal"
              class="field-input bg-emerald-50/40 text-xl font-extrabold text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300"
            >
            <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {{
                transactionType === 'SALE'
                  ? 'Se sincroniza automáticamente al agregar los billetes abajo.'
                  : 'Ingresa el monto en USD y opcionalmente registra los seriales de los billetes.'
              }}
            </p>
          </div>

          <div v-if="requiresVesBank">
            <label class="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Monto ingresado en Banco (Bs.D) *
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

      <!-- Customer / Origin selector -->
      <div class="space-y-2">
        <div
          v-if="transactionType === 'INCOME'"
          class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-100/90 px-3.5 py-2 text-xs text-slate-600 dark:bg-slate-800/80 dark:text-slate-300"
        >
          <span>
            El cliente/origen es <strong>opcional</strong> para ingresos directos propios, pero <strong>obligatorio</strong> si registras seriales de billetes.
          </span>
          <button
            type="button"
            class="shrink-0 rounded-lg bg-white px-2.5 py-1 font-bold text-emerald-700 shadow-sm hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-400"
            @click="fillOwnerAsOrigin"
          >
            Usar: Propietario / Caja
          </button>
        </div>

        <CustomerQuickSelect
          :customers="customersData?.items ?? []"
          :customer-id="customerId"
          :full-name="customerFullName"
          :phone="customerPhone"
          :notes="customerNotes"
          entity-label="Cliente / Origen"
          :required="customerRequired"
          @update:customer-id="customerId = $event"
          @update:full-name="customerFullName = $event"
          @update:phone="customerPhone = $event"
          @update:notes="customerNotes = $event"
        />
      </div>

      <!-- Dynamic Banknotes input -->
      <BanknoteInputList
        v-if="requiresUsdCash"
        v-model="banknotes"
        :target-usd="amountUsd"
        :allow-partial-target="transactionType === 'INCOME'"
        :title="transactionType === 'SALE' ? 'Billetes USD recibidos (obligatorio)' : 'Billetes USD ingresados (opcional)'"
        :subtitle="
          transactionType === 'SALE'
            ? 'Selecciona denominación, escribe el serial y presiona Agregar.'
            : 'Registra los billetes con serial si deseas trazabilidad individual; el resto sumará al efectivo en caja.'
        "
      />

      <!-- Optional Change / Vuelto -->
      <section v-if="transactionType === 'SALE'" class="card space-y-3">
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
          Descripción / Concepto / Referencia bancaria (opcional)
        </label>
        <input
          v-model="description"
          type="text"
          maxlength="500"
          placeholder="Ej: Venta calzado talla 41, dinero base en banco, ingreso en efectivo..."
          class="field-input"
        >
      </section>

      <p
        v-if="errorMessage"
        class="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300"
      >
        {{ errorMessage }}
      </p>

      <button
        type="submit"
        class="btn-primary w-full py-4 text-base sm:text-lg"
        :disabled="isSubmitting"
      >
        {{
          isSubmitting
            ? 'Guardando...'
            : incomeConcept === 'SALE'
              ? 'Confirmar y Guardar Venta'
              : 'Confirmar y Guardar Ingreso'
        }}
      </button>
    </form>
  </div>
</template>
