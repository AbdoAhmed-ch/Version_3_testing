import { z } from 'zod'
import { validateServerPhoneInput } from './phone-validation'

/**
 * Input Validation Schemas
 * 
 * Prevents injection attacks, malformed data, and validates business logic.
 * All API inputs should be validated against these schemas.
 */

export const ALLOWED_SPECIALIZATIONS = [
  'Data Science',
  'Cyber Security',
  'Artificial Intelligence',
  'Media Analysis',
  'Business Analysis',
  'Health Care',
] as const

export const BCRYPT_HASH_REGEX = /^\$2[aby]\$(?:0[4-9]|[12]\d|3[01])\$[./A-Za-z0-9]{53}$/
const CONTROL_CHARS_OR_HTML_REGEX = /[\x00-\x1F\x7F<>`"';\\]/

// Common validators
export const authIdSchema = z.string().uuid()
export const emailSchema = z.string().email().max(255)
export const phoneSchema = z
  .string()
  .min(7, 'Phone number is too short')
  .max(22, 'Phone number is too long')
  .regex(/^\+?[0-9]+$/, 'Phone number must contain digits only')
  .refine(
    (val) => validateServerPhoneInput({ phoneNumber: val }).valid,
    'Invalid mobile phone number format for country rules'
  )

export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters')
  .max(50, 'Username cannot exceed 50 characters')
  .refine(
    (val) => !CONTROL_CHARS_OR_HTML_REGEX.test(val) && !detectSQLInjection(val),
    'Username contains invalid or unsafe characters'
  )

// Auth schemas
export const loginSchema = z.object({
  phoneNumber: phoneSchema,
  email: emailSchema.optional(),
})

export const signupSchema = z.object({
  username: usernameSchema,
  phoneNumber: phoneSchema,
  phoneCountry: z.string().regex(/^[A-Z]{2}$/, 'Invalid country code').optional(),
  email: emailSchema,
  specialization: z.enum(ALLOWED_SPECIALIZATIONS),
  age: z.number().int().min(16).max(100),
  currentLevel: z.number().int().min(1).max(4),
})

export const createUserRequestSchema = z.object({
  username: usernameSchema,
  phone_number: z.string().min(1, 'Phone number is required').max(22),
  phone_country: z.string().regex(/^[A-Za-z]{2}$/, 'Valid 2-letter country code is required').optional(),
  pass: z.string().regex(BCRYPT_HASH_REGEX, 'Invalid password hash format'),
  specialization: z.enum(ALLOWED_SPECIALIZATIONS),
  age: z.number().int().min(16).max(100),
  current_level: z.number().int().min(1).max(4),
  email: emailSchema.optional(),
  profile_image: z.string().max(500).optional(),
  auth_id: authIdSchema,
})

export const passwordResetSchema = z.object({
  email: emailSchema,
})

// Google Drive schemas
export const fileIdSchema = z.string().min(1).max(200).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid file ID')
export const folderIdSchema = z.string().min(1).max(200).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid folder ID')

export const fileUploadSchema = z.object({
  fileName: z.string().min(1).max(255).regex(/^[^<>:"|?*\x00-\x1F]+$/, 'Invalid file name'),
  fileSize: z.number().int().positive().max(100 * 1024 * 1024), // 100MB max
  mimeType: z.string().regex(/^[a-z]+\/[a-z0-9\-\+\.]+$/i, 'Invalid MIME type'),
  parentFolderId: folderIdSchema.optional(),
})

export const createFolderSchema = z.object({
  folderName: z.string().min(1).max(255).regex(/^[^<>:"|?*\x00-\x1F]+$/, 'Invalid folder name'),
  parentFolderId: folderIdSchema.optional(),
})

export const renameFileSchema = z.object({
  fileId: fileIdSchema,
  newName: z.string().min(1).max(255).regex(/^[^<>:"|?*\x00-\x1F]+$/, 'Invalid file name'),
})

export const searchFoldersSchema = z.object({
  folderName: z.string().min(1).max(255),
  parentFolderId: folderIdSchema.optional(),
})

export const getFilesSchema = z.object({
  folderId: folderIdSchema.optional(),
  fileId: fileIdSchema.optional(),
  pageSize: z.number().int().positive().max(100).default(20),
  pageToken: z.string().optional(),
  type: z.enum(['info', 'list']).optional(),
})

// Allowed file types for uploads (whitelist approach)
export const ALLOWED_MIME_TYPES = [
  // Documents
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
  
  // Images
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  
  // Videos
  'video/mp4',
  'video/webm',
  'video/ogg',
  'video/quicktime',
  
  // Audio
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  
  // Archives (be careful with these)
  'application/zip',
  'application/x-rar-compressed',
  'application/x-7z-compressed',
  
  // Code files
  'text/html',
  'text/css',
  'text/javascript',
  'application/json',
  'application/xml',
]

// Dangerous file extensions (blacklist approach - secondary check)
export const BLOCKED_EXTENSIONS = [
  '.exe', '.bat', '.cmd', '.com', '.pif', '.scr', '.vbs', '.js', '.jar',
  '.msi', '.dll', '.sys', '.drv', '.bin', '.sh', '.app', '.deb', '.rpm',
  '.apk', '.ipa', '.dmg', '.pkg', '.ps1', '.psm1', '.vb', '.reg',
]

/**
 * Validate file upload
 */
export function validateFileUpload(fileName: string, mimeType: string, fileSize: number) {
  // Check file size (100MB max)
  if (fileSize > 100 * 1024 * 1024) {
    return { valid: false, error: 'File size exceeds 100MB limit' }
  }

  // Check MIME type whitelist
  if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
    return { valid: false, error: `File type ${mimeType} is not allowed` }
  }

  // Check file extension blacklist
  const extension = fileName.substring(fileName.lastIndexOf('.')).toLowerCase()
  if (BLOCKED_EXTENSIONS.includes(extension)) {
    return { valid: false, error: `File extension ${extension} is not allowed for security reasons` }
  }

  // Check for suspicious file names
  if (fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
    return { valid: false, error: 'File name contains invalid characters' }
  }

  // Additional checks for specific file types
  if (mimeType.startsWith('text/html') || mimeType === 'text/javascript') {
    console.warn(`⚠️ Uploading potentially dangerous file type: ${mimeType} - ${fileName}`)
  }

  return { valid: true }
}

/**
 * Sanitize user input (remove potential XSS)
 */
export function sanitizeInput(input: string): string {
  return input
    .replace(/[<>]/g, '') // Remove angle brackets
    .replace(/javascript:/gi, '') // Remove javascript: protocol
    .replace(/on\w+=/gi, '') // Remove event handlers
    .trim()
}

/**
 * Validate and parse query parameters safely
 */
export function safeParseInt(value: string | null, defaultValue: number = 0): number {
  if (!value) return defaultValue
  const parsed = parseInt(value, 10)
  return isNaN(parsed) ? defaultValue : parsed
}

/**
 * Check if string contains SQL injection patterns
 */
export function detectSQLInjection(input: string): boolean {
  const sqlPatterns = [
    /(\b(SELECT|INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|EXEC|EXECUTE)\b)/gi,
    /(UNION.*SELECT)/gi,
    /(;.*--)/g,
    /('.*OR.*'.*=.*')/gi,
    /(--.*)/g,
    /(\bOR\b.*\d+.*=.*\d+)/gi,
  ]

  return sqlPatterns.some(pattern => pattern.test(input))
}

/**
 * Validate request origin (CSRF protection)
 */
export function validateOrigin(request: Request, allowedOrigins: string[]): boolean {
  const origin = request.headers.get('origin')
  const referer = request.headers.get('referer')
  
  if (!origin && !referer) {
    // Allow requests without origin (could be same-origin or API clients)
    return true
  }

  const requestOrigin = origin || new URL(referer!).origin
  
  return allowedOrigins.some(allowed => {
    if (allowed === '*') return true
    if (allowed.includes('*')) {
      const regex = new RegExp('^' + allowed.replace('*', '.*') + '$')
      return regex.test(requestOrigin)
    }
    return requestOrigin === allowed
  })
}
