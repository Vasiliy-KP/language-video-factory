import "dotenv/config";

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

const outputPath = "output/videos/test-bicycle-stacked.mp4";

async function testStackedVideo() {
  console.log("▶ Testing stacked video design...\n");

  const timeline = await timelineService.createForWord(
    word,
    languages,
    OutputPathService,
  );

  const duration = timelineService.getDuration(timeline);

  console.log("Timeline:");

  for (const segment of timeline) {
    console.log(
      `${segment.language} | ${segment.text} | ` +
        `${segment.start.toFixed(3)} → ${segment.end.toFixed(3)}`,
    );
  }

  console.log(`\nDuration: ${duration.toFixed(3)} s`);

  console.log("\n▶ Rendering stacked video...");

  await renderer.renderDynamic(
    word,
    imagePath,
    timeline,
    outputPath,
    duration,
    "stacked",
    "default",
  );

  console.log("\n✅ Stacked video created:");
  console.log(outputPath);
}

testStackedVideo().catch((error) => {
  console.error("\n❌ Stacked video test failed:");
  console.error(error);
  process.exitCode = 1;
});
