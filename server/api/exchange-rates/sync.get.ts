import { defineEventHandler, getQuery } from 'h3'
import { requireAuthenticatedSupabase } from '../../utils/supabase'
import type {
  CurrencyCode,
  ExchangeRateSyncResponse,
  SyncedCurrencyRateDto,
} from '../../../app/types/database'

interface FetchRateAttempt {
  rateValue: number
  source: string
  externalTimestamp: string | null
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 5000): Promise<T> {
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'User-Agent': 'sistema-caja-divisas/1.0',
    },
    signal: AbortSignal.timeout(timeoutMs),
  })

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} desde ${url}`)
  }

  return (await response.json()) as T
}

async function fetchLiveEurBcv(): Promise<FetchRateAttempt> {
  const data = await fetchJsonWithTimeout<{
    promedio?: number
    valor?: number
    fechaActualizacion?: string
    ultimaActualizacion?: string
  }>('https://ve.dolarapi.com/v1/euros/oficial', 5000)

  const rawRate = Number(data.promedio ?? data.valor ?? 0)
  if (!Number.isFinite(rawRate) || rawRate <= 0) {
    throw new Error('Respuesta inválida de DolarApi Euro BCV')
  }

  return {
    rateValue: Number(rawRate.toFixed(4)),
    source: 'BCV Oficial (DolarApi)',
    externalTimestamp: data.fechaActualizacion ?? data.ultimaActualizacion ?? null,
  }
}

async function fetchLiveUsdtVes(): Promise<FetchRateAttempt> {
  // Primary: CriptoYa Binance P2P USDT/VES (ask price = cost to buy USDT in VES)
  try {
    const criptoya = await fetchJsonWithTimeout<{
      ask?: number
      totalAsk?: number
      bid?: number
      time?: number
    }>('https://criptoya.com/api/binancep2p/USDT/VES/100', 5000)

    const rawRate = Number(criptoya.totalAsk ?? criptoya.ask ?? criptoya.bid ?? 0)
    if (Number.isFinite(rawRate) && rawRate > 0) {
      return {
        rateValue: Number(rawRate.toFixed(4)),
        source: 'USDT Binance P2P (CriptoYa)',
        externalTimestamp: criptoya.time ? new Date(criptoya.time * 1000).toISOString() : null,
      }
    }
  } catch {
    // Fall through to secondary reference
  }

  // Secondary fallback: DolarApi Paralelo reference
  const paralelo = await fetchJsonWithTimeout<{
    promedio?: number
    valor?: number
    fechaActualizacion?: string
    ultimaActualizacion?: string
  }>('https://ve.dolarapi.com/v1/dolares/paralelo', 5000)

  const rawParalelo = Number(paralelo.promedio ?? paralelo.valor ?? 0)
  if (!Number.isFinite(rawParalelo) || rawParalelo <= 0) {
    throw new Error('No se pudo obtener tasa USDT ni referencia paralela')
  }

  return {
    rateValue: Number(rawParalelo.toFixed(4)),
    source: 'Referencia Paralelo (DolarApi)',
    externalTimestamp: paralelo.fechaActualizacion ?? paralelo.ultimaActualizacion ?? null,
  }
}

export default defineEventHandler(async (event): Promise<ExchangeRateSyncResponse> => {
  const { client } = await requireAuthenticatedSupabase(event)
  const query = getQuery(event)
  const shouldPersist = query.persist !== 'false'

  // Fetch latest stored rates from Supabase first (for deduplication & resilient fallback)
  const [storedEurRes, storedUsdtRes] = await Promise.all([
    client
      .from('exchange_rates')
      .select('id, currency_code, rate_value, recorded_at')
      .eq('currency_code', 'EUR')
      .order('recorded_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    client
      .from('exchange_rates')
      .select('id, currency_code, rate_value, recorded_at')
      .eq('currency_code', 'USDT')
      .order('recorded_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  const storedMap: Record<CurrencyCode, { id: string; rateValue: number; recordedAt: string } | null> = {
    EUR: storedEurRes.data
      ? {
          id: storedEurRes.data.id,
          rateValue: Number(storedEurRes.data.rate_value),
          recordedAt: storedEurRes.data.recorded_at,
        }
      : null,
    USDT: storedUsdtRes.data
      ? {
          id: storedUsdtRes.data.id,
          rateValue: Number(storedUsdtRes.data.rate_value),
          recordedAt: storedUsdtRes.data.recorded_at,
        }
      : null,
  }

  const [eurAttempt, usdtAttempt] = await Promise.allSettled([
    fetchLiveEurBcv(),
    fetchLiveUsdtVes(),
  ])

  async function resolveCurrency(
    currencyCode: CurrencyCode,
    attempt: PromiseSettledResult<FetchRateAttempt>,
  ): Promise<SyncedCurrencyRateDto> {
    const stored = storedMap[currencyCode]

    if (attempt.status === 'fulfilled') {
      const live = attempt.value
      const hasChanged = !stored || Math.abs(stored.rateValue - live.rateValue) >= 0.0001

      if (shouldPersist && hasChanged) {
        const { data: inserted, error: insertError } = await client
          .from('exchange_rates')
          .insert({
            currency_code: currencyCode,
            rate_value: live.rateValue,
          })
          .select('id, rate_value, recorded_at')
          .single()

        if (!insertError && inserted) {
          return {
            id: inserted.id,
            currencyCode,
            rateValue: Number(inserted.rate_value),
            recordedAt: inserted.recorded_at,
            source: live.source,
            syncedFromLive: true,
            fallbackUsed: false,
            warning: null,
          }
        }
      }

      return {
        id: stored?.id ?? null,
        currencyCode,
        rateValue: live.rateValue,
        recordedAt: live.externalTimestamp ?? stored?.recordedAt ?? new Date().toISOString(),
        source: live.source,
        syncedFromLive: true,
        fallbackUsed: false,
        warning: null,
      }
    }

    // Fallback to last stored database rate if external API failed/timed out
    if (stored) {
      return {
        id: stored.id,
        currencyCode,
        rateValue: stored.rateValue,
        recordedAt: stored.recordedAt,
        source: 'Última tasa guardada (respaldo local)',
        syncedFromLive: false,
        fallbackUsed: true,
        warning: `No se pudo sincronizar ${currencyCode} en vivo; usando última tasa registrada.`,
      }
    }

    return {
      id: null,
      currencyCode,
      rateValue: null,
      recordedAt: null,
      source: 'Sin conexión a API externa',
      syncedFromLive: false,
      fallbackUsed: true,
      warning: `No se pudo obtener ${currencyCode} automáticamente. Puedes ingresarla manualmente.`,
    }
  }

  const [eurResult, usdtResult] = await Promise.all([
    resolveCurrency('EUR', eurAttempt),
    resolveCurrency('USDT', usdtAttempt),
  ])

  return {
    syncedAt: new Date().toISOString(),
    rates: {
      EUR: eurResult,
      USDT: usdtResult,
    },
  }
})
