import assert from "node:assert"
import {
  COUNTRY_PHONE_SPECS,
  formatCountryConstraintSummary,
  getCountryPhoneSpec,
  getMaxInputLengthForCountry,
  parseInternationalPaste,
  sanitizePhoneDigits,
  validateMobileForCountry,
  validateServerPhoneInput,
} from "../phone-validation"
import { createUserRequestSchema, phoneSchema, usernameSchema } from "../validation"

export function runPhoneValidationTests() {
  // 1. Metadata integrity check across all supported countries
  assert.ok(COUNTRY_PHONE_SPECS.length >= 240, "Expected full global country spec catalog")
  assert.strictEqual(COUNTRY_PHONE_SPECS[0].code, "EG", "Egypt should be first priority region")

  const egyptSpec = getCountryPhoneSpec("EG")!
  assert.strictEqual(egyptSpec.dialCode, "+20")
  assert.deepStrictEqual(egyptSpec.nationalLengths, [10])
  assert.strictEqual(egyptSpec.trunkPrefix, "0")
  assert.strictEqual(formatCountryConstraintSummary(egyptSpec), "10 digits (or 11 starting with 0)")

  // 2. Prototype pollution / invalid country guards
  assert.strictEqual(getCountryPhoneSpec("__proto__"), undefined)
  assert.strictEqual(getCountryPhoneSpec("constructor"), undefined)
  assert.strictEqual(validateMobileForCountry("1012345678", "__proto__").valid, false)

  // 3. Egypt (+20) strict mobile constraints
  const egNoZero = validateMobileForCountry("1012345678", "EG")
  assert.strictEqual(egNoZero.valid, true)
  assert.strictEqual(egNoZero.e164, "+201012345678")

  const egWithZero = validateMobileForCountry("01012345678", "EG")
  assert.strictEqual(egWithZero.valid, true)
  assert.strictEqual(egWithZero.e164, "+201012345678")

  for (const validEg of ["01112345678", "01223456789", "01551234567", "1551234567"]) {
    assert.strictEqual(validateMobileForCountry(validEg, "EG").valid, true, `Expected valid EG mobile: ${validEg}`)
  }

  // Reject invalid EG prefixes, landlines, short/long, and repeated country codes
  assert.strictEqual(validateMobileForCountry("01312345678", "EG").valid, false, "013 is not an EG carrier")
  assert.strictEqual(validateMobileForCountry("035432100", "EG").valid, false, "Alexandria landline must fail mobile-only check")
  assert.strictEqual(validateMobileForCountry("0101234567", "EG").errorCode, "TOO_SHORT")
  assert.strictEqual(validateMobileForCountry("010123456789", "EG").errorCode, "TOO_LONG")
  assert.strictEqual(validateMobileForCountry("201012345678", "EG").errorCode, "REPEATED_COUNTRY_CODE")
  assert.strictEqual(getMaxInputLengthForCountry("EG", "10"), 10)
  assert.strictEqual(getMaxInputLengthForCountry("EG", "010"), 11)

  // 4. Strictly digits-only security enforcement (blocks letters, spaces, '+', SQLi, XSS, Arabic-Indic digits)
  for (const malicious of [
    "0101234567a",
    "010 1234 5678",
    "+201012345678",
    "010-1234-5678",
    "٠١٠١٢٣٤٥٦٧٨",
    "01012345' OR '1'='1",
    "<script>alert(1)</script>",
    "01012345678\u202E",
  ]) {
    const res = validateMobileForCountry(malicious, "EG")
    assert.strictEqual(res.valid, false, `Must reject non-digit input: ${malicious}`)
    assert.strictEqual(res.errorCode, "NON_DIGITS")
  }
  assert.strictEqual(sanitizePhoneDigits("+20 (010) 123-45678abc"), "2001012345678")

  // 5. Arab Gulf & International country constraints
  assert.strictEqual(validateMobileForCountry("501234567", "SA").e164, "+966501234567")
  assert.strictEqual(validateMobileForCountry("0501234567", "SA").e164, "+966501234567")
  assert.strictEqual(validateMobileForCountry("112345678", "SA").valid, false, "Saudi landline must fail")
  assert.strictEqual(validateMobileForCountry("401234567", "SA").valid, false, "Saudi mobile must start with 5")

  assert.strictEqual(validateMobileForCountry("501234567", "AE").e164, "+971501234567")
  assert.strictEqual(validateMobileForCountry("50012345", "KW").e164, "+96550012345")
  assert.strictEqual(validateMobileForCountry("050012345", "KW").valid, false, "Kuwait does not allow leading 0")
  assert.strictEqual(validateMobileForCountry("33123456", "QA").e164, "+97433123456")

  // Shared +1 calling code country isolation (US vs Canada)
  assert.strictEqual(validateMobileForCountry("4155552671", "US").e164, "+14155552671")
  assert.strictEqual(validateMobileForCountry("4165550123", "US").errorCode, "WRONG_COUNTRY_PREFIX")
  assert.strictEqual(validateMobileForCountry("4165550123", "CA").e164, "+14165550123")

  // Germany / UK / France / Italy
  assert.strictEqual(validateMobileForCountry("7400123456", "GB").e164, "+447400123456")
  assert.strictEqual(validateMobileForCountry("07400123456", "GB").e164, "+447400123456")
  assert.strictEqual(validateMobileForCountry("612345678", "FR").e164, "+33612345678")
  assert.strictEqual(validateMobileForCountry("15123456789", "DE").e164, "+4915123456789")
  assert.strictEqual(validateMobileForCountry("3123456789", "IT").e164, "+393123456789")
  assert.strictEqual(validateMobileForCountry("312345678", "IT").valid, false)

  // 6. Smart paste extraction (bounded & accurate)
  const pastedEg = parseInternationalPaste("+20 101-234-5678", "US")
  assert.strictEqual(pastedEg.countryCode, "EG")
  assert.strictEqual(pastedEg.localDigits, "1012345678")
  assert.strictEqual(pastedEg.detectedInternational, true)

  const pastedSa00 = parseInternationalPaste("00966 50 123 4567", "EG")
  assert.strictEqual(pastedSa00.countryCode, "SA")
  assert.strictEqual(pastedSa00.localDigits, "501234567")

  // 7. Server-side strict contract validation (anti-spoofing)
  assert.strictEqual(
    validateServerPhoneInput({ phoneNumber: "+201012345678", phoneCountry: "EG" }).e164,
    "+201012345678"
  )
  assert.strictEqual(
    validateServerPhoneInput({ phoneNumber: "+966501234567", phoneCountry: "EG" }).valid,
    false,
    "Must reject E.164 dial code mismatch against selected phone_country"
  )
  assert.strictEqual(
    validateServerPhoneInput({ phoneNumber: "+201312345678", phoneCountry: "EG" }).valid,
    false,
    "Must reject invalid carrier E.164 even when syntax is +20..."
  )
  assert.strictEqual(
    validateServerPhoneInput({ phoneNumber: "01012345678<script>", phoneCountry: "EG" }).valid,
    false
  )
  assert.strictEqual(
    validateServerPhoneInput({ phoneNumber: "+20 1012345678", phoneCountry: "EG" }).valid,
    false,
    "Server must reject whitespace inside E.164 string"
  )

  // 8. Zod Signup & Security Schemas
  assert.strictEqual(phoneSchema.safeParse("+201012345678").success, true)
  assert.strictEqual(phoneSchema.safeParse("+201312345678").success, false)
  assert.strictEqual(phoneSchema.safeParse("0101234567a").success, false)

  assert.strictEqual(usernameSchema.safeParse("Levi Ackerman").success, true)
  assert.strictEqual(usernameSchema.safeParse("<script>alert(1)</script>").success, false)
  assert.strictEqual(usernameSchema.safeParse("admin OR 1=1--").success, false)

  const validHash = "$2b$12$abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQ"
  const validPayload = createUserRequestSchema.safeParse({
    username: "Ahmed Khaled",
    phone_number: "+201012345678",
    phone_country: "EG",
    pass: validHash,
    specialization: "Cyber Security",
    age: 20,
    current_level: 2,
    email: "ahmed@example.com",
    auth_id: "550e8400-e29b-41d4-a716-446655440000",
  })
  assert.strictEqual(validPayload.success, true)

  // Reject unhashed password / invalid specialization / out-of-bounds level
  assert.strictEqual(
    createUserRequestSchema.safeParse({
      username: "Ahmed Khaled",
      phone_number: "+201012345678",
      phone_country: "EG",
      pass: "plaintext123",
      specialization: "Cyber Security",
      age: 20,
      current_level: 2,
      auth_id: "550e8400-e29b-41d4-a716-446655440000",
    }).success,
    false
  )
  assert.strictEqual(
    createUserRequestSchema.safeParse({
      username: "Ahmed Khaled",
      phone_number: "+201012345678",
      phone_country: "EG",
      pass: validHash,
      specialization: "SuperAdminHack",
      age: 20,
      current_level: 9,
      auth_id: "550e8400-e29b-41d4-a716-446655440000",
    }).success,
    false
  )
}

runPhoneValidationTests()
console.log("All phone validation & security tests passed!")
