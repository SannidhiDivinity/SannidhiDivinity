// SortOrderInput (03a spec Part B §2): the display-order field, a whole number, lower first. No drag control.
import { Input } from '@/components/ui/input';
import { messages } from '@/lib/i18n/messages/en';

export function SortOrderInput({ name = 'sortOrder', defaultValue = 0, error }: { name?: string; defaultValue?: number; error?: string }) {
  const t = messages.adminCatalogue;
  return (
    <Input
      label={t.sortOrderLabel}
      helper={t.sortOrderHelper}
      name={name}
      type="number"
      inputMode="numeric"
      step={1}
      defaultValue={String(defaultValue)}
      error={error}
      className="max-w-40"
    />
  );
}
