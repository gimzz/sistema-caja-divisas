import { defineEventHandler } from 'h3'
import { requireAuthenticatedSupabase } from '../../utils/supabase'
import { computeSmartAlerts } from '../../utils/creditAnalytics'
import type { SmartAlertsResponse } from '../../../app/types/database'

export default defineEventHandler(async (event): Promise<SmartAlertsResponse> => {
  const { client } = await requireAuthenticatedSupabase(event)
  return await computeSmartAlerts(client)
})
