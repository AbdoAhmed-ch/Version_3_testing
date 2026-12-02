"use client"

import React from "react"
import * as Flags from "country-flag-icons/react/3x2"
import { Globe } from "lucide-react"
import { cn } from "@/lib/utils"

interface CountryFlagProps {
  countryCode: string
  className?: string
  title?: string
}

export function CountryFlag({ countryCode, className, title }: CountryFlagProps) {
  const normalized = countryCode?.toUpperCase?.() as keyof typeof Flags
  const FlagComponent = Object.prototype.hasOwnProperty.call(Flags, normalized)
    ? (Flags[normalized] as React.ComponentType<React.SVGAttributes<SVGSVGElement>>)
    : null

  if (!FlagComponent) {
    return (
      <span
        className={cn(
          "inline-flex items-center justify-center w-6 h-4 rounded-[3px] bg-muted text-muted-foreground border border-border/60 shrink-0",
          className
        )}
        title={title}
        aria-hidden="true"
      >
        <Globe className="size-3" />
      </span>
    )
  }

  return (
    <span
      className={cn(
        "inline-flex items-center justify-center w-6 h-4 rounded-[3px] overflow-hidden ring-1 ring-black/15 dark:ring-white/15 shadow-xs shrink-0 bg-muted/40",
        className
      )}
      title={title}
      aria-hidden={!title}
    >
      <FlagComponent className="w-full h-full object-cover block" />
    </span>
  )
}
