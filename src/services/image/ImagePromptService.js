const MAX_PROMPT_LENGTH = 1800;
const MAX_DESCRIPTION_LENGTH = 600;

const CATEGORY_PROFILES = new Map([
  ["transport", "object"],
  ["food", "food"],
  ["human", "portrait"],
  ["body", "portrait"],
  ["head & face", "portrait"],
  ["eyes", "bodyDetail"],
  ["ears", "bodyDetail"],
  ["nose & mouth", "bodyDetail"],
  ["skin & hair", "macro"],
  ["arms & hands", "bodyDetail"],
  ["upper torso", "clothedBody"],
  ["neck & throat", "clothedBody"],
  ["legs & feet", "bodyDetail"],
  ["internal organs", "organ"],
  ["skeleton & bones", "anatomy"],
  ["muscles", "anatomy"],
  ["circulatory system", "microscopic"],
]);

const CATEGORY_RULES = [
  {
    pattern:
      /\b(food|foods|cuisine|meal|meals|drink|drinks|beverage|beverages)\b/i,
    type: "food",
  },
  {
    pattern:
      /\b(animal|animals|pet|pets|wildlife|bird|birds|fish|insect|insects)\b/i,
    type: "animal",
  },
  {
    pattern:
      /\b(plant|plants|flower|flowers|tree|trees|garden|nature|landscape|weather)\b/i,
    type: "nature",
  },
  {
    pattern: /\b(space|astronomy|planet|planets|universe|cosmos)\b/i,
    type: "space",
  },
  {
    pattern: /\b(blood|circulatory|microscopic|cells|cell)\b/i,
    type: "microscopic",
  },
  {
    pattern:
      /\b(internal organs?|organs?|viscera|digestive system|respiratory system|nervous system|urinary system)\b/i,
    type: "organ",
  },
  {
    pattern: /\b(anatomy|anatomical|bone|bones|skeleton|muscle|muscles)\b/i,
    type: "anatomy",
  },
  {
    pattern:
      /\b(profession|professions|job|jobs|occupation|occupations|people|person|human|emotions|emotion)\b/i,
    type: "portrait",
  },
  {
    pattern: /\b(sport|sports|exercise|fitness|workout|activity|activities)\b/i,
    type: "action",
  },
  {
    pattern:
      /\b(transport|transportation|vehicle|vehicles|technology|tool|tools|object|objects|household|furniture|electronics|equipment|device|devices|instrument|instruments|appliance|appliances|machine|machines|supplies)\b/i,
    type: "object",
  },
];

const PROFILE_PROMPTS = {
  object: ({ subject, description }) =>
    `Create a premium studio product photograph for an educational vocabulary image. Main subject: ${subject}. ${description} Show the complete object in a natural three-quarter view where practical, with realistic materials, crisp detail and accurate proportions. Use a clean pale warm-gray studio background, soft directional lighting and a subtle natural shadow.`,

  food: ({ subject, description }) =>
    `Create a premium editorial food photograph for an educational vocabulary image. Main subject: ${subject}. ${description} Make the food immediately recognizable, appetizing and true to its natural color and texture. Use a simple complementary surface, a softly lit uncluttered background and crisp photographic detail.`,

  animal: ({ subject, description }) =>
    `Create a high-quality realistic nature photograph for an educational vocabulary image. Main subject: ${subject}. ${description} Show natural anatomy, believable proportions and recognizable features in a calm, context-appropriate setting. Use natural light, realistic texture, sharp focus and an uncluttered composition.`,

  nature: ({ subject, description }) =>
    `Create a high-quality realistic nature photograph for an educational vocabulary image. Main subject: ${subject}. ${description} Preserve natural shapes, colors and fine environmental details. Use balanced natural lighting, a clear focal point and a simple context-appropriate setting.`,

  portrait: ({ subject, description }) =>
    `Create a premium realistic educational portrait photograph. Main subject: ${subject}. ${description} Use natural human proportions, a calm neutral presentation, simple everyday clothing where relevant, soft studio lighting and a clean pale warm-gray background.`,

  bodyDetail: ({ subject, description }) =>
    `Create a respectful, realistic educational close-up photograph. Main subject: ${subject}. ${description} Keep the feature in its natural position and include enough nearby context to make it immediately recognizable. Use natural proportions, realistic texture, soft studio lighting and a simple neutral background.`,

  clothedBody: ({ subject, description }) =>
    `Create a respectful educational photograph of an adult person wearing simple opaque everyday clothing. Main subject: ${subject}. ${description} Frame the relevant area clearly while preserving natural body proportions and useful surrounding context. Use a neutral studio setting, soft directional light and realistic photographic detail.`,

  macro: ({ subject, description }) =>
    `Create a premium macro photograph for an educational vocabulary image. Main subject: ${subject}. ${description} Reveal fine natural surface detail and realistic texture with crisp focus on the defining feature. Use soft directional studio lighting, natural colors and a clean neutral background.`,

  organ: ({ subject, description }) =>
    `Create a clean, non-graphic educational 3D anatomical visualization. Main subject: ${subject}. ${description} Show one clearly recognizable structure in a three-quarter view with accurate overall form, natural scientific colors and fine surface detail. Isolate the subject against a pale warm-gray background with soft studio lighting.`,

  anatomy: ({ subject, description }) =>
    `Create a premium educational 3D anatomical model. Main subject: ${subject}. ${description} Show the complete structure with accurate proportions and clearly defined shape and texture. Use realistic natural materials, a pale warm-gray background and soft studio lighting.`,

  microscopic: ({ subject, description }) =>
    `Create a scientific educational microscopic visualization. Main subject: ${subject}. ${description} Show recognizable microscopic forms with realistic scientific colors, clear detail and a sense of depth. Use a clean, visually calm composition suitable for a general-audience learning flashcard.`,

  space: ({ subject, description }) =>
    `Create a scientifically informed, realistic space visualization for an educational vocabulary image. Main subject: ${subject}. ${description} Use accurate recognizable forms, deep natural space colors, controlled light and a clear focal point.`,

  action: ({ subject, description }) =>
    `Create a realistic educational lifestyle photograph. Main subject: ${subject}. ${description} Show the activity naturally and clearly, with believable human proportions and a simple context-appropriate setting. Use natural light, crisp details and an uncluttered composition.`,

  general: ({ subject, description }) =>
    `Create a premium realistic educational image. Main subject: ${subject}. ${description} Choose the clearest, most natural visual representation for this subject. Use realistic shapes and materials, a simple context-appropriate background, balanced soft lighting and a clear focal point.`,
};

const MINIMAL_PROFILE_HINTS = {
  object: "Show one complete recognizable object.",
  food: "Show one recognizable food item.",
  animal: "Show one recognizable animal.",
  nature: "Show one recognizable natural subject.",
  portrait: "Show one adult person in a neutral pose.",
  bodyDetail:
    "Show one recognizable body feature in its natural, non-graphic context.",
  clothedBody: "Show one adult person wearing plain opaque everyday clothing.",
  macro: "Show one natural surface texture.",
  organ: "Show one non-graphic educational model of an internal structure.",
  anatomy:
    "Show one complete anatomical structure as a neutral educational model.",
  microscopic: "Show a few recognizable microscopic forms.",
  space: "Show one recognizable astronomical subject.",
  action: "Show one clearly recognizable everyday activity.",
  general: "Show one clear and recognizable subject.",
};

function normalizeText(value, fieldName, maxLength) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(
      `Word field "${fieldName}" must be a non-empty string.`,
    );
  }

  const normalized = value
    .normalize("NFKC")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (normalized.length > maxLength) {
    throw new RangeError(
      `Word field "${fieldName}" exceeds ${maxLength} characters.`,
    );
  }

  return normalized;
}

function normalizeCategory(category) {
  return typeof category === "string"
    ? category.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()
    : "";
}

export class ImagePromptService {
  constructor({ maxPromptLength = MAX_PROMPT_LENGTH } = {}) {
    if (
      !Number.isInteger(maxPromptLength) ||
      maxPromptLength < 200 ||
      maxPromptLength > 2048
    ) {
      throw new RangeError(
        "maxPromptLength must be an integer between 200 and 2048.",
      );
    }

    this.maxPromptLength = maxPromptLength;
  }

  resolveVisualType(word) {
    const category = normalizeCategory(word?.category);

    if (CATEGORY_PROFILES.has(category)) {
      return CATEGORY_PROFILES.get(category);
    }

    for (const rule of CATEGORY_RULES) {
      if (rule.pattern.test(category)) {
        return rule.type;
      }
    }

    return "general";
  }

  build(word, { variant = "primary" } = {}) {
    const subject = normalizeText(word?.en, "en", 120);
    const description =
      variant === "minimal"
        ? ""
        : normalizeText(
            word?.imagePrompt,
            "imagePrompt",
            MAX_DESCRIPTION_LENGTH,
          );

    let prompt;

    if (variant === "primary") {
      const visualType = this.resolveVisualType(word);
      const createProfilePrompt = PROFILE_PROMPTS[visualType];
      prompt = createProfilePrompt({ subject, description });
      prompt +=
        " Square 1:1 composition. Keep one clear focal subject centered and large, filling about 80–88% of the frame where appropriate. Use crisp realistic detail, balanced lighting and natural colors. No text, labels, arrows, numbers, logos, watermarks, borders or collage.";
    } else if (variant === "fallback") {
      prompt =
        `Create a clear, realistic educational image of ${subject}. ` +
        `${description} Use the most natural and easily recognizable presentation for the subject, one central focal point, a simple neutral background, realistic detail and soft balanced lighting. Square 1:1 composition. No text or graphic overlays.`;
    } else if (variant === "minimal") {
      const visualType = this.resolveVisualType(word);
      const visualHint =
        MINIMAL_PROFILE_HINTS[visualType] ?? MINIMAL_PROFILE_HINTS.general;

      prompt =
        `Realistic educational reference image of ${subject}. ` +
        `${visualHint} ` +
        `Square 1:1 composition, one centered focal subject, ` +
        `simple neutral background, natural appearance, ` +
        `balanced soft lighting and clear sharp detail. ` +
        `No text, labels, arrows, logos, watermarks or collage.`;
    } else {
      throw new TypeError(`Unsupported image prompt variant "${variant}".`);
    }

    if (prompt.length > this.maxPromptLength) {
      throw new RangeError(
        `Generated image prompt is ${prompt.length} characters; ` +
          `the configured maximum is ${this.maxPromptLength}.`,
      );
    }

    return prompt;
  }

  buildVariants(word) {
    return [
      this.build(word, { variant: "primary" }),
      this.build(word, { variant: "fallback" }),
      this.build(word, { variant: "minimal" }),
    ];
  }

  isModerationError(error) {
    const message = [
      error?.message,
      error?.code,
      error?.cause?.message,
      error?.cause?.code,
    ]
      .filter((value) => value !== undefined && value !== null)
      .join(" ")
      .toLowerCase();

    return (
      message.includes("8007") ||
      message.includes("nsfw") ||
      message.includes("prompt contains")
    );
  }
}

export const IMAGE_PROMPT_LIMITS = Object.freeze({
  maxPromptLength: MAX_PROMPT_LENGTH,
  maxDescriptionLength: MAX_DESCRIPTION_LENGTH,
});
