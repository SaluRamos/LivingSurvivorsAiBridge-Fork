const test = require("node:test");
const assert = require("node:assert/strict");
const { validateInput, getStatus, runVisionTest } = require("../sources/vision-test");

const png = "data:image/png;base64," + Buffer.from([137,80,78,71,13,10,26,10]).toString("base64");

test("Vision Test validates image and prompt before starting a model", async () => {
  assert.equal(validateInput({ image: png, prompt: "  O que aparece?  " }).prompt, "O que aparece?");
  assert.ok(validateInput({ image: png }).prompt);
  assert.throws(() => validateInput({ image: "data:image/png;base64,AAAA" }));
  assert.throws(() => validateInput({ image: "https://example.com/image.png" }));
  assert.throws(() => validateInput({ image: png, prompt: "x".repeat(4001) }));
  await assert.rejects(runVisionTest({ image: "invalid" }));
  assert.equal(getStatus().state, "stopped");
  assert.equal(getStatus().busy, false);
});
