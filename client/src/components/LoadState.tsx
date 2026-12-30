import { Button } from './Button.tsx';
import { FormError } from './fields.tsx';

export function LoadState({ error, onRetry }: { error: string; onRetry(): void }) {
  if (!error) return <p className="text-braun-leise">Einen Moment …</p>;
  return (
    <div className="flex flex-col gap-4">
      <FormError message={error} />
      <Button look="secondary" onClick={onRetry}>
        Noch einmal versuchen
      </Button>
    </div>
  );
}
