import assert from "node:assert/strict";
import { test } from "node:test";
import { okoljeZaAgenta } from "./claude-naloge.server.ts";

// »claude -p« sam prebere datoteko iz »@/pot« v besedilu, mimo odobritev; za naloge Line mora biti to izklopljeno.
test("okolje agenta izklopi priloge iz besedila (@/pot)", () => {
  assert.equal(okoljeZaAgenta({ HOME: "/h", PATH: "/usr/bin", CLAUDE_CODE_DISABLE_FILE_MENTIONS: "0" }).CLAUDE_CODE_DISABLE_FILE_MENTIONS, "1");
});
