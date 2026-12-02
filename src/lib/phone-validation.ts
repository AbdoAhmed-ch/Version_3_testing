import parsePhoneNumberFromString, {
  CountryCode,
  getCountries,
  getCountryCallingCode,
  getExampleNumber,
  isSupportedCountry,
} from "libphonenumber-js/mobile"
import mobileMetadata from "libphonenumber-js/metadata.mobile.json"
import mobileExamples from "libphonenumber-js/examples.mobile.json"

export type { CountryCode }

export interface CountryPhoneSpec {
  code: CountryCode
  name: string
  dialCode: string
  dialDigits: string
  trunkPrefix: string | null
  nationalLengths: number[]
  minLength: number
  maxLength: number
  exampleDigits: string
  placeholder: string
  priority: boolean
}

export type PhoneValidationErrorCode =
  | "INVALID_COUNTRY"
  | "EMPTY"
  | "NON_DIGITS"
  | "REPEATED_COUNTRY_CODE"
  | "TOO_SHORT"
  | "TOO_LONG"
  | "WRONG_COUNTRY_PREFIX"
  | "INVALID_MOBILE_PREFIX"
  | "INVALID_E164"

export interface PhoneValidationResult {
  valid: boolean
  e164?: string
  nationalNumber?: string
  countryCode?: CountryCode
  dialCode?: string
  error?: string
  errorCode?: PhoneValidationErrorCode
}

const MAX_RAW_DIGITS_BOUND = 20
const MAX_PASTE_LENGTH_BOUND = 32
const ASCII_DIGITS_REGEX = /^[0-9]+$/
const E164_REGEX = /^\+[1-9][0-9]{6,14}$/

// Priority MENA & international countries displayed first in the picker
const PRIORITY_COUNTRY_ORDER: readonly CountryCode[] = [
  "EG",
  "SA",
  "AE",
  "KW",
  "QA",
  "BH",
  "OM",
  "JO",
  "PS",
  "LB",
  "IQ",
  "SY",
  "YE",
  "LY",
  "TN",
  "DZ",
  "MA",
  "SD",
  "US",
  "GB",
  "CA",
  "DE",
  "FR",
  "TR",
  "IN",
]

const PRIORITY_RANK = new Map<CountryCode, number>(
  PRIORITY_COUNTRY_ORDER.map((code, index) => [code, index])
)

// Supplemental carrier/prefix hints for high-frequency regions
const COUNTRY_PREFIX_HINTS: Partial<Record<CountryCode, string>> = {
  EG: "Egyptian mobile numbers start with 10, 11, 12, or 15 (or 010, 011, 012, 015).",
  SA: "Saudi mobile numbers must start with 5 (or 05).",
  AE: "UAE mobile numbers must start with 50, 52, 54, 55, 56, or 58 (or 05x).",
  KW: "Kuwait mobile numbers are 8 digits without a leading 0.",
  QA: "Qatar mobile numbers must be 8 digits starting with 3, 5, 6, or 7.",
  BH: "Bahrain mobile numbers must be 8 digits starting with 3 or 6.",
  OM: "Oman mobile numbers must be 8 digits starting with 7 or 9.",
  JO: "Jordan mobile numbers must start with 77, 78, or 79 (or 07x).",
  PS: "Palestine mobile numbers must start with 56 or 59 (or 056 / 059).",
  FR: "French mobile numbers must start with 6 or 7 (or 06 / 07).",
  DE: "German mobile numbers must start with 15, 16, or 17 (or 015 / 016 / 017).",
  GB: "UK mobile numbers must start with 7 (or 07).",
}

const regionDisplayNames =
  typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["en"], { type: "region" })
    : null

function resolveCountryName(code: CountryCode): string {
  try {
    return regionDisplayNames?.of(code) || code
  } catch {
    return code
  }
}

function buildCountrySpecs(): {
  list: CountryPhoneSpec[]
  map: Record<string, CountryPhoneSpec>
} {
  const specs: CountryPhoneSpec[] = []
  const map: Record<string, CountryPhoneSpec> = Object.create(null)

  for (const code of getCountries()) {
    const entry = mobileMetadata.countries[code]
    if (!entry) continue

    const dialDigits = getCountryCallingCode(code)
    const trunkPrefix = typeof entry[5] === "string" ? entry[5] : null
    const fallbackLengths = Array.isArray(entry[3]) ? (entry[3] as number[]) : [7, 15]
    const typeBlock = entry[11]
    const mobileEntry = Array.isArray(typeBlock) ? typeBlock[1] || typeBlock[0] : null
    const mobileLengthsRaw =
      mobileEntry && Array.isArray(mobileEntry[1]) && mobileEntry[1].length > 0
        ? (mobileEntry[1] as number[])
        : fallbackLengths

    const nationalLengths = Array.from(new Set(mobileLengthsRaw)).sort((a, b) => a - b)
    const minLength = Math.min(...nationalLengths)
    const maxLength = Math.max(...nationalLengths)

    const example = getExampleNumber(code, mobileExamples)
    const exampleDigits = example?.nationalNumber || "1".repeat(minLength)

    const spec: CountryPhoneSpec = {
      code,
      name: resolveCountryName(code),
      dialCode: `+${dialDigits}`,
      dialDigits,
      trunkPrefix,
      nationalLengths,
      minLength,
      maxLength,
      exampleDigits,
      placeholder: exampleDigits,
      priority: PRIORITY_RANK.has(code),
    }

    specs.push(spec)
    map[code] = spec
  }

  specs.sort((a, b) => {
    const rankA = PRIORITY_RANK.get(a.code)
    const rankB = PRIORITY_RANK.get(b.code)
    if (rankA !== undefined && rankB !== undefined) return rankA - rankB
    if (rankA !== undefined) return -1
    if (rankB !== undefined) return 1
    return a.name.localeCompare(b.name)
  })

  return { list: specs, map }
}

const { list: ALL_COUNTRIES, map: COUNTRY_SPECS_MAP } = buildCountrySpecs()

export const COUNTRY_PHONE_SPECS: readonly CountryPhoneSpec[] = ALL_COUNTRIES
export const PRIORITY_COUNTRIES: readonly CountryPhoneSpec[] = ALL_COUNTRIES.filter((c) => c.priority)
export const OTHER_COUNTRIES: readonly CountryPhoneSpec[] = ALL_COUNTRIES.filter((c) => !c.priority)

/**
 * Safely retrieve a country phone specification by ISO 3166-1 alpha-2 code.
 * Guards against prototype keys (__proto__, constructor, etc.).
 */
export function getCountryPhoneSpec(countryCode: string): CountryPhoneSpec | undefined {
  if (typeof countryCode !== "string") return undefined
  const normalized = countryCode.trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(normalized)) return undefined
  if (!Object.prototype.hasOwnProperty.call(COUNTRY_SPECS_MAP, normalized)) return undefined
  return COUNTRY_SPECS_MAP[normalized]
}

/**
 * Strip every non-ASCII-digit character from an input string.
 * Prevents letters, Unicode homoglyphs, whitespace, symbols, and bidi control chars.
 */
export function sanitizePhoneDigits(input: string, maxLen = MAX_RAW_DIGITS_BOUND): string {
  if (typeof input !== "string") return ""
  return input.replace(/[^0-9]/g, "").slice(0, maxLen)
}

/**
 * Compute maximum allowed characters in the digits-only national input field
 * for the selected country (accounts for optional trunk '0' where supported).
 */
export function getMaxInputLengthForCountry(countryCode: CountryCode, currentDigits = ""): number {
  const spec = getCountryPhoneSpec(countryCode)
  if (!spec) return 15
  if (spec.trunkPrefix === "0" && currentDigits.startsWith("0")) {
    return spec.maxLength + 1
  }
  return spec.maxLength
}

/**
 * Return concise human-readable digit-length requirement text for a country.
 */
export function formatCountryConstraintSummary(spec: CountryPhoneSpec): string {
  const lengthLabel =
    spec.minLength === spec.maxLength
      ? `${spec.minLength} digits`
      : `${spec.minLength}–${spec.maxLength} digits`

  if (spec.trunkPrefix === "0") {
    return `${lengthLabel} (or ${spec.minLength === spec.maxLength ? spec.minLength + 1 : `${spec.minLength + 1}–${spec.maxLength + 1}`} starting with 0)`
  }
  return `${lengthLabel} (no leading 0)`
}

/**
 * Compute expected raw lengths given whether the user typed a leading trunk '0'.
 */
function getExpectedRawLengths(spec: CountryPhoneSpec, rawDigits: string): number[] {
  if (spec.trunkPrefix === "0" && rawDigits.startsWith("0")) {
    return spec.nationalLengths.map((len) => len + 1)
  }
  return spec.nationalLengths
}

/**
 * Detect whether the user pasted an international number (+20... or 00966...)
 * and extract the matched country + local digits cleanly.
 */
export function parseInternationalPaste(
  rawText: string,
  fallbackCountry: CountryCode
): { countryCode: CountryCode; localDigits: string; detectedInternational: boolean } {
  if (typeof rawText !== "string") {
    return { countryCode: fallbackCountry, localDigits: "", detectedInternational: false }
  }

  // Cap paste input length strictly before any parsing to prevent DoS
  const trimmed = rawText.trim().slice(0, MAX_PASTE_LENGTH_BOUND)

  // Only attempt international country auto-detection when explicitly formatted with + or 00
  const looksInternational = trimmed.startsWith("+") || trimmed.startsWith("00")
  if (looksInternational) {
    const normalizedPrefix = trimmed.startsWith("00")
      ? `+${trimmed.slice(2).replace(/[^0-9]/g, "")}`
      : `+${trimmed.slice(1).replace(/[^0-9]/g, "")}`

    if (/^\+[1-9][0-9]{4,14}$/.test(normalizedPrefix)) {
      const parsed = parsePhoneNumberFromString(normalizedPrefix)
      if (parsed && parsed.country && getCountryPhoneSpec(parsed.country)) {
        const spec = getCountryPhoneSpec(parsed.country)!
        const maxLen = getMaxInputLengthForCountry(spec.code, parsed.nationalNumber)
        return {
          countryCode: spec.code,
          localDigits: sanitizePhoneDigits(parsed.nationalNumber, maxLen),
          detectedInternational: true,
        }
      }
    }
  }

  const cleanDigits = sanitizePhoneDigits(trimmed, MAX_RAW_DIGITS_BOUND)
  const fallbackSpec = getCountryPhoneSpec(fallbackCountry)
  // If someone pasted <dialDigits><nationalDigits> directly without '+'
  if (fallbackSpec && cleanDigits.startsWith(fallbackSpec.dialDigits)) {
    const withoutDial = cleanDigits.slice(fallbackSpec.dialDigits.length)
    if (fallbackSpec.nationalLengths.includes(withoutDial.length)) {
      return {
        countryCode: fallbackCountry,
        localDigits: withoutDial,
        detectedInternational: true,
      }
    }
  }

  const maxLen = getMaxInputLengthForCountry(fallbackCountry, cleanDigits)
  return {
    countryCode: fallbackCountry,
    localDigits: cleanDigits.slice(0, maxLen),
    detectedInternational: false,
  }
}

/**
 * Strictly validate a digits-only local/national mobile number against a specific country's rules.
 * Used identically by both the React UI and server API endpoints.
 */
export function validateMobileForCountry(
  rawInput: string,
  countryCodeInput: string
): PhoneValidationResult {
  const spec = getCountryPhoneSpec(countryCodeInput)
  if (!spec || !isSupportedCountry(spec.code)) {
    return {
      valid: false,
      errorCode: "INVALID_COUNTRY",
      error: "Selected country code is not supported.",
    }
  }

  if (typeof rawInput !== "string") {
    return {
      valid: false,
      errorCode: "NON_DIGITS",
      error: "Phone number must contain digits only (0-9).",
    }
  }

  if (rawInput.length === 0) {
    return {
      valid: false,
      errorCode: "EMPTY",
      error: "Mobile number is required.",
    }
  }

  if (rawInput.length > 64) {
    return {
      valid: false,
      errorCode: "TOO_LONG",
      error: `Phone number exceeds maximum length for ${spec.name} (${spec.dialCode}).`,
    }
  }

  // Strictly enforce ASCII digits 0-9 only (no spaces, '+', dashes, letters, Arabic-Indic, or control chars)
  if (!ASCII_DIGITS_REGEX.test(rawInput)) {
    return {
      valid: false,
      errorCode: "NON_DIGITS",
      error: "Enter digits only (0-9). Spaces, letters, '+' and symbols are not allowed.",
    }
  }

  if (rawInput.length > MAX_RAW_DIGITS_BOUND) {
    return {
      valid: false,
      errorCode: "TOO_LONG",
      error: `Phone number exceeds maximum length for ${spec.name} (${spec.dialCode}).`,
    }
  }

  const expectedRawLengths = getExpectedRawLengths(spec, rawInput)
  const expectedMin = Math.min(...expectedRawLengths)
  const expectedMax = Math.max(...expectedRawLengths)

  // Detect repeated country code like typing "201012345678" when +20 is already selected
  if (
    !rawInput.startsWith("0") &&
    rawInput.startsWith(spec.dialDigits) &&
    rawInput.length > spec.maxLength
  ) {
    const rest = rawInput.slice(spec.dialDigits.length)
    if (
      spec.nationalLengths.includes(rest.length) ||
      (spec.trunkPrefix === "0" && rest.startsWith("0") && spec.nationalLengths.includes(rest.length - 1))
    ) {
      return {
        valid: false,
        errorCode: "REPEATED_COUNTRY_CODE",
        error: `Do not include the country code (${spec.dialCode}) again — enter only your local mobile digits.`,
      }
    }
  }

  if (rawInput.length < expectedMin) {
    const displayExample =
      spec.trunkPrefix === "0" && rawInput.startsWith("0")
        ? `0${spec.exampleDigits}`
        : spec.exampleDigits
    return {
      valid: false,
      errorCode: "TOO_SHORT",
      error: `Too short for ${spec.name} (${spec.dialCode}): needs ${
        expectedMin === expectedMax ? `${expectedMin} digits` : `${expectedMin}–${expectedMax} digits`
      } (e.g. ${displayExample}).`,
    }
  }

  if (rawInput.length > expectedMax) {
    return {
      valid: false,
      errorCode: "TOO_LONG",
      error: `Too long for ${spec.name} (${spec.dialCode}): maximum ${expectedMax} digits allowed${
        spec.trunkPrefix === "0" && !rawInput.startsWith("0")
          ? ` without leading 0 (${spec.maxLength + 1} with leading 0)`
          : ""
      }.`,
    }
  }

  if (!expectedRawLengths.includes(rawInput.length)) {
    return {
      valid: false,
      errorCode: "INVALID_MOBILE_PREFIX",
      error: `Invalid digit length for ${spec.name} (${spec.dialCode}). Expected ${formatCountryConstraintSummary(spec)}.`,
    }
  }

  const parsed = parsePhoneNumberFromString(rawInput, spec.code)
  if (!parsed) {
    return {
      valid: false,
      errorCode: "INVALID_MOBILE_PREFIX",
      error: `Invalid mobile number format for ${spec.name} (${spec.dialCode}).`,
    }
  }

  // Enforce strict regional territory binding for shared calling codes (e.g. +1 US vs CA/JM)
  const possibleCountries = parsed.getPossibleCountries()
  const belongsToSelectedCountry =
    parsed.country === spec.code ||
    (!parsed.country && possibleCountries.includes(spec.code))

  if (!belongsToSelectedCountry) {
    const detectedName = parsed.country ? resolveCountryName(parsed.country) : "another country"
    return {
      valid: false,
      errorCode: "WRONG_COUNTRY_PREFIX",
      error: `This number belongs to ${detectedName} (${spec.dialCode}), not ${spec.name}. Please select the matching country.`,
    }
  }

  if (parsed.countryCallingCode !== spec.dialDigits) {
    return {
      valid: false,
      errorCode: "WRONG_COUNTRY_PREFIX",
      error: `Number does not match country code ${spec.dialCode} (${spec.name}).`,
    }
  }

  // Enforce strict per-country mobile numbering plan (prefixes + carrier allocations + length)
  if (!parsed.isValid() || !spec.nationalLengths.includes(parsed.nationalNumber.length)) {
    const customHint = COUNTRY_PREFIX_HINTS[spec.code]
    const displayExample =
      spec.trunkPrefix === "0" && rawInput.startsWith("0")
        ? `0${spec.exampleDigits}`
        : spec.exampleDigits

    return {
      valid: false,
      errorCode: "INVALID_MOBILE_PREFIX",
      error: customHint
        ? `Invalid mobile number for ${spec.name} (${spec.dialCode}). ${customHint}`
        : `Not a valid ${spec.name} (${spec.dialCode}) mobile number (e.g. ${displayExample}).`,
    }
  }

  if (!E164_REGEX.test(parsed.number)) {
    return {
      valid: false,
      errorCode: "INVALID_E164",
      error: "Phone number could not be normalized to valid international E.164 format.",
    }
  }

  return {
    valid: true,
    e164: parsed.number,
    nationalNumber: parsed.nationalNumber,
    countryCode: spec.code,
    dialCode: spec.dialCode,
  }
}

/**
 * Server-side strict validator for signup API payloads.
 * Accepts either E.164 (`+201012345678`) or local digits (`01012345678`) along with
 * an explicit `phoneCountry` ISO code, and verifies everything server-side so
 * tampered client requests cannot bypass country or digits-only constraints.
 */
export function validateServerPhoneInput(input: {
  phoneNumber: unknown
  phoneCountry?: unknown
}): PhoneValidationResult {
  const { phoneNumber, phoneCountry } = input

  if (typeof phoneNumber !== "string" || phoneNumber.length === 0 || phoneNumber.length > 22) {
    return {
      valid: false,
      errorCode: "EMPTY",
      error: "A valid phone number is required.",
    }
  }

  // Reject any whitespace, control chars, letters, quotes, angle brackets, etc.
  if (!/^\+?[0-9]+$/.test(phoneNumber)) {
    return {
      valid: false,
      errorCode: "NON_DIGITS",
      error: "Phone number must contain only digits (or leading '+' for E.164 format).",
    }
  }

  if (typeof phoneCountry !== "string" || !phoneCountry.trim()) {
    // If phoneCountry was omitted, require strict E.164 and validate against inferred country
    if (!E164_REGEX.test(phoneNumber)) {
      return {
        valid: false,
        errorCode: "INVALID_COUNTRY",
        error: "Country code and valid international mobile number are required.",
      }
    }
    const parsed = parsePhoneNumberFromString(phoneNumber)
    if (!parsed || !parsed.country || !parsed.isValid()) {
      return {
        valid: false,
        errorCode: "INVALID_MOBILE_PREFIX",
        error: "Invalid international mobile phone number.",
      }
    }
    return validateMobileForCountry(parsed.nationalNumber, parsed.country)
  }

  const spec = getCountryPhoneSpec(phoneCountry)
  if (!spec) {
    return {
      valid: false,
      errorCode: "INVALID_COUNTRY",
      error: "Invalid or unsupported country code.",
    }
  }

  // When formatted as E.164 (`+201012345678`), verify dial code matches phoneCountry exactly
  if (phoneNumber.startsWith("+")) {
    if (!E164_REGEX.test(phoneNumber)) {
      return {
        valid: false,
        errorCode: "INVALID_E164",
        error: "Invalid E.164 phone number format.",
      }
    }
    if (!phoneNumber.startsWith(spec.dialCode)) {
      return {
        valid: false,
        errorCode: "WRONG_COUNTRY_PREFIX",
        error: `Phone number dial code does not match selected country ${spec.name} (${spec.dialCode}).`,
      }
    }
    const nationalPart = phoneNumber.slice(spec.dialCode.length)
    return validateMobileForCountry(nationalPart, spec.code)
  }

  // Otherwise validate raw national digits strictly against the declared country
  return validateMobileForCountry(phoneNumber, spec.code)
}
