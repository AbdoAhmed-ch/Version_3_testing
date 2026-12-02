import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { createServerSupabaseClient } from '@/lib/supabase/server'
import { checkRateLimit, getRequestIdentifier, RateLimitTier } from '@/lib/rate-limit'
import { logSecurityEvent, AuditEventType, checkSuspiciousActivity } from '@/lib/audit-log'
import {
  createUserRequestSchema,
  detectSQLInjection,
  sanitizeInput,
} from '@/lib/validation'
import { validateServerPhoneInput } from '@/lib/phone-validation'

function isAllowedRequestOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return true

  try {
    const originHost = new URL(origin).host
    const requestHost =
      request.headers.get('x-forwarded-host') ||
      request.headers.get('host') ||
      ''

    if (requestHost && originHost === requestHost) {
      return true
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL
    if (appUrl) {
      try {
        if (originHost === new URL(appUrl).host) return true
      } catch {
        // Ignore malformed env var
      }
    }

    return (
      originHost === 'chameleon-nu.vercel.app' ||
      originHost.startsWith('localhost:') ||
      originHost.startsWith('127.0.0.1:')
    )
  } catch {
    return false
  }
}

function sanitizeHttpsAvatarUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return ''
  try {
    const parsed = new URL(rawUrl.trim())
    if (parsed.protocol === 'https:') {
      return parsed.toString().slice(0, 500)
    }
  } catch {
    // Reject non-URL / javascript: / data: URIs
  }
  return ''
}

export async function POST(request: NextRequest) {
  try {
    // 1. CSRF / Origin Verification
    if (!isAllowedRequestOrigin(request)) {
      logSecurityEvent(AuditEventType.FORBIDDEN_ACTION, request, {
        identifier: getRequestIdentifier(request),
        message: 'Blocked profile creation from untrusted origin',
        metadata: { origin: request.headers.get('origin') },
      })
      return NextResponse.json(
        { error: 'Invalid request origin.' },
        { status: 403 }
      )
    }

    // 2. Suspicious activity + strict AUTH rate limiting
    const identifier = getRequestIdentifier(request)
    const suspiciousCheck = checkSuspiciousActivity(identifier)
    if (suspiciousCheck.suspicious) {
      logSecurityEvent(AuditEventType.UNAUTHORIZED_ACCESS, request, {
        identifier,
        message: `Suspicious signup attempt blocked: ${suspiciousCheck.reason}`,
      })
      return NextResponse.json(
        { error: 'Access denied due to suspicious activity.' },
        { status: 403 }
      )
    }

    const rateLimit = checkRateLimit(`user_create:${identifier}`, RateLimitTier.AUTH)
    if (!rateLimit.success) {
      logSecurityEvent(
        rateLimit.blocked ? AuditEventType.RATE_LIMIT_BLOCKED : AuditEventType.RATE_LIMIT_EXCEEDED,
        request,
        { identifier, message: 'Signup rate limit exceeded' }
      )
      return NextResponse.json(
        { error: 'Too many signup attempts. Please wait a minute and try again.' },
        {
          status: 429,
          headers: {
            'Retry-After': String(Math.max(1, Math.ceil((rateLimit.reset - Date.now()) / 1000))),
          },
        }
      )
    }

    // 3. Parse JSON safely with bounded type check
    let rawBody: unknown
    try {
      rawBody = await request.json()
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON payload.' },
        { status: 400 }
      )
    }

    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: 'Malformed request body.' },
        { status: 400 }
      )
    }

    const userData = rawBody as Record<string, unknown>

    // Detect obvious SQL injection attempts early for security auditing
    for (const candidate of [userData.username, userData.phone_number]) {
      if (typeof candidate === 'string' && detectSQLInjection(candidate)) {
        logSecurityEvent(AuditEventType.SQL_INJECTION_ATTEMPT, request, {
          identifier,
          message: 'Blocked potential SQL injection in signup payload',
        })
        return NextResponse.json(
          { error: 'Invalid characters detected in input.' },
          { status: 400 }
        )
      }
    }

    // 4. Strictly validate phone number against per-country mobile constraints (digits-only + E.164)
    const phoneCheck = validateServerPhoneInput({
      phoneNumber: userData.phone_number,
      phoneCountry: userData.phone_country,
    })

    if (!phoneCheck.valid || !phoneCheck.e164) {
      return NextResponse.json(
        {
          error: phoneCheck.error || 'Invalid mobile phone number format.',
          code: phoneCheck.errorCode || 'INVALID_PHONE',
        },
        { status: 400 }
      )
    }

    // 5. Validate all remaining signup attributes with Zod schema
    const schemaResult = createUserRequestSchema.safeParse({
      ...userData,
      username: typeof userData.username === 'string' ? sanitizeInput(userData.username).replace(/\s+/g, ' ') : userData.username,
      age: typeof userData.age === 'string' ? Number.parseInt(userData.age, 10) : userData.age,
      current_level: typeof userData.current_level === 'string' ? Number.parseInt(userData.current_level, 10) : userData.current_level,
    })

    if (!schemaResult.success) {
      const firstIssue = schemaResult.error.issues[0]
      return NextResponse.json(
        { error: firstIssue?.message || 'Validation failed for one or more fields.' },
        { status: 400 }
      )
    }

    const validatedData = schemaResult.data

    // Create Supabase admin client (bypasses RLS for server-side operations)
    const supabase = createAdminClient()

    // 6. Verify caller's authenticated Supabase session matches auth_id (prevents IDOR spoofing)
    const serverSupabase = await createServerSupabaseClient()
    const {
      data: { user: cookieUser },
    } = await serverSupabase.auth.getUser()

    let sessionUser = cookieUser
    if (!sessionUser) {
      const authHeader = request.headers.get('authorization')
      if (authHeader?.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim()
        if (token) {
          const { data: tokenData } = await supabase.auth.getUser(token)
          sessionUser = tokenData?.user ?? null
        }
      }
    }

    if (!sessionUser) {
      logSecurityEvent(AuditEventType.UNAUTHORIZED_ACCESS, request, {
        identifier,
        message: 'Unauthenticated call to /api/users/create rejected',
      })
      return NextResponse.json(
        { error: 'Authentication required. Please sign in with Google or GitHub first.' },
        { status: 401 }
      )
    }

    if (sessionUser.id !== validatedData.auth_id) {
      logSecurityEvent(AuditEventType.UNAUTHORIZED_ACCESS, request, {
        authId: sessionUser.id,
        identifier,
        message: `Auth identity mismatch in /api/users/create (target: ${validatedData.auth_id})`,
      })
      return NextResponse.json(
        { error: 'Forbidden: Identity mismatch.' },
        { status: 403 }
      )
    }

    // 7. Verify that the auth_id exists in Supabase Auth
    const { data: authUserData, error: authUserError } = await supabase.auth.admin.getUserById(
      validatedData.auth_id
    )
    if (authUserError || !authUserData?.user) {
      return NextResponse.json(
        { error: 'Invalid auth_id: User not found in authentication system.' },
        { status: 400 }
      )
    }

    // 8. Prevent duplicate profile creation for the same auth_id
    const { data: existingUser } = await supabase
      .from('chameleons')
      .select('auth_id')
      .eq('auth_id', validatedData.auth_id)
      .maybeSingle()

    if (existingUser) {
      return NextResponse.json(
        { error: 'A profile already exists for this account.' },
        { status: 409 }
      )
    }

    // 9. Enforce server-side username uniqueness
    const { data: existingUsername } = await supabase
      .from('chameleons')
      .select('username')
      .eq('username', validatedData.username)
      .maybeSingle()

    if (existingUsername) {
      return NextResponse.json(
        { error: 'Username already exists. Please choose another username.' },
        { status: 409 }
      )
    }

    // Auto-confirm the user's email if needed
    if (!authUserData.user.email_confirmed_at) {
      const { error: confirmError } = await supabase.auth.admin.updateUserById(
        validatedData.auth_id,
        { email_confirm: true }
      )
      if (confirmError) {
        console.error('Error auto-confirming user email:', confirmError)
      }
    }

    const authoritativeEmail = authUserData.user.email || sessionUser.email || validatedData.email
    const safeAvatarUrl =
      sanitizeHttpsAvatarUrl(authUserData.user.user_metadata?.avatar_url) ||
      sanitizeHttpsAvatarUrl(authUserData.user.user_metadata?.picture) ||
      sanitizeHttpsAvatarUrl(validatedData.profile_image)

    // 10. Insert user into chameleons table — strictly enforce non-privileged defaults & canonical E.164 phone
    const { data: newUser, error: insertError } = await supabase
      .from('chameleons')
      .insert({
        username: validatedData.username,
        pass: validatedData.pass,
        specialization: validatedData.specialization,
        age: validatedData.age,
        current_level: validatedData.current_level,
        status: 'student',
        is_admin: false,
        is_banned: false,
        email: authoritativeEmail,
        profile_image: safeAvatarUrl,
        phone_number: phoneCheck.e164,
        auth_id: validatedData.auth_id,
      })
      .select('user_id, auth_id, username, phone_number, specialization, age, current_level, status, is_admin, is_banned, created_at, profile_image, email')
      .single()

    if (insertError) {
      console.error('Error creating user:', insertError)
      return NextResponse.json(
        { error: 'Failed to create user profile.' },
        { status: 500 }
      )
    }

    return NextResponse.json({ data: newUser, error: null })

  } catch (error) {
    console.error('User creation error:', error)
    return NextResponse.json(
      { error: 'An error occurred during user creation' },
      { status: 500 }
    )
  }
}


export const dynamic = 'force-dynamic';
