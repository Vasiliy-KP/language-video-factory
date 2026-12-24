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

// 3. Unknown categories use a safe general-purpose fallback.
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

console.log("✅ New categories use appropriate keyword-based profiles");

// 5. Primary prompts share one consistent composition and lighting style.
const primaryPrompt = service.build(createWord());

assert.ok(primaryPrompt.includes("Bicycle"));
assert.ok(primaryPrompt.includes("modern bicycle"));
assert.ok(primaryPrompt.includes("Square 1:1 composition"));
assert.ok(
  primaryPrompt.includes("pale warm-gray or warm off-white background"),
);
assert.ok(primaryPrompt.includes("soft diffused directional studio lighting"));
assert.ok(primaryPrompt.includes("one main subject centered"));
assert.ok(primaryPrompt.includes("No text, labels, arrows"));
assert.ok(primaryPrompt.length <= IMAGE_PROMPT_LIMITS.maxPromptLength);

console.log("✅ Primary prompts use the shared visual identity");

// 6. Food instructions preserve the form requested by the description.
const applePrompt = service.build(
  createWord({
    category: "Food",
    en: "Apple",
    imagePrompt:
      "One whole, uncut ripe red apple, intact and shown in a three-quarter view, with the entire fruit and stem visible. Do not show a sliced, cut, bitten or opened apple.",
  }),
);

assert.ok(applePrompt.includes("whole, uncut ripe red apple"));
assert.ok(applePrompt.includes("do not cut, slice, bite or open"));

console.log("✅ Food prompts preserve whole or prepared form as specified");

// 7. Toe uses a natural top-down photographic composition.

const toeWord = createWord({
  category: "Legs & Feet",
  en: "Toe",
  imagePrompt:
    "A top-down photograph of a natural human foot, " +
    "with all five toes clearly visible and fully inside the frame. " +
    "Keep the toes naturally aligned and distinct.",
});

const toeVariants = service.buildVariants(toeWord);

assert.equal(toeVariants.length, 3);
assert.equal(new Set(toeVariants).size, 3);

assert.ok(
  toeVariants[0].includes("top-down photograph of a natural human foot"),
);

assert.ok(toeVariants[0].includes("all five toes clearly visible"));

assert.ok(toeVariants[0].includes("close-up photograph"));

assert.ok(toeVariants[1].includes("all five toes clearly visible"));

assert.ok(toeVariants[2].includes("all five toes clearly visible"));

assert.ok(
  toeVariants.every(
    (prompt) => !/\b(bone|bones|skeleton|phalanges|3D)\b/i.test(prompt),
  ),
);

console.log("✅ Toe uses a natural top-down photographic composition");

// 8. Minimal prompts do not reuse the original Excel description.
const distinctiveDescription = "DISTINCTIVE_DESCRIPTION_SHOULD_NOT_APPEAR";
const minimalPrompt = service.build(
  createWord({ imagePrompt: distinctiveDescription }),
  { variant: "minimal" },
);

assert.ok(minimalPrompt.includes("Bicycle"));
assert.ok(!minimalPrompt.includes(distinctiveDescription));
assert.ok(minimalPrompt.includes("one complete recognizable object"));
assert.ok(
  minimalPrompt.includes("pale warm-gray or warm off-white background"),
);

console.log("✅ Minimal prompts do not reuse the original description");

// 9. Minimal prompts keep the special Apple and Toe instructions.
const minimalApple = service.build(
  createWord({ category: "Food", en: "Apple" }),
  { variant: "minimal" },
);
const minimalToe = service.build(
  createWord({ category: "Legs & Feet", en: "Toe" }),
  { variant: "minimal" },
);

assert.ok(minimalApple.includes("whole, intact apple"));
assert.ok(minimalToe.includes("top-down photograph of a human foot"));

assert.ok(minimalToe.includes("all five toes clearly visible"));

assert.ok(!/\b(bone|bones|skeleton|phalanges|3D)\b/i.test(minimalToe));

console.log(
  "✅ Minimal Apple and Toe prompts retain their specific visual goals",
);

// 10. Every retry variant is distinct and within the configured length limit.
const variants = service.buildVariants(createWord());

assert.equal(variants.length, 3);
assert.equal(new Set(variants).size, 3);

for (const prompt of variants) {
  assert.ok(prompt.length > 0);
  assert.ok(prompt.length <= IMAGE_PROMPT_LIMITS.maxPromptLength);
}

console.log("✅ Three distinct prompt variants fit the length limit");

// 11. Unknown categories also receive all prompt variants.
const unknownVariants = service.buildVariants(
  createWord({ category: "New Learning Topic" }),
);

assert.equal(unknownVariants.length, 3);
assert.ok(unknownVariants[0].includes("realistic educational image"));

console.log("✅ Unknown categories can generate primary and fallback prompts");

// 12. Moderation errors are recognized without classifying ordinary failures.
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

// 13. Invalid source data is rejected with actionable messages.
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

// 14. The configured model prompt length is validated.
assert.throws(
  () => new ImagePromptService({ maxPromptLength: 100 }),
  /between 200 and 2048/i,
);

console.log("✅ Prompt length configuration is validated");
console.log("\n✅ All ImagePromptService tests passed.");
