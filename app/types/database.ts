export type CurrencyCode = 'EUR' | 'USDT'

export type TransactionType =
  | 'SALE'
  | 'INCOME'
  | 'USD_PURCHASE'
  | 'USD_SALE'
  | 'EXPENSE'
  | 'CASH_OUT'

export type PaymentMethod = 'USD_CASH' | 'VES_BANK' | 'MIXED'

export type BanknoteDenomination = 1 | 2 | 5 | 10 | 20 | 50 | 100

export type BanknoteStatus = 'IN_HAND' | 'SPENT' | 'COUNTERFEIT'

export const ALLOWED_DENOMINATIONS: readonly BanknoteDenomination[] = [
  1, 2, 5, 10, 20, 50, 100,
] as const

export type CustomerRow = {
  id: string
  full_name: string
  phone: string | null
  notes: string | null
  created_at: string
}

export type ExchangeRateRow = {
  id: string
  currency_code: CurrencyCode
  rate_value: number | string
  recorded_at: string
}

export type TransactionRow = {
  id: string
  customer_id: string | null
  transaction_type: TransactionType
  payment_method: PaymentMethod
  amount_usd: number | string
  amount_ves: number | string
  change_usd: number | string
  change_ves: number | string
  applied_rate_id: string | null
  description: string | null
  category_name: string | null
  created_at: string
}

export type CategoryKind = 'INCOME' | 'EXPENSE'

export type CategoryRow = {
  id: string
  kind: CategoryKind
  name: string
  is_system: boolean
  created_at: string
}

export type CreditCurrency = 'USD' | 'VES'
export type CreditPaymentPlan = 'SINGLE' | 'INSTALLMENTS'
export type CreditRateSource = 'USDT' | 'EUR' | 'CUSTOM'
export type CreditStatus = 'OPEN' | 'PARTIAL' | 'PAID' | 'CANCELLED'
export type InstallmentStatus = 'PENDING' | 'PARTIAL' | 'PAID'

export type CreditRow = {
  id: string
  customer_id: string
  currency: CreditCurrency
  principal_amount: number | string
  paid_amount: number | string
  reference_currency_code: CreditRateSource
  initial_rate: number | string
  payment_plan: CreditPaymentPlan
  installment_count: number
  frequency_days: number
  issued_at: string
  first_due_date: string
  reason: string
  notes: string | null
  status: CreditStatus
  created_at: string
  updated_at: string
}

export type CreditInstallmentRow = {
  id: string
  credit_id: string
  installment_number: number
  due_date: string
  expected_amount: number | string
  paid_amount: number | string
  status: InstallmentStatus
  paid_at: string | null
  applied_rate: number | string | null
}

export type CreditPaymentRow = {
  id: string
  credit_id: string
  installment_id: string | null
  transaction_id: string | null
  payment_method: 'USD_CASH' | 'VES_BANK'
  amount_credit_currency: number | string
  amount_usd: number | string
  amount_ves: number | string
  applied_rate: number | string
  rate_source: CreditRateSource
  notes: string | null
  paid_at: string
  created_at: string
}

export type BanknoteRow = {
  id: string
  transaction_id: string
  spent_transaction_id: string | null
  customer_id: string
  serial_number: string
  denomination: BanknoteDenomination
  status: BanknoteStatus
  received_at: string
  updated_at: string
}

export type DenominationBreakdown = Record<'1' | '2' | '5' | '10' | '20' | '50' | '100', number>

export type AccountSummaryViewRow = {
  usd_cash_balance: number | string
  tracked_usd_cash_balance: number | string
  untracked_usd_cash_balance: number | string
  total_banknotes_in_hand: number
  counterfeit_banknotes_count: number
  denomination_breakdown: DenominationBreakdown
  bank_balance_ves: number | string
  latest_eur_rate_id: string | null
  latest_eur_rate: number | string | null
  latest_eur_recorded_at: string | null
  latest_usdt_rate_id: string | null
  latest_usdt_rate: number | string | null
  latest_usdt_recorded_at: string | null
}

// ============================================================================
// Application DTOs (camelCase for TypeScript / API responses)
// ============================================================================

export interface BanknoteInputDto {
  serialNumber: string
  denomination: BanknoteDenomination
}

export interface CreateSaleDto {
  transactionType?: 'SALE' | 'INCOME'
  paymentMethod: PaymentMethod
  amountUsd: number
  amountVes: number
  changeUsd?: number
  changeVes?: number
  changeBanknoteIds?: string[]
  customerId?: string | null
  customerFullName?: string | null
  customerPhone?: string | null
  customerNotes?: string | null
  appliedRateId?: string | null
  description?: string | null
  banknotes: BanknoteInputDto[]
  createdAt?: string | null
}

export interface CreateUsdPurchaseDto {
  amountVes: number
  amountUsd: number
  appliedRateId?: string | null
  currencyCode?: CurrencyCode | null
  rateValue?: number | null
  customerId?: string | null
  supplierFullName?: string | null
  supplierPhone?: string | null
  supplierNotes?: string | null
  description?: string | null
  banknotes: BanknoteInputDto[]
  allowNegativeBalance?: boolean
  createdAt?: string | null
}

export interface CreateCashOutDto {
  transactionType: 'CASH_OUT' | 'EXPENSE'
  paymentMethod: PaymentMethod
  amountUsd: number
  amountVes: number
  customerId?: string | null
  counterpartyFullName?: string | null
  description: string
  spentBanknoteIds?: string[]
  changeUsd?: number
  changeBanknotes?: BanknoteInputDto[]
  allowNegativeBalance?: boolean
  createdAt?: string | null
}

export interface UpdateTransactionDto {
  transactionType: TransactionType
  paymentMethod: PaymentMethod
  amountUsd: number
  amountVes: number
  changeUsd: number
  changeVes: number
  appliedRateId: string | null
  customerId: string | null
  description: string | null
  categoryName?: string | null
  createdAt: string
}

export interface UpdateBanknoteDto {
  serialNumber: string
  denomination: BanknoteDenomination
  customerId: string
  status: BanknoteStatus
  receivedAt?: string
}

export interface CreateExchangeRateDto {
  currencyCode: CurrencyCode
  rateValue: number
  recordedAt?: string | null
}

export interface BanknotePendingState {
  hasPending: boolean
  pendingDenomination: BanknoteDenomination
  pendingSerial: string
}

export interface FlushBanknoteResult {
  ok: boolean
  notes: BanknoteInputDto[]
  error?: string
}

export interface UpdateExchangeRateDto {
  currencyCode: CurrencyCode
  rateValue: number
  recordedAt?: string | null
}

export interface UpdateBanknoteStatusDto {
  status: BanknoteStatus
}

export interface CreateCustomerDto {
  fullName: string
  phone?: string | null
  notes?: string | null
}

export interface UpdateCustomerDto {
  fullName: string
  phone?: string | null
  notes?: string | null
}

export interface AppliedRateSummaryDto {
  id: string
  currencyCode: CurrencyCode
  rateValue: number
}

export interface TransactionBanknoteBadgeDto {
  id: string
  serialNumber: string
  denomination: BanknoteDenomination
  status: BanknoteStatus
}

export interface TransactionDetailDto {
  id: string
  transactionType: TransactionType
  paymentMethod: PaymentMethod
  amountUsd: number
  amountVes: number
  changeUsd: number
  changeVes: number
  description: string | null
  categoryName?: string | null
  createdAt: string
  customerId: string | null
  customerName: string | null
  appliedRateId: string | null
  appliedRate: AppliedRateSummaryDto | null
  banknotes?: TransactionBanknoteBadgeDto[]
}

export interface PaginatedTransactionsResponse {
  items: TransactionDetailDto[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export type RecentTransactionDto = TransactionDetailDto

export interface RateSnapshotDto {
  id: string
  rateValue: number
  recordedAt: string
}

export interface ExchangeRateHistoryItemDto {
  id: string
  currencyCode: CurrencyCode
  rateValue: number
  recordedAt: string
}

export interface DashboardSummaryResponse {
  usdCashBalance: number
  trackedUsdCashBalance: number
  untrackedUsdCashBalance: number
  totalBanknotesInHand: number
  counterfeitBanknotesCount: number
  denominationBreakdown: DenominationBreakdown
  bankBalanceVes: number
  latestRates: {
    EUR: RateSnapshotDto | null
    USDT: RateSnapshotDto | null
  }
  recentTransactions: RecentTransactionDto[]
}

export interface SyncedCurrencyRateDto {
  id: string | null
  currencyCode: CurrencyCode
  rateValue: number | null
  recordedAt: string | null
  source: string
  syncedFromLive: boolean
  fallbackUsed: boolean
  warning: string | null
}

export interface ExchangeRateSyncResponse {
  syncedAt: string
  rates: {
    EUR: SyncedCurrencyRateDto
    USDT: SyncedCurrencyRateDto
  }
}

export interface BanknoteSearchResultDto {
  id: string
  serialNumber: string
  denomination: BanknoteDenomination
  status: BanknoteStatus
  receivedAt: string
  updatedAt: string
  customer: {
    id: string
    fullName: string
    phone: string | null
  }
  transaction: {
    id: string
    transactionType: TransactionType
    paymentMethod: PaymentMethod
    amountUsd: number
    amountVes: number
    description: string | null
    createdAt: string
  }
}

export interface CustomerBanknoteHistoryItem {
  id: string
  serialNumber: string
  denomination: BanknoteDenomination
  status: BanknoteStatus
  receivedAt: string
  transactionId: string
  transactionType: TransactionType | null
}

export interface CustomerDirectoryItemDto {
  id: string
  fullName: string
  phone: string | null
  notes: string | null
  createdAt: string
  totalBanknotesDelivered: number
  totalUsdDelivered: number
  counterfeitCount: number
  banknotes: CustomerBanknoteHistoryItem[]
}

export interface CategoryDto {
  id: string
  kind: CategoryKind
  name: string
  isSystem: boolean
}

export interface ExchangeRateGapDto {
  fromRate: number
  toRate: number
  diffBs: number
  percentChange: number
  usdImpact: number
  label: string
}

export interface CreditInstallmentDto {
  id: string
  creditId: string
  installmentNumber: number
  dueDate: string
  expectedAmount: number
  paidAmount: number
  remainingAmount: number
  status: InstallmentStatus
  isOverdue: boolean
  paidAt: string | null
  appliedRate: number | null
}

export interface CreditPaymentDto {
  id: string
  creditId: string
  installmentId: string | null
  transactionId: string | null
  paymentMethod: 'USD_CASH' | 'VES_BANK'
  amountCreditCurrency: number
  amountUsd: number
  amountVes: number
  appliedRate: number
  rateSource: CreditRateSource
  notes: string | null
  paidAt: string
  gapVsInitial: ExchangeRateGapDto | null
  gapVsPreviousPayment: ExchangeRateGapDto | null
}

export interface CreditDetailDto {
  id: string
  customerId: string
  customerName: string
  customerPhone: string | null
  currency: CreditCurrency
  principalAmount: number
  paidAmount: number
  remainingAmount: number
  referenceCurrencyCode: CreditRateSource
  initialRate: number
  currentReferenceRate: number | null
  paymentPlan: CreditPaymentPlan
  installmentCount: number
  paidInstallmentsCount: number
  pendingInstallmentsCount: number
  overdueInstallmentsCount: number
  frequencyDays: number
  issuedAt: string
  firstDueDate: string
  nextDueDate: string | null
  reason: string
  notes: string | null
  status: CreditStatus
  isOverdue: boolean
  gapVsCurrentRate: ExchangeRateGapDto | null
  installments: CreditInstallmentDto[]
  payments: CreditPaymentDto[]
}

export type SmartAlertSeverity = 'warning' | 'danger' | 'info'
export type SmartAlertType = 'BUY_USD_TODAY' | 'DAYS_WITHOUT_USD_PURCHASE' | 'RATE_DEVALUATION'

export interface SmartAlertItemDto {
  id: string
  type: SmartAlertType
  severity: SmartAlertSeverity
  title: string
  message: string
  metricLabel?: string
  actionLabel?: string
  actionModal?: 'transfer' | 'credits'
}

export interface SmartAlertsResponse {
  generatedAt: string
  latestUsdtRate: number | null
  latestEurRate: number | null
  bankBalanceVes: number
  alerts: SmartAlertItemDto[]
}

export interface CreditsListResponse {
  items: CreditDetailDto[]
  summary: {
    activeDebtorsCount: number
    openCreditsCount: number
    overdueCreditsCount: number
    totalRemainingUsd: number
    totalRemainingVes: number
    totalRemainingUsdEquivalent: number
    latestReferenceRate: number | null
  }
  alerts: SmartAlertItemDto[]
}

// ============================================================================
// Supabase Generated-Style Database Map (Strict typing for serverSupabaseClient)
// ============================================================================

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: '12'
  }
  public: {
    Tables: {
      customers: {
        Row: CustomerRow
        Insert: {
          id?: string
          full_name: string
          phone?: string | null
          notes?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          full_name?: string
          phone?: string | null
          notes?: string | null
          created_at?: string
        }
        Relationships: []
      }
      exchange_rates: {
        Row: ExchangeRateRow
        Insert: {
          id?: string
          currency_code: CurrencyCode
          rate_value: number | string
          recorded_at?: string
        }
        Update: {
          id?: string
          currency_code?: CurrencyCode
          rate_value?: number | string
          recorded_at?: string
        }
        Relationships: []
      }
      transactions: {
        Row: TransactionRow
        Insert: {
          id?: string
          customer_id?: string | null
          transaction_type: TransactionType
          payment_method: PaymentMethod
          amount_usd?: number | string
          amount_ves?: number | string
          change_usd?: number | string
          change_ves?: number | string
          applied_rate_id?: string | null
          description?: string | null
          category_name?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          customer_id?: string | null
          transaction_type?: TransactionType
          payment_method?: PaymentMethod
          amount_usd?: number | string
          amount_ves?: number | string
          change_usd?: number | string
          change_ves?: number | string
          applied_rate_id?: string | null
          description?: string | null
          category_name?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'transactions_customer_id_fkey'
            columns: ['customer_id']
            isOneToOne: false
            referencedRelation: 'customers'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'transactions_applied_rate_id_fkey'
            columns: ['applied_rate_id']
            isOneToOne: false
            referencedRelation: 'exchange_rates'
            referencedColumns: ['id']
          },
        ]
      }
      banknotes: {
        Row: BanknoteRow
        Insert: {
          id?: string
          transaction_id: string
          spent_transaction_id?: string | null
          customer_id: string
          serial_number: string
          denomination: BanknoteDenomination
          status?: BanknoteStatus
          received_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          transaction_id?: string
          spent_transaction_id?: string | null
          customer_id?: string
          serial_number?: string
          denomination?: BanknoteDenomination
          status?: BanknoteStatus
          received_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'banknotes_transaction_id_fkey'
            columns: ['transaction_id']
            isOneToOne: false
            referencedRelation: 'transactions'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'banknotes_spent_transaction_id_fkey'
            columns: ['spent_transaction_id']
            isOneToOne: false
            referencedRelation: 'transactions'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'banknotes_customer_id_fkey'
            columns: ['customer_id']
            isOneToOne: false
            referencedRelation: 'customers'
            referencedColumns: ['id']
          },
        ]
      }
      categories: {
        Row: CategoryRow
        Insert: {
          id?: string
          kind: CategoryKind
          name: string
          is_system?: boolean
          created_at?: string
        }
        Update: {
          id?: string
          kind?: CategoryKind
          name?: string
          is_system?: boolean
          created_at?: string
        }
        Relationships: []
      }
      credits: {
        Row: CreditRow
        Insert: {
          id?: string
          customer_id: string
          currency: CreditCurrency
          principal_amount: number | string
          paid_amount?: number | string
          reference_currency_code?: CreditRateSource
          initial_rate: number | string
          payment_plan?: CreditPaymentPlan
          installment_count?: number
          frequency_days?: number
          issued_at?: string
          first_due_date?: string
          reason: string
          notes?: string | null
          status?: CreditStatus
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          customer_id?: string
          currency?: CreditCurrency
          principal_amount?: number | string
          paid_amount?: number | string
          reference_currency_code?: CreditRateSource
          initial_rate?: number | string
          payment_plan?: CreditPaymentPlan
          installment_count?: number
          frequency_days?: number
          issued_at?: string
          first_due_date?: string
          reason?: string
          notes?: string | null
          status?: CreditStatus
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      credit_installments: {
        Row: CreditInstallmentRow
        Insert: {
          id?: string
          credit_id: string
          installment_number: number
          due_date: string
          expected_amount: number | string
          paid_amount?: number | string
          status?: InstallmentStatus
          paid_at?: string | null
          applied_rate?: number | string | null
        }
        Update: {
          id?: string
          credit_id?: string
          installment_number?: number
          due_date?: string
          expected_amount?: number | string
          paid_amount?: number | string
          status?: InstallmentStatus
          paid_at?: string | null
          applied_rate?: number | string | null
        }
        Relationships: []
      }
      credit_payments: {
        Row: CreditPaymentRow
        Insert: {
          id?: string
          credit_id: string
          installment_id?: string | null
          transaction_id?: string | null
          payment_method: 'USD_CASH' | 'VES_BANK'
          amount_credit_currency: number | string
          amount_usd?: number | string
          amount_ves?: number | string
          applied_rate: number | string
          rate_source?: CreditRateSource
          notes?: string | null
          paid_at?: string
          created_at?: string
        }
        Update: {
          id?: string
          credit_id?: string
          installment_id?: string | null
          transaction_id?: string | null
          payment_method?: 'USD_CASH' | 'VES_BANK'
          amount_credit_currency?: number | string
          amount_usd?: number | string
          amount_ves?: number | string
          applied_rate?: number | string
          rate_source?: CreditRateSource
          notes?: string | null
          paid_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      vw_account_summary: {
        Row: AccountSummaryViewRow
        Relationships: []
      }
    }
    Functions: {
      sp_register_sale: {
        Args: {
          p_payment_method: PaymentMethod
          p_amount_usd?: number
          p_amount_ves?: number
          p_customer_id?: string | null
          p_customer_full_name?: string | null
          p_customer_phone?: string | null
          p_customer_notes?: string | null
          p_applied_rate_id?: string | null
          p_description?: string | null
          p_banknotes?: Array<{ serial_number: string; denomination: BanknoteDenomination }>
          p_change_usd?: number
          p_change_ves?: number
          p_change_banknote_ids?: string[]
          p_transaction_type?: 'SALE' | 'INCOME'
          p_created_at?: string | null
          p_category_name?: string | null
        }
        Returns: {
          transaction_id: string
          transaction_type: 'SALE' | 'INCOME'
          customer_id: string | null
          payment_method: PaymentMethod
          amount_usd: number
          amount_ves: number
          change_usd: number
          change_ves: number
          banknotes_inserted: number
          change_banknotes_spent: number
          created_at: string
        }
      }
      sp_register_usd_purchase: {
        Args: {
          p_amount_ves: number
          p_amount_usd: number
          p_applied_rate_id?: string | null
          p_currency_code?: CurrencyCode | null
          p_rate_value?: number | null
          p_customer_id?: string | null
          p_supplier_full_name?: string | null
          p_supplier_phone?: string | null
          p_supplier_notes?: string | null
          p_description?: string | null
          p_banknotes?: Array<{ serial_number: string; denomination: BanknoteDenomination }>
          p_allow_negative_balance?: boolean
          p_created_at?: string | null
          p_change_usd?: number
          p_change_ves?: number
          p_change_banknote_ids?: string[]
        }
        Returns: {
          transaction_id: string
          customer_id: string
          applied_rate_id: string | null
          amount_ves: number
          amount_usd: number
          change_usd: number
          change_ves: number
          banknotes_inserted: number
          change_banknotes_spent: number
          new_bank_balance_ves: number
          created_at: string
        }
      }
      sp_register_usd_sale: {
        Args: {
          p_amount_usd: number
          p_amount_ves: number
          p_applied_rate_id?: string | null
          p_currency_code?: CurrencyCode | null
          p_rate_value?: number | null
          p_customer_id?: string | null
          p_counterparty_full_name?: string | null
          p_counterparty_phone?: string | null
          p_counterparty_notes?: string | null
          p_description?: string | null
          p_spent_banknote_ids?: string[]
          p_change_usd?: number
          p_change_ves?: number
          p_change_banknotes?: Array<{ serial_number: string; denomination: BanknoteDenomination }>
          p_allow_negative_balance?: boolean
          p_created_at?: string | null
        }
        Returns: {
          transaction_id: string
          customer_id: string | null
          applied_rate_id: string | null
          amount_usd: number
          amount_ves: number
          change_usd: number
          change_ves: number
          banknotes_marked_spent: number
          change_banknotes_inserted: number
          new_usd_cash_balance: number
          new_bank_balance_ves: number
          created_at: string
        }
      }
      sp_register_cash_out: {
        Args: {
          p_transaction_type?: 'CASH_OUT' | 'EXPENSE'
          p_payment_method?: PaymentMethod
          p_amount_usd?: number
          p_amount_ves?: number
          p_customer_id?: string | null
          p_description?: string | null
          p_spent_banknote_ids?: string[]
          p_allow_negative_balance?: boolean
          p_created_at?: string | null
          p_change_usd?: number
          p_change_banknotes?: Array<{ serial_number: string; denomination: number }>
          p_counterparty_full_name?: string | null
          p_category_name?: string | null
        }
        Returns: {
          transaction_id: string
          transaction_type: 'CASH_OUT' | 'EXPENSE'
          payment_method: PaymentMethod
          amount_usd: number
          amount_ves: number
          change_usd: number
          banknotes_marked_spent: number
          change_banknotes_inserted: number
          new_usd_cash_balance: number
          new_bank_balance_ves: number
          created_at: string
        }
      }
      sp_update_transaction: {
        Args: {
          p_transaction_id: string
          p_transaction_type: TransactionType
          p_payment_method: PaymentMethod
          p_amount_usd: number
          p_amount_ves: number
          p_change_usd?: number
          p_change_ves?: number
          p_applied_rate_id?: string | null
          p_customer_id?: string | null
          p_description?: string | null
          p_created_at?: string | null
        }
        Returns: {
          transaction_id: string
          transaction_type: TransactionType
          payment_method: PaymentMethod
          amount_usd: number
          amount_ves: number
          change_usd: number
          change_ves: number
          applied_rate_id: string | null
          customer_id: string | null
          description: string | null
          created_at: string
        }
      }
      sp_delete_transaction: {
        Args: {
          p_transaction_id: string
        }
        Returns: {
          deleted: boolean
          transaction_id: string
          restored_spent_banknotes: number
        }
      }
      sp_update_banknote: {
        Args: {
          p_banknote_id: string
          p_serial_number: string
          p_denomination: BanknoteDenomination
          p_customer_id: string
          p_status: BanknoteStatus
          p_received_at?: string | null
        }
        Returns: {
          id: string
          serial_number: string
          denomination: BanknoteDenomination
          customer_id: string
          status: BanknoteStatus
          received_at: string
        }
      }
      sp_delete_banknote: {
        Args: {
          p_banknote_id: string
        }
        Returns: {
          deleted: boolean
          id: string
          serial_number: string
          denomination: BanknoteDenomination
          parent_transaction_deleted: boolean
        }
      }
      sp_create_credit: {
        Args: {
          p_currency: CreditCurrency
          p_principal_amount: number
          p_initial_rate: number
          p_reference_currency_code?: CreditRateSource
          p_payment_plan?: CreditPaymentPlan
          p_installment_count?: number
          p_frequency_days?: number
          p_issued_at?: string | null
          p_first_due_date?: string | null
          p_customer_id?: string | null
          p_customer_full_name?: string | null
          p_customer_phone?: string | null
          p_reason?: string | null
          p_notes?: string | null
        }
        Returns: {
          credit_id: string
          customer_id: string
          currency: CreditCurrency
          principal_amount: number
          installment_count: number
          initial_rate: number
          first_due_date: string
          issued_at: string
        }
      }
      sp_register_credit_payment: {
        Args: {
          p_credit_id: string
          p_payment_method: 'USD_CASH' | 'VES_BANK'
          p_amount_credit_currency: number
          p_applied_rate: number
          p_rate_source?: CreditRateSource
          p_installment_id?: string | null
          p_banknotes?: Array<{ serial_number: string; denomination: number }>
          p_notes?: string | null
          p_paid_at?: string | null
        }
        Returns: {
          payment_id: string
          credit_id: string
          transaction_id: string
          customer_name: string
          payment_method: 'USD_CASH' | 'VES_BANK'
          amount_credit_currency: number
          amount_usd: number
          amount_ves: number
          applied_rate: number
          new_credit_paid_amount: number
          new_credit_status: CreditStatus
          banknotes_inserted: number
          paid_at: string
        }
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
