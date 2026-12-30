import { EmptyState } from '../components/EmptyState.tsx';
import { Page } from '../components/Page.tsx';

interface PlaceholderPageProps {
  title: string;
  message: string;
  text: string;
}

export function PlaceholderPage({ title, message, text }: PlaceholderPageProps) {
  return (
    <Page title={title}>
      <EmptyState title={message}>{text}</EmptyState>
    </Page>
  );
}
