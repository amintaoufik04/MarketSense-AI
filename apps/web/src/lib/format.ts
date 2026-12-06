const UTC = 'UTC';

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function formatLongDate(value: Date) {
  return capitalize(
    new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(value),
  );
}

export function formatUtcTime(value: string | Date) {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: UTC,
  }).format(date)} ${UTC}`;
}

export function formatUtcDateTime(value: string | Date) {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: UTC,
  }).format(date)} ${UTC}`;
}

export function formatShortDate(value: string) {
  const date = new Date(`${value}T12:00:00Z`);
  return capitalize(
    new Intl.DateTimeFormat('fr-FR', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      timeZone: UTC,
    }).format(date),
  );
}

export function formatRelativeMinutes(value: string) {
  const diffMs = Date.now() - new Date(value).getTime();
  const minutes = Math.max(1, Math.round(diffMs / 60_000));
  if (minutes < 60) return `Il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Il y a ${hours} h`;
  return `Il y a ${Math.round(hours / 24)} j`;
}
