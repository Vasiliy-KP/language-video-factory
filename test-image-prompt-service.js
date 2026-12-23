import assert from "node:assert/strict";

import {
  IMAGE_PROMPT_LIMITS,
  ImagePromptService,
} from "./src/services/image/ImagePromptService.js";

const service = new ImagePromptService();

function createWord(overrides = {}) {
  return {
    category: "Transport",
    en: "Bicycle",
    imagePrompt:
      "A modern bicycle shown in a clean three-quarter side view, with both wheels and handlebars fully visible.",
    ...overrides,
  };
}

console.log("▶ Testing ImagePromptService...");

// 1. Known categories select the intended visual profiles.
const knownCategories = [
  ["Transport", "object"],
  ["Food", "food"],
  ["Human", "portrait"],
  ["Head & Face", "portrait"],
  ["Eyes", "bodyDetail"],
  ["Skin & Hair", "macro"],
  ["Upper Torso", "clothedBody"],
  ["Internal Organs", "organ"],
  ["Skeleton & Bones", "anatomy"],
  ["Circulatory System", "microscopic"],
];

for (const [category, expected] of knownCategories) {
  assert.equal(
    service.resolveVisualType(createWord({ category })),
    expected,
    `Unexpected visual profile for category "${category}"`,
  );
}

console.log("✅ Known categories select the configured visual profiles");

// 2. Category matching is case- and whitespace-insensitive.
assert.equal(
  service.resolveVisualType(createWord({ category: "  TRANSPORT  " })),
  "object",
);

console.log("✅ Category matching is normalized");

// 3. New categories use a safe general-purpose fallback.
assert.equal(
  service.resolveVisualType(
    createWord({ category: "A Completely New Category" }),
  ),
  "general",
);

console.log("✅ Unknown categories use the general fallback profile");

// 4. Keyword-based category inference supports future categories.
assert.equal(
  service.resolveVisualType(createWord({ category: "Pets & Wildlife" })),
  "animal",
);
assert.equal(
  service.resolveVisualType(createWord({ category: "Digital Technology" })),
  "object",
);
assert.equal(
  service.resolveVisualType(createWord({ category: "Astronomy & Space" })),
  "space",
);

console.log("✅ New categories can use keyword-based profile inference");

// Medical equipment must not be classified as internal organs.
assert.equal(
  service.resolveVisualType(createWord({ category: "Medical Equipment" })),
  "object",
);

assert.equal(
  service.resolveVisualType(createWord({ category: "Medical Devices" })),
  "object",
);

assert.equal(
  service.resolveVisualType(createWord({ category: "Human Anatomy" })),
  "anatomy",
);

console.log("✅ Medical equipment and anatomy use appropriate profiles");

// 5. The primary prompt contains the subject, its description and shared style.
const primaryPrompt = service.build(createWord());

assert.ok(primaryPrompt.includes("Bicycle"));
assert.ok(primaryPrompt.includes("modern bicycle"));
assert.ok(primaryPrompt.includes("Square 1:1 composition"));
assert.ok(primaryPrompt.includes("pale warm-gray studio background"));
assert.ok(primaryPrompt.length <= IMAGE_PROMPT_LIMITS.maxPromptLength);

console.log(
  "✅ Primary prompts combine the subject, profile and shared composition rules",
);

// Minimal prompt must not contain the original Excel description.
const minimalPrompt = service.build(createWord(), { variant: "minimal" });

assert.ok(minimalPrompt.includes("Bicycle"));

assert.ok(
  !minimalPrompt.includes(
    "modern bicycle shown in a clean three-quarter side view",
  ),
);

assert.ok(minimalPrompt.includes("one complete recognizable object"));

console.log("✅ Minimal prompt does not reuse the original description");

// 6. Every retry variant is distinct and within the configured length limit.
const variants = service.buildVariants(createWord());

assert.equal(variants.length, 3);
assert.equal(new Set(variants).size, 3);

for (const prompt of variants) {
  assert.ok(prompt.length > 0);
  assert.ok(prompt.length <= IMAGE_PROMPT_LIMITS.maxPromptLength);
}

console.log(
  "✅ Three distinct prompt variants are generated within the length limit",
);

// 7. Unknown categories also receive all prompt variants.
const unknownVariants = service.buildVariants(
  createWord({ category: "New Learning Topic" }),
);

assert.equal(unknownVariants.length, 3);
assert.ok(unknownVariants[0].includes("realistic educational image"));

console.log("✅ Unknown categories can generate primary and fallback prompts");

// 8. Moderation errors are recognized without classifying ordinary failures.
assert.equal(
  service.isModerationError(new Error("Cloudflare code 8007: prompt rejected")),
  true,
);
assert.equal(
  service.isModerationError(new Error("Input prompt contains NSFW content")),
  true,
);
assert.equal(
  service.isModerationError(new Error("Network request timed out")),
  false,
);

console.log(
  "✅ Cloudflare moderation errors are distinguished from transient errors",
);

// 9. Invalid source data is rejected with actionable messages.
assert.throws(
  () => service.build(createWord({ en: "" })),
  /en.*non-empty string/i,
);
assert.throws(
  () => service.build(createWord({ imagePrompt: " " })),
  /imagePrompt.*non-empty string/i,
);
assert.throws(
  () =>
    service.build(
      createWord({
        imagePrompt: "x".repeat(IMAGE_PROMPT_LIMITS.maxDescriptionLength + 1),
      }),
    ),
  /imagePrompt.*exceeds/i,
);

console.log("✅ Invalid and oversized source descriptions are rejected");

// 10. The configured model prompt length is validated.
assert.throws(
  () => new ImagePromptService({ maxPromptLength: 100 }),
  /between 200 and 2048/i,
);

console.log("✅ Prompt length configuration is validated");
console.log("\n✅ All ImagePromptService tests passed.");
