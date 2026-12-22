// Pages for a browser, under one path beside MCP's, answered by whoever
// `Pages` is: this only turns a request into plain data and an answer back.
// The `Host` and `Origin` checks of http.ts came before; anything else about
// who may ask is the pages' own.

import type { IncomingMessage, ServerResponse } from "node:http";
import type { RequestHeaders } from "../auth/types.js";
import { answerText } from "./answer.js";

export interface PageRequest {
  readonly method: string;
  /** Without the query. */
  readonly path: string;
  readonly query: URLSearchParams;
  readonly headers: RequestHeaders;
  /**
   * The body as text, or null when it is larger or was cut short. Nothing
   * of it is read before this is called.
   */
  readBody(maxBytes: number): Promise<string | null>;
}

export interface PageAnswer {
  readonly status: number;
  readonly headers: Readonly<Record<string, string | readonly string[]>>;
  readonly body: string;
}

export interface Pages {
  /** The path they are at and under, such as `/pages`. */
  readonly prefix: string;
  answer(request: PageRequest): Promise<PageAnswer>;
}

export function isUnder(prefix: string, path: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

export async function servePage(
  pages: Pages,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const [path = "", query = ""] = splitOnce(request.url ?? "", "?");
  const { status, headers, body } = await pages.answer({
    method: request.method ?? "",
    path,
    query: new URLSearchParams(query),
    headers: request.headersDistinct,
    readBody: (maxBytes) => readBody(request, maxBytes),
  });
  answerText(request, response, status, body, headers);
}

const splitOnce = (text: string, at: string) => {
  const index = text.indexOf(at);
  return index < 0 ? [text] : [text.slice(0, index), text.slice(index + 1)];
};

function readBody(
  request: IncomingMessage,
  maxBytes: number,
): Promise<string | null> {
  if (Number(request.headers["content-length"]) > maxBytes) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const onData = (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) end(null);
      else chunks.push(chunk);
    };
    const onEnd = () => end(Buffer.concat(chunks).toString("utf8"));
    const onGone = () => end(null);
    const end = (text: string | null) => {
      request.off("data", onData);
      request.off("end", onEnd);
      request.off("close", onGone);
      resolve(text);
    };
    request.on("data", onData);
    request.once("end", onEnd);
    // Without an end before it: the client went away.
    request.once("close", onGone);
    request.once("error", onGone);
  });
}
