// Supabase Edge Function — weekly, monthly and year-end summaries.
//
// Deployed manually, and it MUST be with JWT verification off:
//   supabase functions deploy notifications --project-ref <your-project-ref> --no-verify-jwt
// pg_cron sends the CRON_SECRET as its bearer token, not a Supabase JWT, so
// with verification on the gateway rejects every scheduled call (401) before
// this code runs. The function checks CRON_SECRET itself (see the handler).
// A pg_cron job calls it with ?type=summaries every 15 minutes (045, which must
// be applied before this version is deployed). Budget warnings are in the app, not in
// emails, and 044 stops their old job. What is due today is
// worked out in summary.ts, and who gets it in run.ts. To email one account its
// latest summary now, marked as a test, run this in the SQL editor. It accepts
// weekly, monthly or yearly; &date=YYYY-MM-DD picks an earlier one (noon UTC that day):
//   select private.send_notification_job('test&kind=weekly&user=<profile id>');
// The answer is in net._http_response. Runs on Deno, so it
// can't import from src/; budget and bill rules are repeated here and a test
// compares the bill dates with the app's.
//
// Required secrets (set via `supabase secrets set`):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY — service-role client, bypasses RLS
//   RESEND_API_KEY, RESEND_FROM_EMAIL       — outbound email
//   CRON_SECRET                             — bearer token checked below
// Optional:
//   APP_URL — where links in emails go. Self-hosters: set it to your own address
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { renderHtml, renderText } from './render.ts'
import { runSummaries, sendTestSummary, waitsAfterFailure, type SummaryDeps, type SummaryUser } from './run.ts'
import type { Bill, Budget, SummaryKind } from './summary.ts'

// Provided by Supabase's runtime
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void }

const SUPABASE_URL          = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY      = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const RESEND_API_KEY        = Deno.env.get('RESEND_API_KEY') ?? ''
const RESEND_FROM_EMAIL     = Deno.env.get('RESEND_FROM_EMAIL') ?? 'Pencekeep <notifications@resend.dev>'
const CRON_SECRET           = Deno.env.get('CRON_SECRET') ?? ''
const APP_URL               = (Deno.env.get('APP_URL') || 'https://pencekeep.bustandeen.com').replace(/\/+$/, '')

function sanitizeSubject(s: string): string {
  return s.replace(/[\r\n]+/g, ' ').trim()
}

async function verifyBearerToken(authHeader: string | null, expectedSecret: string): Promise<boolean> {
  if (!authHeader || !expectedSecret) return false
  const encoder = new TextEncoder()
  const actualDigest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', encoder.encode(authHeader)),
  )
  const expectedDigest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', encoder.encode(`Bearer ${expectedSecret}`)),
  )
  let diff = 0
  for (let i = 0; i < actualDigest.length; i++) {
    diff |= actualDigest[i] ^ expectedDigest[i]
  }
  return diff === 0
}

async function sendEmail(to: string, subject: string, html: string, extra: { text?: string; key?: string } = {}) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${RESEND_API_KEY}`,
      // Resend ignores a repeat with the same key for 24 hours
      ...(extra.key ? { 'Idempotency-Key': extra.key } : {}),
    },
    body: JSON.stringify({
      from: RESEND_FROM_EMAIL, to, subject: sanitizeSubject(subject), html, text: extra.text,
      headers: { 'List-Unsubscribe': `<${APP_URL}/settings#emails>` },
    }),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Resend error (HTTP ${res.status}): ${body}`)
  }
}

// ── Summaries ────────────────────────────────────────────────────────────────
// The API returns at most 1,000 rows at a time
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999)
    if (error) throw error
    rows.push(...(data as T[]))
    if ((data as T[]).length < 1000) return rows
  }
}

function summaryDeps(supabase: SupabaseClient, now = new Date().toISOString()): SummaryDeps {
  const started = Date.now()
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await supabase.rpc(name, args)
    if (error) throw error
    return data
  }
  return {
    now,
    // The function is stopped after 150 seconds; the rest goes out in a later run
    outOfTime: () => Date.now() - started > 100_000,
    users: () => allRows<SummaryUser>((from, to) => supabase
      .from('profiles')
      .select('id, email, currency, transaction_mode, email_hide_amounts, notify_weekly_digest, notify_monthly_digest, notify_year_end, timezone, summary_week_end, summary_time')
      .is('deleted_at', null).order('id').range(from, to)),
    finished: async (since) => {
      const rows = await allRows<{ user_id: string; kind: string; period_start: string; status: string; claimed_at: string }>((from, to) => supabase
        .from('summary_email_log').select('user_id, kind, period_start, status, claimed_at')
        .gte('period_start', since).order('id').range(from, to))
      return new Set(rows.filter((r) => r.status !== 'failed' || waitsAfterFailure(r.claimed_at, now)).map((r) => `${r.user_id}|${r.kind}|${r.period_start}`))
    },
    stats: (id, p) => rpc('email_summary_stats', { p_user_id: id, p_from: p.from, p_to: p.to }),
    money: (id, p) => rpc('email_summary_money', { p_user_id: id, p_from: p.from, p_to: p.to }),
    budgets: async (id) => {
      const { data, error } = await supabase
        .from('budget_limits').select('category_id, monthly_limit, rollover, created_at, category:categories(name)').eq('user_id', id)
      if (error) throw error
      return (data ?? []).map((b): Budget => ({
        ...b, name: (b.category as unknown as { name: string } | null)?.name ?? 'Uncategorized',
      }))
    },
    bills: async (id) => {
      const { data, error } = await supabase
        .from('recurring_rules').select('cadence, start_date, end_date, amount')
        .eq('user_id', id).eq('type', 'Expense').eq('is_active', true)
      if (error) throw error
      return (data ?? []) as Bill[]
    },
    claim: (id, kind, start, limit) =>
      rpc('claim_summary_email', { p_user_id: id, p_kind: kind, p_period_start: start, p_daily_limit: limit }),
    finish: async (id, kind, start, status) => {
      const { error } = await supabase.from('summary_email_log').update({ status })
        .eq('user_id', id).eq('kind', kind).eq('period_start', start)
      if (error) throw error
    },
    send: async (user, summary, key) => {
      await sendEmail(user.email, summary.subject, renderHtml(summary, APP_URL), { text: renderText(summary, APP_URL), key })
      // Resend takes only a few emails per second
      await new Promise((resolve) => setTimeout(resolve, 500))
    },
  }
}

const sendSummaries = (supabase: SupabaseClient) => runSummaries(summaryDeps(supabase))

async function testSummary(params: URLSearchParams): Promise<Response> {
  const user = params.get('user') ?? ''
  const kind = params.get('kind') ?? ''
  const date = params.get('date')
  if (!/^[0-9a-f-]{36}$/i.test(user) || !['weekly', 'monthly', 'yearly'].includes(kind)
    || (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))))) {
    return Response.json({ error: 'test needs user (a profile id) and kind (weekly, monthly or yearly)' }, { status: 400 })
  }
  const work = sendTestSummary(summaryDeps(createClient(SUPABASE_URL, SERVICE_ROLE_KEY), date ? `${date}T12:00:00.000Z` : undefined), user, kind as SummaryKind)
    .catch((err) => {
      console.error('test summary failed:', err)
      return { sent: false, reason: 'failed, see the function logs' }
    })
  // One email is quick enough to wait for; this finishes it if the caller hangs up
  EdgeRuntime.waitUntil(work)
  const result = await work
  console.log('test', JSON.stringify(result))
  return Response.json({ type: 'test', kind, ...result })
}

Deno.serve(async (req) => {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !RESEND_API_KEY || !CRON_SECRET) {
    return Response.json({ error: 'Server misconfigured: missing required environment variables' }, { status: 500 })
  }

  const authHeader = req.headers.get('authorization')
  if (!(await verifyBearerToken(authHeader, CRON_SECRET))) {
    return new Response('Unauthorized', { status: 401 })
  }

  const params = new URL(req.url).searchParams
  const type = params.get('type') ?? ''
  if (type === 'test') return testSummary(params)
  // 'weekly' and 'monthly' are the job names from before 039. Safe to mix: the
  // log keeps anyone from getting the same summary twice.
  if (!['summaries', 'weekly', 'monthly'].includes(type)) {
    return Response.json({ error: 'type must be summaries or test' }, { status: 400 })
  }

  // pg_net hangs up after 5 seconds, so answer at once and finish in the
  // background. The result is in the function's logs.
  EdgeRuntime.waitUntil(
    sendSummaries(createClient(SUPABASE_URL, SERVICE_ROLE_KEY))
      .then((result) => console.log(type, JSON.stringify(result)))
      .catch((err) => console.error(`${type} job failed:`, err)),
  )
  return Response.json({ type, started: true }, { status: 202 })
})
