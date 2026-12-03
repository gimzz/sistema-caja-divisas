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
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
