-- ============================================================================
-- Migration: Enforce E.164 Phone Format on public.chameleons
-- Description:
--   Ensures all new and updated non-empty phone_number values conform strictly
--   to E.164 international format (+<country_code><digits>), matching the
--   server-side validation applied during account signup.
--   Uses NOT VALID so existing historical rows remain undisturbed.
-- ============================================================================

ALTER TABLE public.chameleons
DROP CONSTRAINT IF EXISTS chameleons_phone_number_e164_check;

ALTER TABLE public.chameleons
ADD CONSTRAINT chameleons_phone_number_e164_check
CHECK (
  phone_number IS NULL
  OR phone_number ~ '^\+[1-9][0-9]{6,14}$'
) NOT VALID;
