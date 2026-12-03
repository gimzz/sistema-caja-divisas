import type {
  CreditDetailDto,
  CreditInstallmentDto,
  CurrencyCode,
  PaymentMethod,
} from '~/types/database'

export type ActiveOperationModal =
  | 'income'
  | 'expense'
  | 'transfer'
  | 'credit'
  | 'creditPayment'
  | null
export type TransferDirection = 'VES_TO_USD' | 'USD_TO_VES'

export interface OperationModalPreset {
  date?: string
  method?: PaymentMethod
  direction?: TransferDirection
  currency?: CurrencyCode
  rate?: number
  credit?: CreditDetailDto
  installment?: CreditInstallmentDto | null
}

let toastTimer: ReturnType<typeof setTimeout> | null = null

export function useOperationModals() {
  const activeModal = useState<ActiveOperationModal>('ops:activeModal', () => null)
  const modalPreset = useState<OperationModalPreset>('ops:modalPreset', () => ({}))
  const dataVersion = useState<number>('ops:dataVersion', () => 0)
  const toastMessage = useState<string | null>('ops:toastMessage', () => null)

  function openIncomeModal(preset: OperationModalPreset = {}) {
    modalPreset.value = { ...preset }
    activeModal.value = 'income'
  }

  function openExpenseModal(preset: OperationModalPreset = {}) {
    modalPreset.value = { ...preset }
    activeModal.value = 'expense'
  }

  function openTransferModal(preset: OperationModalPreset = {}) {
    modalPreset.value = { ...preset }
    activeModal.value = 'transfer'
  }

  function openCreditModal(preset: OperationModalPreset = {}) {
    modalPreset.value = { ...preset }
    activeModal.value = 'credit'
  }

  function openCreditPaymentModal(
    credit: CreditDetailDto,
    installment: CreditInstallmentDto | null = null,
  ) {
    modalPreset.value = { credit, installment }
    activeModal.value = 'creditPayment'
  }

  function closeOperationModal() {
    activeModal.value = null
  }

  function showToast(message: string) {
    toastMessage.value = message
    if (toastTimer) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      toastMessage.value = null
    }, 3600)
  }

  function notifyDataMutated(message?: string) {
    dataVersion.value += 1
    if (message) {
      showToast(message)
    }
  }

  return {
    activeModal,
    modalPreset,
    dataVersion,
    toastMessage,
    openIncomeModal,
    openExpenseModal,
    openTransferModal,
    openCreditModal,
    openCreditPaymentModal,
    closeOperationModal,
    notifyDataMutated,
    showToast,
  }
}
