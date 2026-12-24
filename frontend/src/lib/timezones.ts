/** The visitor's own timezone, used until a workspace has saved one. */
export const browserTimezone = (): string =>
  Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** Every IANA timezone the browser knows, for the timezone fields' suggestions. */
export const allTimezones = (): string[] => {
  const list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  return list.includes('UTC') ? list : ['UTC', ...list];
};
