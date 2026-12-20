import { AlertIcon } from '@/components/ui/icons';

/** Form-level error (Part B §4): role="alert", icon + text, never colour alone. */
export function FormAlert({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-control border-l-4 border-error bg-error-bg p-3 text-body text-ink-900">
      <AlertIcon width={20} height={20} className="mt-0.5 shrink-0 text-error" />
      <p>{message}</p>
    </div>
  );
}
