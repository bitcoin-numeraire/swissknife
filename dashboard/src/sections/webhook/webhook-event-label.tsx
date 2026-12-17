import { useTranslate } from 'src/locales';

import { Label } from 'src/components/label';

export function WebhookEventName({ event }: { event: string }) {
  const { t } = useTranslate();
  return t(`webhook.event_names.${event.replace('.', '_')}`, { defaultValue: event });
}

export function WebhookEventLabel({ event }: { event: string }) {
  return (
    <Label
      color="info"
      title={event}
      sx={{ whiteSpace: 'normal', height: 'auto', minHeight: 24, py: 0.5 }}
    >
      <WebhookEventName event={event} />
    </Label>
  );
}
