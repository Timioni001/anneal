import { expect, it } from "vitest";
import { wasCutOff } from "../../shared/site";
import type { RawError } from "../../shared/types";

const page = (...messages: string[]) => ({
  errors: messages.map((message) => ({ kind: "http", category: "network", message }) as unknown as RawError),
});
const CLOSED = page("The page did not load: ERR_CONNECTION_CLOSED");

it("tells a blocked sandbox from a broken site", () => {
  expect(wasCutOff([CLOSED, CLOSED])).toBe(true);
  expect(wasCutOff([CLOSED, page()])).toBe(false);
  expect(wasCutOff([page("The page did not load: ERR_CERT_DATE_INVALID")])).toBe(false);
  expect(wasCutOff([])).toBe(false);
});
