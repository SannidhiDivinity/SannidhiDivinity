// Server-only sign-in settings (plan step 11). The resend countdown matches Supabase's per-user
// email OTP interval: 60 s on hosted projects (default); CI sets OTP_RESEND_SECONDS=2.
import 'server-only';

const DEFAULT_RESEND_SECONDS = 60;

export function otpResendSeconds(): number {
  const raw = Number(process.env.OTP_RESEND_SECONDS);
  return Number.isInteger(raw) && raw >= 0 && raw <= 3600 ? raw : DEFAULT_RESEND_SECONDS;
}
