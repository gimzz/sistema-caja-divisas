import { z } from 'zod'

export const uuidParamSchema = z.string().uuid('Identificador UUID inválido.')

export const banknoteDenominationSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(5),
  z.literal(10),
  z.literal(20),
  z.literal(50),
  z.literal(100),
])

export const banknoteInputSchema = z.object({
  serialNumber: z
    .string()
    .trim()
    .min(3, 'El serial debe tener al menos 3 caracteres.')
    .max(30, 'El serial no puede superar 30 caracteres.')
    .transform((value) => value.toUpperCase()),
  denomination: banknoteDenominationSchema,
})

const optionalUuidSchema = z
  .string()
  .uuid('Identificador UUID inválido.')
  .nullable()
  .optional()
  .or(z.literal('').transform(() => null))

const optionalTrimmedString = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .nullable()
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null))

const optionalIsoDateSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((val) => {
    if (!val) return null
    const parsed = new Date(val)
    return Number.isNaN(parsed.getTime()) ? 'INVALID_DATE' : parsed.toISOString()
  })
  .refine((val) => val !== 'INVALID_DATE', {
    message: 'Formato de fecha y hora inválido.',
  })

export const createSaleSchema = z
  .object({
    transactionType: z.enum(['SALE', 'INCOME']).default('SALE'),
    paymentMethod: z.enum(['USD_CASH', 'VES_BANK', 'MIXED']),
    amountUsd: z.coerce.number().min(0).multipleOf(0.01).default(0),
    amountVes: z.coerce.number().min(0).multipleOf(0.01).default(0),
    changeUsd: z.coerce.number().min(0).multipleOf(0.01).default(0),
    changeVes: z.coerce.number().min(0).multipleOf(0.01).default(0),
    changeBanknoteIds: z.array(z.string().uuid()).default([]),
    customerId: optionalUuidSchema,
    customerFullName: optionalTrimmedString(150),
    customerPhone: optionalTrimmedString(40),
    customerNotes: optionalTrimmedString(500),
    appliedRateId: optionalUuidSchema,
    description: optionalTrimmedString(500),
    categoryName: optionalTrimmedString(80),
    banknotes: z.array(banknoteInputSchema).default([]),
    createdAt: optionalIsoDateSchema,
  })
  .superRefine((data, ctx) => {
    const lowerCat = (data.categoryName ?? '').toLowerCase()
    const isCapitalBase = lowerCat.includes('capital') || lowerCat.includes('base')
    const needsCustomer = data.transactionType === 'SALE' && !isCapitalBase
    if (needsCustomer && !data.customerId && !data.customerFullName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['customerFullName'],
        message: 'Escribe o selecciona el nombre del cliente para saber quién te dio el billete.',
      })
    }

    if (data.paymentMethod === 'USD_CASH') {
      if (data.amountUsd <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['amountUsd'],
          message: 'Para ingresos en efectivo USD, el monto en dólares debe ser mayor a 0.',
        })
      }
      if (data.amountVes !== 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['amountVes'],
          message: 'Para ingresos solo en USD efectivo, el monto en Bs.D debe ser 0.',
        })
      }
    }

    if (data.paymentMethod === 'VES_BANK') {
      if (data.amountVes <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['amountVes'],
          message: 'Para ingresos en banco Bs.D, el monto en bolívares debe ser mayor a 0.',
        })
      }
      if (data.amountUsd !== 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['amountUsd'],
          message: 'Para ingresos solo en Bs.D, el monto en USD debe ser 0.',
        })
      }
    }

    if (data.paymentMethod === 'MIXED') {
      if (data.amountUsd <= 0 || data.amountVes <= 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['paymentMethod'],
          message: 'Un pago mixto requiere montos mayores a 0 tanto en USD como en Bs.D.',
        })
      }
    }

    if (data.amountUsd > 0) {
      const lowerCat2 = (data.categoryName ?? '').toLowerCase()
      const requiresExactSerials =
        data.transactionType === 'SALE' || lowerCat2.includes('capital') || lowerCat2.includes('base')

      if (requiresExactSerials && data.banknotes.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['banknotes'],
          message: 'Debes anotar el serial de cada billete en dólares ($) para que quede guardado en Seriales.',
        })
      }

      if (data.banknotes.length > 0) {
        const sum = data.banknotes.reduce((acc, item) => acc + item.denomination, 0)
        if (
          requiresExactSerials &&
          Math.round(sum * 100) !== Math.round(data.amountUsd * 100)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['banknotes'],
            message: `Los billetes anotados suman $${sum.toFixed(2)}, pero el monto es $${data.amountUsd.toFixed(2)}.`,
          })
        }

        if (
          !requiresExactSerials &&
          Math.round(sum * 100) > Math.round(data.amountUsd * 100)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['banknotes'],
            message: `La suma de los billetes ($${sum.toFixed(2)}) no puede superar el monto en USD ($${data.amountUsd.toFixed(2)}).`,
          })
        }

        const uniqueSerials = new Set(data.banknotes.map((b) => b.serialNumber))
        if (uniqueSerials.size !== data.banknotes.length) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['banknotes'],
            message: 'Anotaste dos veces el mismo serial en la lista de billetes.',
          })
        }
      }
    } else if (data.banknotes.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['banknotes'],
        message: 'No puedes adjuntar billetes USD cuando el monto en USD es 0.',
      })
    }

    if (data.changeBanknoteIds.length > 0 && data.changeUsd <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['changeUsd'],
        message: 'Si seleccionas billetes para vuelto, el vuelto en USD debe ser mayor a 0.',
      })
    }
  })

export const createUsdPurchaseSchema = z
  .object({
    amountVes: z.coerce.number().positive('El monto en Bs.D debe ser mayor a 0.').multipleOf(0.01),
    commissionVes: z.coerce.number().min(0).multipleOf(0.01).optional().default(0),
    amountUsd: z.coerce.number().positive('El monto en USD debe ser mayor a 0.').multipleOf(0.01),
    changeUsd: z.coerce.number().min(0).multipleOf(0.01).optional().default(0),
    changeVes: z.coerce.number().min(0).multipleOf(0.01).optional().default(0),
    changeBanknoteIds: z.array(z.string().uuid()).optional().default([]),
    appliedRateId: optionalUuidSchema,
    currencyCode: z.enum(['EUR', 'USDT']).nullable().optional(),
    rateValue: z.coerce.number().positive().nullable().optional(),
    customerId: optionalUuidSchema,
    supplierFullName: optionalTrimmedString(150),
    supplierPhone: optionalTrimmedString(40),
    supplierNotes: optionalTrimmedString(500),
    description: optionalTrimmedString(500),
    banknotes: z.array(banknoteInputSchema).min(1, 'Debes registrar los seriales de los billetes USD adquiridos.'),
    allowNegativeBalance: z.boolean().optional().default(false),
    createdAt: optionalIsoDateSchema,
  })
  .superRefine((data, ctx) => {
    if (!data.customerId && !data.supplierFullName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['supplierFullName'],
        message: 'Indica o selecciona el proveedor/cambista que entrega los billetes USD.',
      })
    }

    if (data.changeUsd >= data.amountUsd) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['changeUsd'],
        message: 'El vuelto en USD debe ser menor al total de billetes USD recibidos.',
      })
    }

    const sum = data.banknotes.reduce((acc, item) => acc + item.denomination, 0)
    if (Math.round(sum * 100) !== Math.round(data.amountUsd * 100)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['banknotes'],
        message: `La suma de los billetes recibidos ($${sum}) debe coincidir con el monto bruto en USD ($${data.amountUsd}).`,
      })
    }

    const uniqueSerials = new Set(data.banknotes.map((b) => b.serialNumber))
    if (uniqueSerials.size !== data.banknotes.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['banknotes'],
        message: 'Existen números de serial duplicados en los billetes ingresados.',
      })
    }
  })

export const createUsdSaleSchema = z
  .object({
    amountUsd: z.coerce.number().positive('El monto en USD entregado debe ser mayor a 0.').multipleOf(0.01),
    amountVes: z.coerce.number().positive('El monto recibido en Bs.D debe ser mayor a 0.').multipleOf(0.01),
    commissionVes: z.coerce.number().min(0).multipleOf(0.01).optional().default(0),
    appliedRateId: optionalUuidSchema,
    currencyCode: z.enum(['EUR', 'USDT']).nullable().optional(),
    rateValue: z.coerce.number().positive().nullable().optional(),
    customerId: optionalUuidSchema,
    counterpartyFullName: optionalTrimmedString(150),
    counterpartyPhone: optionalTrimmedString(40),
    counterpartyNotes: optionalTrimmedString(500),
    description: optionalTrimmedString(500),
    spentBanknoteIds: z.array(z.string().uuid()).optional().default([]),
    changeUsd: z.coerce.number().min(0).multipleOf(0.01).optional().default(0),
    changeVes: z.coerce.number().min(0).multipleOf(0.01).optional().default(0),
    changeBanknotes: z.array(banknoteInputSchema).optional().default([]),
    allowNegativeBalance: z.boolean().optional().default(false),
    createdAt: optionalIsoDateSchema,
  })
  .superRefine((data, ctx) => {
    if (data.changeUsd >= data.amountUsd) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['changeUsd'],
        message: 'El vuelto recibido en USD debe ser menor al total de USD entregados.',
      })
    }

    if (data.changeBanknotes.length > 0) {
      if (!data.customerId && !data.counterpartyFullName) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['counterpartyFullName'],
          message: 'Indica el cliente/cambista para registrar los seriales de los billetes recibidos de vuelto.',
        })
      }

      const sum = data.changeBanknotes.reduce((acc, item) => acc + item.denomination, 0)
      if (Math.round(sum * 100) > Math.round(data.changeUsd * 100)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['changeBanknotes'],
          message: `La suma de billetes de vuelto ($${sum}) supera el vuelto en USD ($${data.changeUsd}).`,
        })
      }

      const uniqueSerials = new Set(data.changeBanknotes.map((b) => b.serialNumber))
      if (uniqueSerials.size !== data.changeBanknotes.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['changeBanknotes'],
          message: 'Existen seriales duplicados en los billetes de vuelto.',
        })
      }
    }
  })

export const createCashOutSchema = z
  .object({
    transactionType: z.enum(['CASH_OUT', 'EXPENSE']).default('CASH_OUT'),
    paymentMethod: z.enum(['USD_CASH', 'VES_BANK', 'MIXED']),
    amountUsd: z.coerce.number().min(0).multipleOf(0.01).default(0),
    amountVes: z.coerce.number().min(0).multipleOf(0.01).default(0),
    customerId: optionalUuidSchema,
    counterpartyFullName: optionalTrimmedString(150),
    description: z.string().trim().min(2, 'Indica el motivo o descripción de la salida.').max(500),
    categoryName: optionalTrimmedString(80),
    spentBanknoteIds: z.array(z.string().uuid()).default([]),
    changeUsd: z.coerce.number().min(0).multipleOf(0.01).optional().default(0),
    changeBanknotes: z.array(banknoteInputSchema).optional().default([]),
    allowNegativeBalance: z.boolean().optional().default(false),
    createdAt: optionalIsoDateSchema,
  })
  .superRefine((data, ctx) => {
    if (data.paymentMethod === 'USD_CASH' && (data.amountUsd <= 0 || data.amountVes !== 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amountUsd'],
        message: 'Para salida en USD efectivo, el monto USD debe ser mayor a 0 y Bs.D igual a 0.',
      })
    }

    if (data.paymentMethod === 'VES_BANK' && (data.amountVes <= 0 || data.amountUsd !== 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amountVes'],
        message: 'Para salida en Banco Bs.D, el monto en Bs.D debe ser mayor a 0 y USD igual a 0.',
      })
    }

    if (data.paymentMethod === 'MIXED' && (data.amountUsd <= 0 || data.amountVes <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paymentMethod'],
        message: 'Una salida mixta requiere montos mayores a 0 tanto en USD como en Bs.D.',
      })
    }

    if (data.spentBanknoteIds.length > 0 && data.amountUsd <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['spentBanknoteIds'],
        message: 'No puedes marcar billetes como entregados si la salida en USD es 0.',
      })
    }

    if (data.changeUsd > 0) {
      if (data.spentBanknoteIds.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['changeUsd'],
          message: 'Solo existe vuelto USD cuando entregas billetes físicos que superan el monto del egreso.',
        })
      }

      if (data.changeBanknotes.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['changeBanknotes'],
          message: `Registra los billetes físicos recibidos de vuelto por $${data.changeUsd.toFixed(2)}.`,
        })
      } else {
        const sum = data.changeBanknotes.reduce((acc, item) => acc + item.denomination, 0)
        if (Math.round(sum * 100) !== Math.round(data.changeUsd * 100)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['changeBanknotes'],
            message: `La suma de los billetes de vuelto ($${sum.toFixed(2)}) debe coincidir con el vuelto a recibir ($${data.changeUsd.toFixed(2)}).`,
          })
        }

        const uniqueSerials = new Set(data.changeBanknotes.map((b) => b.serialNumber))
        if (uniqueSerials.size !== data.changeBanknotes.length) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['changeBanknotes'],
            message: 'Existen números de serial duplicados en los billetes de vuelto.',
          })
        }
      }
    } else if (data.changeBanknotes.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['changeBanknotes'],
        message: 'No se pueden registrar billetes de vuelto cuando el vuelto USD es 0.',
      })
    }
  })

export const updateTransactionSchema = z
  .object({
    transactionType: z.enum([
      'SALE',
      'INCOME',
      'USD_PURCHASE',
      'USD_SALE',
      'EXPENSE',
      'CASH_OUT',
    ]),
    paymentMethod: z.enum(['USD_CASH', 'VES_BANK', 'MIXED']),
    amountUsd: z.coerce.number().min(0).multipleOf(0.01).default(0),
    amountVes: z.coerce.number().min(0).multipleOf(0.01).default(0),
    changeUsd: z.coerce.number().min(0).multipleOf(0.01).default(0),
    changeVes: z.coerce.number().min(0).multipleOf(0.01).default(0),
    appliedRateId: optionalUuidSchema,
    customerId: optionalUuidSchema,
    description: optionalTrimmedString(500),
    createdAt: optionalIsoDateSchema,
  })
  .superRefine((data, ctx) => {
    if (data.amountUsd <= 0 && data.amountVes <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['amountUsd'],
        message: 'Al menos el monto en USD o en Bs.D debe ser mayor a 0.',
      })
    }
  })

export const updateBanknoteSchema = z.object({
  serialNumber: z
    .string()
    .trim()
    .min(3, 'El serial debe tener al menos 3 caracteres.')
    .max(30, 'El serial no puede superar 30 caracteres.')
    .transform((value) => value.toUpperCase()),
  denomination: banknoteDenominationSchema,
  customerId: z.string().uuid('Debes seleccionar un cliente válido.'),
  status: z.enum(['IN_HAND', 'SPENT', 'COUNTERFEIT']),
  receivedAt: optionalIsoDateSchema,
})

export const createExchangeRateSchema = z.object({
  currencyCode: z.enum(['EUR', 'USDT']),
  rateValue: z.coerce
    .number()
    .positive('La tasa de cambio debe ser mayor a 0.')
    .max(9999999999, 'La tasa excede el rango permitido.'),
  recordedAt: optionalIsoDateSchema,
})

export const updateExchangeRateSchema = createExchangeRateSchema

export const updateBanknoteStatusSchema = z.object({
  status: z.enum(['IN_HAND', 'SPENT', 'COUNTERFEIT']),
})

export const createCustomerSchema = z.object({
  fullName: z.string().trim().min(2, 'El nombre completo es obligatorio.').max(150),
  phone: optionalTrimmedString(40),
  notes: optionalTrimmedString(500),
})

export const updateCustomerSchema = createCustomerSchema

export const transactionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(1000).default(10),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
  month: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  from: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  type: z
    .enum([
      'ALL',
      'INFLOW',
      'OUTFLOW',
      'TRANSFERS',
      'SALE',
      'INCOME',
      'USD_PURCHASE',
      'USD_SALE',
      'EXPENSE',
      'CASH_OUT',
    ])
    .default('ALL'),
  paymentMethod: z.enum(['ALL', 'USD_CASH', 'VES_BANK', 'MIXED']).default('ALL'),
  category: z.string().trim().max(80).optional().default(''),
  q: z.string().trim().max(120).optional().default(''),
})

export type CreateSalePayload = z.infer<typeof createSaleSchema>
export type CreateCashOutPayload = z.infer<typeof createCashOutSchema>
export type CreateUsdPurchasePayload = z.infer<typeof createUsdPurchaseSchema>
export type CreateUsdSalePayload = z.infer<typeof createUsdSaleSchema>

export const createCategorySchema = z.object({
  kind: z.enum(['INCOME', 'EXPENSE']),
  name: z
    .string()
    .trim()
    .min(2, 'El nombre de la categoría debe tener al menos 2 caracteres.')
    .max(80, 'El nombre no puede superar 80 caracteres.'),
})

export const createCreditSchema = z
  .object({
    currency: z.enum(['USD', 'VES']),
    principalAmount: z.coerce
      .number()
      .positive('El monto del fiado debe ser mayor a 0.')
      .multipleOf(0.01),
    initialRate: z.coerce
      .number()
      .positive('La tasa de referencia del día debe ser mayor a 0.'),
    referenceCurrencyCode: z.enum(['USDT', 'EUR', 'CUSTOM']).default('USDT'),
    paymentPlan: z.enum(['SINGLE', 'INSTALLMENTS']).default('SINGLE'),
    installmentCount: z.coerce.number().int().min(1).max(60).default(1),
    frequencyDays: z.coerce
      .number()
      .int()
      .refine((v) => [0, 7, 15, 30].includes(v), {
        message: 'Frecuencia inválida (usa Semanal, Quincenal o Mensual).',
      })
      .default(0),
    issuedAt: optionalIsoDateSchema,
    firstDueDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de vencimiento inválida (YYYY-MM-DD).'),
    customerId: optionalUuidSchema,
    customerFullName: optionalTrimmedString(150),
    customerPhone: optionalTrimmedString(40),
    reason: z.string().trim().min(2, 'Indica el motivo o concepto del fiado.').max(500),
    notes: optionalTrimmedString(500),
  })
  .superRefine((data, ctx) => {
    if (!data.customerId && !data.customerFullName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['customerFullName'],
        message: 'Debes indicar a quién le fiaste (selecciona o escribe el nombre).',
      })
    }
    if (data.paymentPlan === 'INSTALLMENTS') {
      if (data.installmentCount < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['installmentCount'],
          message: 'Un plan por cuotas debe tener al menos 2 cuotas.',
        })
      }
      if (![7, 15, 30].includes(data.frequencyDays)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['frequencyDays'],
          message: 'Selecciona frecuencia Semanal, Quincenal o Mensual.',
        })
      }
    }
  })

export const registerCreditPaymentSchema = z
  .object({
    paymentMethod: z.enum(['USD_CASH', 'VES_BANK']),
    amountCreditCurrency: z.coerce
      .number()
      .positive('El monto del abono debe ser mayor a 0.')
      .multipleOf(0.01),
    appliedRate: z.coerce.number().positive('La tasa del día debe ser mayor a 0.'),
    rateSource: z.enum(['USDT', 'EUR', 'CUSTOM']).default('USDT'),
    installmentId: optionalUuidSchema,
    banknotes: z.array(banknoteInputSchema).optional().default([]),
    notes: optionalTrimmedString(500),
    paidAt: optionalIsoDateSchema,
  })
  .superRefine((data, ctx) => {
    if (data.paymentMethod !== 'USD_CASH' && data.banknotes.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['banknotes'],
        message: 'Solo se adjuntan seriales cuando el abono entra en Efectivo USD.',
      })
    }
    if (data.banknotes.length > 0) {
      const uniqueSerials = new Set(data.banknotes.map((b) => b.serialNumber))
      if (uniqueSerials.size !== data.banknotes.length) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['banknotes'],
          message: 'Existen números de serial duplicados en los billetes del abono.',
        })
      }
    }
  })

export type CreateCreditPayload = z.infer<typeof createCreditSchema>
export type RegisterCreditPaymentPayload = z.infer<typeof registerCreditPaymentSchema>
