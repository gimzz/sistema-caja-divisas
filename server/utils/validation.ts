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
    banknotes: z.array(banknoteInputSchema).default([]),
    createdAt: optionalIsoDateSchema,
  })
  .superRefine((data, ctx) => {
    const needsCustomer = data.transactionType === 'SALE' || data.banknotes.length > 0
    if (needsCustomer && !data.customerId && !data.customerFullName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['customerFullName'],
        message: 'Debes seleccionar un cliente existente o ingresar el nombre del cliente.',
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
      if (data.transactionType === 'SALE' && data.banknotes.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['banknotes'],
          message: 'Debes registrar al menos un billete con su número de serial.',
        })
      }

      if (data.banknotes.length > 0) {
        const sum = data.banknotes.reduce((acc, item) => acc + item.denomination, 0)
        if (
          data.transactionType === 'SALE' &&
          Math.round(sum * 100) !== Math.round(data.amountUsd * 100)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['banknotes'],
            message: `La suma de los billetes ($${sum}) debe coincidir con el monto en USD ($${data.amountUsd}).`,
          })
        }

        if (
          data.transactionType === 'INCOME' &&
          Math.round(sum * 100) > Math.round(data.amountUsd * 100)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['banknotes'],
            message: `La suma de los billetes ($${sum}) no puede superar el monto en USD ($${data.amountUsd}).`,
          })
        }

        const uniqueSerials = new Set(data.banknotes.map((b) => b.serialNumber))
        if (uniqueSerials.size !== data.banknotes.length) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['banknotes'],
            message: 'Existen números de serial repetidos en la lista de billetes.',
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
    amountUsd: z.coerce.number().positive('El monto en USD debe ser mayor a 0.').multipleOf(0.01),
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

    const sum = data.banknotes.reduce((acc, item) => acc + item.denomination, 0)
    if (Math.round(sum * 100) !== Math.round(data.amountUsd * 100)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['banknotes'],
        message: `La suma de los billetes ($${sum}) debe coincidir con los USD comprados ($${data.amountUsd}).`,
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

export const createCashOutSchema = z
  .object({
    transactionType: z.enum(['CASH_OUT', 'EXPENSE']).default('CASH_OUT'),
    paymentMethod: z.enum(['USD_CASH', 'VES_BANK', 'MIXED']),
    amountUsd: z.coerce.number().min(0).multipleOf(0.01).default(0),
    amountVes: z.coerce.number().min(0).multipleOf(0.01).default(0),
    customerId: optionalUuidSchema,
    description: z.string().trim().min(3, 'Indica el motivo o descripción de la salida.').max(500),
    spentBanknoteIds: z.array(z.string().uuid()).default([]),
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
  })

export const updateTransactionSchema = z
  .object({
    transactionType: z.enum([
      'SALE',
      'INCOME',
      'USD_PURCHASE',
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
