// What an id looks like when Actual makes it (`v4()`, throughout
// @actual-app/api 26.12.0), and when this server does. An id may still be
// other text: an importer can give its own.

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function isUuid(id: string): boolean {
  return UUID.test(id);
}
