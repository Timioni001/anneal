import { expect, it } from "vitest";
import { readVerdict } from "../../shared/verdict";

it("reads a pass", () => expect(readVerdict(0, "  1 passed (1.2s)")).toBe("pass"));
it("does not call an empty run a pass", () => expect(readVerdict(0, "no tests found")).toBe("error"));
it("reads a failed assertion", () => {
  expect(readVerdict(1, "Error: expect(received).toEqual(expected)")).toBe("fail");
  expect(readVerdict(1, "Error: http://localhost/dead\n\n    expect(received).toBeLessThan(expected)")).toBe("fail");
});
it("does not call a crash of the test itself a reproduction", () => {
  expect(readVerdict(1, "Error: page.goto: net::ERR_CONNECTION_REFUSED at expect")).toBe("error");
  expect(readVerdict(1, "SyntaxError: Unexpected token")).toBe("error");
});
