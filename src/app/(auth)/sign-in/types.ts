// Result shape of the sign-in server actions (spec §5.3).
export type AuthActionError = {
  code: 'VALIDATION_FAILED' | 'RATE_LIMITED' | 'INTERNAL';
  message: string;
  fieldErrors?: Partial<Record<'email' | 'token', string[]>>;
};

export type AuthActionResult = { ok: true } | { error: AuthActionError };
