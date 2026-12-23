import "dotenv/config";

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

import { Pipeline } from "./src/pipeline/pipeline.js";

const testRoot = path.resolve("output", "test-image-prompt-fallback");
const moderationOutput = path.join(testRoot, "moderation.png");
const transientOutput = path.join(testRoot, "transient.png");

const pipeline = new Pipeline();
pipeline.maxRetries = 2;
pipeline.waitBeforeRetry = async () => {};

const word = {
  category: "Skin & Hair",
  en: "Skin",
  imagePrompt:
    "A macro close-up of healthy natural skin texture on the back of an adult hand.",
};

try {
  await fs.rm(testRoot, { recursive: true, force: true });
  await fs.mkdir(testRoot, { recursive: true });

  // A moderation rejection must switch to a simpler, different prompt.
  const moderationPrompts = [];

  pipeline.image.generate = async (prompt, outputPath) => {
    moderationPrompts.push(prompt);

    if (moderationPrompts.length === 1) {
      throw new Error(
        "Cloudflare API error 400: AiError: Input prompt contains NSFW content. code 8007",
      );
    }

    await fs.writeFile(outputPath, "test-image");
  };

  const moderationResult = await pipeline.processImageTask({
    word,
    outputPath: moderationOutput,
  });

  assert.equal(moderationResult, "generated");
  assert.equal(moderationPrompts.length, 2);
  assert.notEqual(moderationPrompts[0], moderationPrompts[1]);
  assert.equal(await fs.stat(moderationOutput).then(() => true), true);

  console.log("✅ Moderation rejection switches to a simpler prompt variant");

  // A transient failure must retry the same prompt, not change its style.
  const transientPrompts = [];

  pipeline.image.generate = async (prompt, outputPath) => {
    transientPrompts.push(prompt);

    if (transientPrompts.length === 1) {
      throw new Error("Temporary network timeout");
    }

    await fs.writeFile(outputPath, "test-image");
  };

  const transientResult = await pipeline.processImageTask({
    word,
    outputPath: transientOutput,
  });

  assert.equal(transientResult, "generated");
  assert.equal(transientPrompts.length, 2);
  assert.equal(transientPrompts[0], transientPrompts[1]);

  console.log("✅ Transient failures retry with the same prompt");

  // Two moderation rejections must lead to an independent minimal prompt.
  const minimalOutput = path.join(testRoot, "minimal.png");
  const minimalPrompts = [];

  pipeline.maxRetries = 3;

  pipeline.image.generate = async (prompt, outputPath) => {
    minimalPrompts.push(prompt);

    if (minimalPrompts.length <= 2) {
      throw new Error("Cloudflare code 8007: prompt contains NSFW content");
    }

    await fs.writeFile(outputPath, "test-image");
  };

  const minimalResult = await pipeline.processImageTask({
    word,
    outputPath: minimalOutput,
  });

  assert.equal(minimalResult, "generated");
  assert.equal(minimalPrompts.length, 3);

  assert.notEqual(minimalPrompts[0], minimalPrompts[1]);
  assert.notEqual(minimalPrompts[1], minimalPrompts[2]);

  assert.ok(minimalPrompts[2].includes("Skin"));

  assert.ok(
    !minimalPrompts[2].includes(word.imagePrompt),
    "Minimal prompt must not reuse the original Excel description",
  );

  console.log("✅ Third attempt uses an independent minimal prompt");
  console.log("\n✅ Image prompt fallback pipeline tests passed.");
} finally {
  await fs.rm(testRoot, { recursive: true, force: true });
}
