// An app's own document, its client ID metadata document: what may be the
// address of one, and what it says (draft-ietf-oauth-client-id-metadata-
// document-03, sections 3 and 4). Plain functions over text.
//
// oidc-provider 9.16.4 reads these itself, as an experiment that changed
// three times in 2026 (lib/helpers/client_id_metadata_document.js). It isn't
// turned on: it answers `invalid_client` when one can't be read, which makes
// Claude Code throw its tokens away, and it connects to an address before it
// looks whether it is a private one. Here a document gives three things, and
// nothing else in it is used: the app's ID, its name and its addresses.

import { z } from "zod";
import { type App, appNameFrom, isReturnAddress } from "./apps.js";

const MAX_ID = 500;
const MAX_ADDRESSES = 20;

/**
 * Whether a client ID is an address a document may be at (section 3): with
 * `https`, a path, and nothing that could make two texts of one address. A
 * port of its own isn't taken, as no app's maker needs one, and a stranger
 * would otherwise choose which ones this server tries; nor is a bare IP
 * address, whose certificate would name no maker.
 */
export function isDocumentAddress(id: string): boolean {
  const url = URL.parse(id);
  return (
    url !== null &&
    id.length <= MAX_ID &&
    url.protocol === "https:" &&
    url.href === id &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    url.pathname !== "/" &&
    !id.includes("#") &&
    // A name with a dot that doesn't end in a number, which would be an IP.
    /\.[a-z][a-z0-9-]*$/.test(url.hostname)
  );
}

const DOCUMENT = z.object({
  client_id: z.string(),
  client_name: z.string().optional(),
  redirect_uris: z.array(z.string()).max(MAX_ADDRESSES),
});

/**
 * The app a document is of; null when it isn't one, is another app's, or has
 * no address an app may be sent back to here. `client_id` has to be exactly
 * the address it was read at (section 4.1).
 */
export function appFromDocument(id: string, text: string): App | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const read = DOCUMENT.safeParse(json);
  if (!read.success || read.data.client_id !== id) return null;
  const { client_name = "", redirect_uris } = read.data;
  const returnAddresses = redirect_uris.filter((one) => isReturnAddress(one));
  if (returnAddresses.length === 0) return null;
  return {
    id,
    name: appNameFrom(client_name) || new URL(id).hostname,
    returnAddresses,
    secretHash: null,
  };
}
