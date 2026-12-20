// Sign-in input validation (spec §5.2, AC-4, FR-2). Zod v4.
import { z } from 'zod';

export const RequestOtpInput = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  next: z.string().max(512).optional(),
});
export type RequestOtpInput = z.infer<typeof RequestOtpInput>;

export const VerifyOtpInput = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  token: z.string().regex(/^\d{6}$/),
});
export type VerifyOtpInput = z.infer<typeof VerifyOtpInput>;
