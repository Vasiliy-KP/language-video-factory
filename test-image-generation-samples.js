import "dotenv/config";

import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";

import { ExcelReader } from "./src/data/ExcelReader.js";
import { Pipeline } from "./src/pipeline/pipeline.js";
import { config } from "./src/config/config.js";

const TARGET_WORDS = [
  "Bicycle",
  "Apple",
  "Human",
  "Skin",
  "Toe",
  "Heart",
  "Brain",
];

const outputDirectory = path.resolve("output", "test-images");

function slug(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
}

const excelReader = new ExcelReader();

const words = await excelReader.read(
  path.join(config.paths.data, "words.xlsx"),
);

const wordsMap = new Map(
  words.map((word) => [word.en.trim().toLowerCase(), word]),
);

const missingWords = TARGET_WORDS.filter(
  (name) => !wordsMap.has(name.toLowerCase()),
);

if (missingWords.length > 0) {
  throw new Error(`Words not found in Excel: ${missingWords.join(", ")}`);
}

await mkdir(outputDirectory, {
  recursive: true,
});

const pipeline = new Pipeline();

const results = [];
const prompts = [];

const originalGenerate = pipeline.image.generate.bind(pipeline.image);

pipeline.image.generate = async (prompt, outputPath) => {
  prompts.push({
    file: path.basename(outputPath),
    prompt,
  });

  return originalGenerate(prompt, outputPath);
};

console.log("");
console.log("================================");
console.log("Image generation samples");
console.log("================================");
console.log("");

console.log(`Output: ${outputDirectory}`);
console.log(`Words: ${TARGET_WORDS.join(", ")}`);

for (const name of TARGET_WORDS) {
  const word = wordsMap.get(name.toLowerCase());

  const outputPath = path.join(outputDirectory, `${slug(word.en)}.png`);

  console.log("");
  console.log("--------------------------------");
  console.log(`${word.en} [${word.category}]`);
  console.log("--------------------------------");

  try {
    const status = await pipeline.processImageTask({
      word,
      outputPath,
    });

    results.push({
      word: word.en,
      category: word.category,
      status,
      outputPath,
    });
  } catch (error) {
    console.error(error.message);

    results.push({
      word: word.en,
      category: word.category,
      status: "failed",
      error: error.message,
    });
  }
}

await writeFile(
  path.join(outputDirectory, "results.json"),
  JSON.stringify(results, null, 2),
  "utf8",
);

await writeFile(
  path.join(outputDirectory, "prompts-used.json"),
  JSON.stringify(prompts, null, 2),
  "utf8",
);

console.log("");
console.log("================================");
console.log("Generation summary");
console.log("================================");
console.table(
  results.map(({ word, category, status }) => ({
    word,
    category,
    status,
  })),
);

const generated = results.filter(
  (result) => result.status === "generated",
).length;

const skipped = results.filter((result) => result.status === "skipped").length;

const failed = results.filter((result) => result.status === "failed").length;

console.log(`Generated: ${generated}`);
console.log(`Skipped: ${skipped}`);
console.log(`Failed: ${failed}`);

console.log(`Results: ${path.join(outputDirectory, "results.json")}`);
console.log(`Prompts: ${path.join(outputDirectory, "prompts-used.json")}`);

if (failed > 0) {
  process.exitCode = 1;
}
