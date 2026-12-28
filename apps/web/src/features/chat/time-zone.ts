/** The time zone of this browser. Nexora uses it when you ask for the date or time. */
export function browserTimeZone(): string {
  const { timeZone } = new Intl.DateTimeFormat().resolvedOptions();
  // Some browsers cannot tell, or hide it for privacy.
  return !timeZone || timeZone === 'Etc/Unknown' ? 'UTC' : timeZone;
}
