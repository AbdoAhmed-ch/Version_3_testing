"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import { AlertCircle, Check, CheckCircle2, ChevronDown, Info } from "lucide-react"
import { cn } from "@/lib/utils"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { CountryFlag } from "./CountryFlag"
import {
  CountryCode,
  CountryPhoneSpec,
  OTHER_COUNTRIES,
  PRIORITY_COUNTRIES,
  PhoneValidationResult,
  formatCountryConstraintSummary,
  getCountryPhoneSpec,
  getMaxInputLengthForCountry,
  parseInternationalPaste,
  sanitizePhoneDigits,
  validateMobileForCountry,
} from "@/lib/phone-validation"

interface PhoneNumberInputProps {
  id?: string
  label?: string
  labelClassName?: string
  countryCode: CountryCode
  value: string
  onCountryChange: (countryCode: CountryCode) => void
  onChange: (digits: string) => void
  forceShowError?: boolean
  disabled?: boolean
  required?: boolean
  onValidationChange?: (result: PhoneValidationResult) => void
}

function CountryOptionRow({
  spec,
  selected,
  onSelect,
}: {
  spec: CountryPhoneSpec
  selected: boolean
  onSelect: (code: CountryCode) => void
}) {
  return (
    <CommandItem
      value={`${spec.name} ${spec.code} ${spec.dialCode} ${spec.dialDigits}`}
      onSelect={() => onSelect(spec.code)}
      className={cn(
        "flex items-center gap-3 px-3 py-2.5 rounded-xl cursor-pointer transition-colors",
        selected
          ? "bg-primary/12 text-primary font-semibold data-[selected=true]:bg-primary/15 data-[selected=true]:text-primary"
          : "data-[selected=true]:bg-muted data-[selected=true]:text-foreground"
      )}
    >
      <CountryFlag countryCode={spec.code} title={spec.name} />
      <span className="flex-1 truncate text-sm">{spec.name}</span>
      <span className="text-xs font-mono tabular-nums text-muted-foreground shrink-0">
        {spec.dialCode}
      </span>
      {selected && <Check className="size-4 text-primary shrink-0" />}
    </CommandItem>
  )
}

export function PhoneNumberInput({
  id = "signup-phone-number",
  label = "Mobile Number",
  labelClassName = "text-primary text-[10px] font-black tracking-[0.3em] uppercase",
  countryCode,
  value,
  onCountryChange,
  onChange,
  forceShowError = false,
  disabled = false,
  required = true,
  onValidationChange,
}: PhoneNumberInputProps) {
  const [open, setOpen] = useState(false)
  const [touched, setTouched] = useState(false)
  const [nonDigitWarning, setNonDigitWarning] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const warningTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const spec = useMemo(
    () => getCountryPhoneSpec(countryCode) || PRIORITY_COUNTRIES[0],
    [countryCode]
  )

  const validation = useMemo(
    () => validateMobileForCountry(value, spec.code),
    [value, spec.code]
  )

  useEffect(() => {
    onValidationChange?.(validation)
  }, [validation, onValidationChange])

  useEffect(() => {
    return () => {
      if (warningTimerRef.current) clearTimeout(warningTimerRef.current)
    }
  }, [])

  const triggerNonDigitWarning = (msg: string) => {
    setNonDigitWarning(msg)
    if (warningTimerRef.current) clearTimeout(warningTimerRef.current)
    warningTimerRef.current = setTimeout(() => {
      setNonDigitWarning(null)
    }, 2600)
  }

  const maxInputLength = useMemo(
    () => getMaxInputLengthForCountry(spec.code, value),
    [spec.code, value]
  )

  const targetDisplayLength = useMemo(() => {
    if (spec.trunkPrefix === "0" && value.startsWith("0")) {
      return spec.maxLength + 1
    }
    return spec.maxLength
  }, [spec.trunkPrefix, spec.maxLength, value])

  const shouldShowError =
    !validation.valid &&
    (forceShowError ||
      (touched && value.length > 0) ||
      (value.length >= spec.minLength && !validation.valid))

  const handleSelectCountry = (nextCode: CountryCode) => {
    setOpen(false)
    onCountryChange(nextCode)
    const nextMax = getMaxInputLengthForCountry(nextCode, value)
    if (value.length > nextMax) {
      onChange(value.slice(0, nextMax))
    }
    requestAnimationFrame(() => {
      inputRef.current?.focus()
    })
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key.length === 1 && !/^[0-9]$/.test(e.key)) {
      e.preventDefault()
      triggerNonDigitWarning("Digits only (0-9) are allowed — letters and symbols are blocked.")
    }
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    if (/[^0-9]/.test(raw)) {
      triggerNonDigitWarning("Digits only (0-9) are allowed — non-numeric characters were removed.")
    } else if (nonDigitWarning) {
      setNonDigitWarning(null)
    }

    const strippedFirstPass = sanitizePhoneDigits(raw)
    const nextMax = getMaxInputLengthForCountry(spec.code, strippedFirstPass)
    const clamped = strippedFirstPass.slice(0, nextMax)
    onChange(clamped)
  }

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text")
    if (!pasted) return
    e.preventDefault()

    const parsedPaste = parseInternationalPaste(pasted, spec.code)
    if (!parsedPaste.localDigits) {
      triggerNonDigitWarning("Paste blocked: clipboard text did not contain valid digits (0-9).")
      return
    }

    if (parsedPaste.detectedInternational && parsedPaste.countryCode !== spec.code) {
      onCountryChange(parsedPaste.countryCode)
    }
    setTouched(true)
    onChange(parsedPaste.localDigits)
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id} className={labelClassName}>
          {label}
        </Label>
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          {spec.code} · Digits Only
        </span>
      </div>

      <div
        dir="ltr"
        className={cn(
          "flex h-14 w-full items-center rounded-2xl border bg-background transition-all",
          disabled && "opacity-50 pointer-events-none",
          nonDigitWarning || shouldShowError
            ? "border-red-500/80 ring-2 ring-red-500/15 focus-within:border-red-500 focus-within:ring-red-500/25"
            : validation.valid
              ? "border-emerald-500/70 ring-1 ring-emerald-500/15 focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20"
              : "border-border focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/20"
        )}
      >
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={disabled}
              aria-label={`Select country code, current: ${spec.name} ${spec.dialCode}`}
              className="flex h-full items-center gap-2 pl-3.5 pr-3 border-r border-border/80 rounded-l-2xl hover:bg-muted/60 focus:outline-none focus-visible:bg-muted/70 transition-colors shrink-0"
            >
              <CountryFlag countryCode={spec.code} title={spec.name} />
              <span className="text-sm font-bold font-mono tabular-nums text-foreground">
                {spec.dialCode}
              </span>
              <ChevronDown
                className={cn(
                  "size-3.5 text-muted-foreground transition-transform duration-200",
                  open && "rotate-180"
                )}
              />
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            sideOffset={6}
            className="w-[min(92vw,360px)] p-0 rounded-2xl border border-border bg-popover text-popover-foreground shadow-2xl overflow-hidden"
          >
            <Command className="bg-transparent">
              <CommandInput
                placeholder="Search country or code (e.g. Egypt, +20)..."
                className="h-11 text-sm"
              />
              <CommandList className="max-h-[280px] p-1.5">
                <CommandEmpty className="py-6 text-center text-sm text-muted-foreground">
                  No matching country found.
                </CommandEmpty>
                <CommandGroup heading="Popular Regions">
                  {PRIORITY_COUNTRIES.map((country) => (
                    <CountryOptionRow
                      key={country.code}
                      spec={country}
                      selected={country.code === spec.code}
                      onSelect={handleSelectCountry}
                    />
                  ))}
                </CommandGroup>
                <CommandGroup heading="All Countries">
                  {OTHER_COUNTRIES.map((country) => (
                    <CountryOptionRow
                      key={country.code}
                      spec={country}
                      selected={country.code === spec.code}
                      onSelect={handleSelectCountry}
                    />
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>

        <input
          ref={inputRef}
          id={id}
          type="tel"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="tel-national"
          dir="ltr"
          disabled={disabled}
          required={required}
          maxLength={maxInputLength}
          placeholder={`e.g. ${spec.placeholder}`}
          value={value}
          aria-invalid={shouldShowError || Boolean(nonDigitWarning)}
          aria-describedby={`${id}-helper`}
          onKeyDown={handleKeyDown}
          onChange={handleChange}
          onPaste={handlePaste}
          onBlur={() => setTouched(true)}
          className="flex-1 min-w-0 h-full bg-transparent px-4 text-sm font-mono tabular-nums tracking-wide text-foreground placeholder:text-muted-foreground/70 placeholder:font-sans placeholder:tracking-normal focus:outline-none"
        />

        <div className="pr-3.5 pl-1 flex items-center gap-2 shrink-0">
          <span
            className={cn(
              "text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-full border transition-colors",
              validation.valid
                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                : shouldShowError
                  ? "bg-red-500/10 text-red-500 border-red-500/30"
                  : "bg-muted/70 text-muted-foreground border-border/60"
            )}
          >
            {value.length}/{targetDisplayLength}
          </span>
          {validation.valid && (
            <CheckCircle2 className="size-4 text-emerald-500 shrink-0" aria-hidden="true" />
          )}
        </div>
      </div>

      <div
        id={`${id}-helper`}
        role="status"
        aria-live="polite"
        className="flex items-start gap-1.5 text-xs leading-snug pt-0.5"
      >
        {nonDigitWarning ? (
          <p className="flex items-start gap-1.5 text-amber-600 dark:text-amber-400 font-medium">
            <AlertCircle className="size-3.5 mt-0.5 shrink-0" />
            <span>{nonDigitWarning}</span>
          </p>
        ) : shouldShowError ? (
          <p className="flex items-start gap-1.5 text-red-500 font-medium">
            <AlertCircle className="size-3.5 mt-0.5 shrink-0" />
            <span>{validation.error}</span>
          </p>
        ) : validation.valid ? (
          <p className="flex items-start gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
            <CheckCircle2 className="size-3.5 mt-0.5 shrink-0" />
            <span>
              Valid {spec.name} mobile:{" "}
              <span dir="ltr" className="font-mono font-semibold">
                {validation.e164}
              </span>
            </span>
          </p>
        ) : (
          <p className="flex items-start gap-1.5 text-muted-foreground">
            <Info className="size-3.5 mt-0.5 shrink-0" />
            <span>
              {spec.name} (<span dir="ltr">{spec.dialCode}</span>) ·{" "}
              {formatCountryConstraintSummary(spec)}
            </span>
          </p>
        )}
      </div>
    </div>
  )
}
