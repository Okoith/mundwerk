/** Something is new. What it means has to be in the name of the link as well. */
export function NewsDot({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" data-testid="news-dot" className={`size-4 rounded-full border-2 border-creme bg-rot ${className}`} />;
}
