import "dotenv/config";

import fs from "node:fs/promises";

import { VideoRenderService } from "./src/services/video/VideoRenderService.js";

import { TimelineService } from "./src/services/video/TimelineService.js";

import { OutputPathService } from "./src/services/OutputPathService.js";

import { languages } from "./src/config/languages.js";

const renderer = new VideoRenderService();
const timelineService = new TimelineService();

const word = {
  id: 1,
  category: "Transport",
  uk: "велосипед",
  en: "Bicycle",
  pl: "Rower",
  fr: "Vélo",
  de: "Fahrrad",
  es: "Bicicleta",
  level: "A1",
};

const imagePath = "output/images/bicycle.png";

const outputPath = "output/videos/test-video-text-escaping.mp4";

const testTexts = {
  uk: "М'яз",
  en: "100%",
  pl: "mięsień",
  fr: "cœur \\ test",
  de: "Größe",
  es: "músculo: 100%, [A];",
};

async function main() {
  console.log("▶ Testing FFmpeg text escaping...");

  /*
   * 1. Create a valid timeline using
   *    existing Bicycle audio files.
   */

  const timeline = await timelineService.createForWord(
    word,
    languages,
    OutputPathService,
  );

  /*
   * 2. Replace displayed translations
   *    with special test strings.
   *
   *    Audio paths and segment timings
   *    remain unchanged.
   */

  const testTimeline = timeline.map((segment) => {
    const text = testTexts[segment.language];

    if (typeof text !== "string") {
      throw new Error(`Missing test text for language: ${segment.language}`);
    }

    return {
      ...segment,
      text,
    };
  });

  const duration = timelineService.getDuration(testTimeline);

  console.log("\nTest strings:");

  for (const segment of testTimeline) {
    console.log(`${segment.language}: ${segment.text}`);
  }

  /*
   * 3. Remove previous test output.
   */

  await fs.rm(outputPath, {
    force: true,
  });

  /*
   * 4. Render actual video through FFmpeg.
   */

  console.log("\n▶ Rendering test video...");

  await renderer.renderDynamic(
    word,
    imagePath,
    testTimeline,
    outputPath,
    duration,
  );

  /*
   * 5. Verify generated file.
   */

  const videoStats = await fs.stat(outputPath);

  if (videoStats.size === 0) {
    throw new Error("Generated video is empty.");
  }

  console.log(`\n✅ Text escaping video created: ${outputPath}`);

  console.log(`✅ File size: ${videoStats.size} bytes`);

  console.log("✅ FFmpeg text escaping test completed.");
}

main().catch((error) => {
  console.error("\n❌ Text escaping test failed:");

  console.error(error);

  process.exitCode = 1;
});
