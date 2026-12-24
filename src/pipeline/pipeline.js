import { ProgressReporter } from "../services/ProgressReporter.js";
import { EdgeTTSService } from "../services/speech/EdgeTTSService.js";
import { AudioService } from "../services/audio/AudioService.js";
import { CloudflareImageService } from "../services/image/CloudflareImageService.js";
import { ImagePromptService } from "../services/image/ImagePromptService.js";
import { VideoService } from "../services/video/VideoService.js";
import { QuizVideoService } from "../services/video/QuizVideoService.js";
import { OutputPathService } from "../services/OutputPathService.js";
import { PublishingMetadataService } from "../services/PublishingMetadataService.js";
import { PublishingMetadataWriter } from "../services/PublishingMetadataWriter.js";
import { PublishingPackageWriter } from "../services/PublishingPackageWriter.js";
import { PublishingReadinessService } from "../services/PublishingReadinessService.js";
import { TimelineService } from "../services/video/TimelineService.js";
import { SubtitleService } from "../services/video/SubtitleService.js";
import { FileSystem } from "../utils/FileSystem.js";
import { languages } from "../config/languages.js";
import { config } from "../config/config.js";

export class Pipeline {
    constructor({ force = false,
        publishingOutputDirectory = "output/publishing", } = {}) {
        this.force = force;
        this.publishingOutputDirectory = publishingOutputDirectory;

        this.tts = new EdgeTTSService();
        this.audio = new AudioService();
        this.image = new CloudflareImageService();
        this.imagePrompt = new ImagePromptService();
        this.video = new VideoService();
        this.quizVideoService = new QuizVideoService(
            languages,
            OutputPathService
        );

        this.timeline = new TimelineService();
        this.subtitle = new SubtitleService();

        this.concurrency = 4;

        this.maxRetries = 3;
        this.retryDelay = 2000;
    }

    async run(words) {
        console.log("Pipeline started");

        // =========================
        // IMAGE TASKS
        // =========================

        const imageTasks = words.map(word => ({
            word,
            outputPath: OutputPathService.getImagePath(
                word.en.toLowerCase()
            )
        }));

        const imageProgress = new ProgressReporter(
            "Images",
            imageTasks.length
        );
        const imageResults = new Map();

        console.log("\n## Images");

        for (
            let i = 0;
            i < imageTasks.length;
            i += this.concurrency
        ) {
            const batch = imageTasks.slice(
                i,
                i + this.concurrency
            );

            const results = await Promise.all(
                batch.map(task =>
                    this.processImageTask(task)
                )
            );

            for (let index = 0; index < results.length; index++) {
                const result = results[index];
                const task = batch[index];

                imageProgress.complete(result);
                imageResults.set(task.word, result);
            }
        }

        imageProgress.showSummary();

        // =========================
        // AUDIO TASKS
        // =========================

        const audioResults = new Map(
            words.map(word => [word, []])
        );

        console.log("\n## Audio");

        if (config.video.content === "quiz") {
            console.log(
                "⏭ Standard audio generation skipped — QuizVideoService creates quiz audio."
            );
        } else {
            const audioTasks = [];

            for (const word of words) {
                console.log(`Processing word: ${word.en}`);

                for (const language of languages) {
                    const text = word[language.field];

                    const outputPath =
                        OutputPathService.getAudioPath(
                            text,
                            language.suffix
                        );

                    audioTasks.push({
                        word,
                        language,
                        text,
                        outputPath
                    });
                }
            }

            const audioProgress = new ProgressReporter(
                "Audio",
                audioTasks.length
            );

            for (
                let i = 0;
                i < audioTasks.length;
                i += this.concurrency
            ) {
                const batch = audioTasks.slice(
                    i,
                    i + this.concurrency
                );

                const results = await Promise.all(
                    batch.map(task =>
                        this.processTask(task)
                    )
                );

                for (let index = 0; index < results.length; index++) {
                    const result = results[index];
                    const task = batch[index];

                    audioProgress.complete(result);
                    audioResults.get(task.word).push(result);
                }
            }

            audioProgress.showSummary();
        }

        // =========================
        // VIDEO TASKS
        // =========================

        const videoTasks = words.map(word => ({
            word,

            imagePath: OutputPathService.getImagePath(
                word.en.toLowerCase()
            ),
            imageResult: imageResults.get(word),

            audioPaths: languages.map(language =>
                OutputPathService.getAudioPath(
                    word[language.field],
                    language.suffix
                )
            ),
            audioResults: audioResults.get(word) ?? [],

            outputPath: OutputPathService.getVideoPath(
                word.en,
                config.video.content,
                config.video.design
            )
        }));

        const videoProgress = new ProgressReporter(
            "Videos",
            videoTasks.length
        );

        console.log("\n## Videos");
        const videoResults = new Map();

        for (
            let i = 0;
            i < videoTasks.length;
            i += this.concurrency
        ) {
            const batch = videoTasks.slice(
                i,
                i + this.concurrency
            );

            const results = await Promise.all(
                batch.map(task =>
                    this.processVideoTask(task)
                )
            );

            for (let index = 0; index < results.length; index++) {
                const result = results[index];
                const task = batch[index];

                videoProgress.complete(result);
                videoResults.set(task.word, result);
            }
        }


        videoProgress.showSummary();

        // =========================
        // PUBLISHING METADATA
        // =========================

        console.log("\n## Publishing metadata");

        const publishingSummary = {
            checked: 0,
            readyForReview: 0,
            needsFixes: 0,
            checkFailed: 0,
            metadataFailed: 0,
            packageFailed: 0,
            skipped: 0,
            wordsSkipped: [],
            wordsNeedingFixes: [],
            wordsWithCheckFailures: [],
            platformErrors: {},
        };

        for (const word of words) {
            let metadata;
            let metadataPath;

            const videoStatus = videoResults.get(word);
            const videoPath = OutputPathService.getVideoPath(
                word.en,
                config.video.content,
                config.video.design
            );
            const videoExists = await FileSystem.exists(videoPath);

            if (
                videoStatus === "failed" ||
                videoStatus === "blocked" ||
                !videoExists
            ) {
                publishingSummary.skipped++;
                publishingSummary.wordsSkipped.push(word.en);

                console.warn(
                    `⏭ Publishing: ${word.en} — skipped because video is unavailable`
                );

                continue;
            }

            // 1. Генеруємо та зберігаємо JSON з метаданими.
            try {
                metadata = PublishingMetadataService.create(word);

                metadataPath =
                    await PublishingMetadataWriter.save(metadata);

                console.log(
                    `✅ Metadata: ${word.en} — saved to ${metadataPath}`
                );
            } catch (error) {
                publishingSummary.metadataFailed++;
                console.error(
                    `❌ Metadata: ${word.en} — generation failed`
                );

                console.error(error.message);

                // Без метаданих не можна сформувати пакет публікації.
                continue;
            }

            // 2. Створюємо готові текстові файли.
            try {

                const result = await PublishingPackageWriter.save(
                    metadata,
                    this.publishingOutputDirectory,
                    {
                        videoPath,
                        metadataPath,
                    }
                );


                console.log(
                    `✅ Publishing package: ${word.en} — saved to ${result.directory}`
                );
                try {
                    const readinessReport =
                        await PublishingReadinessService.check(result.directory);

                    publishingSummary.checked++;

                    if (readinessReport.status === "ready_for_review") {
                        publishingSummary.readyForReview++;
                    } else {
                        publishingSummary.needsFixes++;
                        publishingSummary.wordsNeedingFixes.push(word.en);
                    }

                    const statusIcon =
                        readinessReport.status === "ready_for_review" ? "✅" : "⚠️";

                    console.log(
                        `${statusIcon} Publishing readiness: ${word.en} — ${readinessReport.status}`
                    );

                    for (const [platform, platformReport] of Object.entries(
                        readinessReport.platforms
                    )) {
                        if (platformReport.errors.length > 0) {
                            publishingSummary.platformErrors[platform] =
                                (publishingSummary.platformErrors[platform] ?? 0) +
                                platformReport.errors.length;
                        }

                        const platformIcon =
                            platformReport.status === "ready_for_review" ? "✅" : "❌";

                        console.log(
                            `   ${platformIcon} ${platform}: ${platformReport.status}`
                        );
                    }

                    for (const error of readinessReport.errors) {
                        const target = error.platform ? `${error.platform}: ` : "";

                        console.error(`   ❌ ${target}${error.message}`);
                    }

                    for (const warning of readinessReport.warnings) {
                        console.warn(`   ⚠️ ${warning.message}`);
                    }
                } catch (error) {
                    publishingSummary.checkFailed++;
                    publishingSummary.wordsWithCheckFailures.push(word.en);

                    console.error(
                        `⚠️ Publishing readiness: ${word.en} — check failed`
                    );

                    console.error(error.message);
                }
            } catch (error) {
                publishingSummary.packageFailed++;

                console.error(
                    `❌ Publishing package: ${word.en} — save failed`
                );

                console.error(error.message);
            }
        }

        console.log("\n## Publishing readiness summary");

        console.log(
            `Checks completed: ${publishingSummary.checked}`
        );
        console.log(
            `Ready for review: ${publishingSummary.readyForReview}`
        );
        console.log(
            `Needs fixes: ${publishingSummary.needsFixes}`
        );
        console.log(
            `Readiness check failed: ${publishingSummary.checkFailed}`
        );
        console.log(
            `Metadata generation failed: ${publishingSummary.metadataFailed}`
        );
        console.log(
            `Package creation failed: ${publishingSummary.packageFailed}`
        );
        console.log(
            `Skipped (video unavailable): ${publishingSummary.skipped}`
        );

        if (publishingSummary.wordsSkipped.length > 0) {
            console.log(
                `Words skipped for publishing: ${publishingSummary.wordsSkipped.join(", ")}`
            );
        }

        if (publishingSummary.wordsNeedingFixes.length > 0) {
            console.log(
                `Words needing fixes: ${publishingSummary.wordsNeedingFixes.join(", ")}`
            );
        }

        if (publishingSummary.wordsWithCheckFailures.length > 0) {
            console.log(
                `Words with check failures: ${publishingSummary.wordsWithCheckFailures.join(", ")}`
            );
        }

        const platformErrors = Object.entries(
            publishingSummary.platformErrors
        );

        if (platformErrors.length === 0) {
            console.log("Platform errors: none");
        } else {
            console.log("Platform errors:");

            for (const [platform, count] of platformErrors) {
                console.log(`  ${platform}: ${count}`);
            }
        }

        console.log("\n## Pipeline completed");

    }

    // =========================
    // IMAGE
    // =========================

    async processImageTask({
        word,
        outputPath
    }) {
        if (await FileSystem.exists(outputPath)) {
            console.log(
                `⏭ Image: ${word.en} — already exists`
            );

            return "skipped";
        }

        let promptVariants;

        try {
            promptVariants = this.imagePrompt.buildVariants(word);
        } catch (error) {
            console.error(`❌ Image: ${word.en} — invalid image description`);
            console.error(error.message);
            return "failed";
        }

        let promptVariantIndex = 0;

        for (
            let attempt = 1;
            attempt <= this.maxRetries;
            attempt++
        ) {
            try {
                console.log(
                    `▶ Image: ${word.en} — generating ` +
                    `(attempt ${attempt}/${this.maxRetries})`
                );

                await this.image.generate(
                    promptVariants[promptVariantIndex],
                    outputPath
                );

                console.log(
                    `✅ Image: ${word.en} — generated`
                );

                return "generated";

            } catch (error) {
                console.error(
                    `⚠️ Image: ${word.en} — ` +
                    `attempt ${attempt} failed`
                );

                console.error(error.message);

                if (
                    this.imagePrompt.isModerationError(error) &&
                    promptVariantIndex < promptVariants.length - 1
                ) {
                    promptVariantIndex++;
                    console.warn(
                        `🔄 Image: ${word.en} — moderation rejection; ` +
                        `switching to prompt variant ${promptVariantIndex + 1}/${promptVariants.length}`
                    );
                }

                if (attempt < this.maxRetries) {
                    await this.waitBeforeRetry(attempt);
                }
            }
        }

        console.error(
            `❌ Image: ${word.en} — ` +
            `failed after ${this.maxRetries} attempts`
        );

        return "failed";
    }

    // =========================
    // AUDIO
    // =========================

    async processTask({
        language,
        text,
        outputPath
    }) {
        if (await FileSystem.exists(outputPath)) {
            console.log(
                `⏭ ${language.code}: ${text} — already exists`
            );

            return "skipped";
        }

        for (
            let attempt = 1;
            attempt <= this.maxRetries;
            attempt++
        ) {
            try {
                console.log(
                    `▶ ${language.code}: ${text} — generating ` +
                    `(attempt ${attempt}/${this.maxRetries})`
                );

                await this.tts.generate(
                    text,
                    language.code,
                    outputPath
                );

                console.log(
                    `✅ ${language.code}: ${text} — generated`
                );

                return "generated";

            } catch (error) {
                console.error(
                    `⚠️ ${language.code}: ${text} — ` +
                    `attempt ${attempt} failed`
                );

                console.error(error.message);

                if (attempt < this.maxRetries) {
                    await this.waitBeforeRetry(attempt);
                }
            }
        }

        console.error(
            `❌ ${language.code}: ${text} — ` +
            `failed after ${this.maxRetries} attempts`
        );

        return "failed";
    }

    // =========================
    // VIDEO
    // =========================

    async processVideoTask({
        word,
        imagePath,
        imageResult,
        audioPaths,
        audioResults,
        outputPath,
    }) {
        const outputExists = await FileSystem.exists(outputPath);

        if (outputExists && !this.force) {
            console.log(`⏭ Video: ${word.en} — already exists`);
            return "skipped";
        }

        if (outputExists && this.force) {
            console.log(`🔄 Video: ${word.en} — force regeneration`);
        }

        // Перевіряємо всі залежності до запуску FFmpeg або QuizVideoService.
        // Для quiz звукові доріжки генеруються самим QuizVideoService.
        const missingAssets = [];

        if (
            imageResult === "failed" ||
            !(await FileSystem.exists(imagePath))
        ) {
            missingAssets.push("image");
        }

        if (config.video.content !== "quiz") {
            if (
                audioResults.length !== languages.length ||
                audioResults.includes("failed")
            ) {
                missingAssets.push("audio generation");
            }

            const missingAudioFiles = [];

            for (const audioPath of audioPaths) {
                if (!(await FileSystem.exists(audioPath))) {
                    missingAudioFiles.push(audioPath);
                }
            }

            if (missingAudioFiles.length > 0) {
                missingAssets.push(
                    `audio files: ${missingAudioFiles.length} missing`
                );
            }
        }

        if (missingAssets.length > 0) {
            console.warn(
                `⏭ Video: ${word.en} — skipped; missing prerequisites: ` +
                missingAssets.join(", ")
            );

            return "blocked";
        }

        for (
            let attempt = 1;
            attempt <= this.maxRetries;
            attempt++
        ) {
            try {
                console.log(
                    `▶ Video: ${word.en} — generating ` +
                    `(attempt ${attempt}/${this.maxRetries})`
                );

                /*
                 * QUIZ VIDEO
                 *
                 * QuizVideoService сам виконує:
                 * 1. Quiz timeline
                 * 2. Quiz audio
                 * 3. Quiz visual
                 * 4. Video + audio mux
                 */

                if (config.video.content === "quiz") {
                    const result =
                        await this.quizVideoService.create(
                            word,
                            imagePath,
                            outputPath,
                            config.video.design,
                            config.video.content
                        );

                    console.log(
                        `✅ Quiz video: ${word.en} — generated`
                    );

                    console.log(
                        `   Duration: ${result.duration.toFixed(3)} s`
                    );

                    return "generated";
                }

                /*
                 * NORMAL VIDEO
                 *
                 * Звичайний Pipeline залишаємо
                 * без змін.
                 */

                const wordSlug = word.en.toLowerCase();

                const mergedAudioPath =
                    `output/temp/${wordSlug}.mp3`;

                await FileSystem.ensureDirectory(
                    mergedAudioPath
                );

                /*
                 * 1. Merge language audio
                 */

                await this.audio.merge(
                    audioPaths,
                    mergedAudioPath
                );

                /*
                 * 2. Build timeline
                 */

                const timeline =
                    await this.timeline.createForWord(
                        word,
                        languages,
                        OutputPathService
                    );

                const duration =
                    this.timeline.getDuration(timeline);

                /*
                 * 3. Render final video
                 */

                await this.video.create(
                    word,
                    imagePath,
                    mergedAudioPath,
                    timeline,
                    outputPath,
                    config.video.design,
                    config.video.content
                );

                console.log(
                    `✅ Video: ${word.en} — generated`
                );

                console.log(
                    `   Duration: ${duration.toFixed(3)} s`
                );

                return "generated";

            } catch (error) {
                console.error(
                    `⚠️ Video: ${word.en} — ` +
                    `attempt ${attempt} failed`
                );

                console.error(error.message);

                if (attempt < this.maxRetries) {
                    await this.waitBeforeRetry(attempt);
                }
            }
        }

        console.error(
            `❌ Video: ${word.en} — ` +
            `failed after ${this.maxRetries} attempts`
        );

        return "failed";
    }

    // =========================
    // RETRY
    // =========================

    async waitBeforeRetry(attempt) {
        const delay =
            this.retryDelay * attempt;

        console.log(
            `🔄 Retrying in ${delay / 1000}s...`
        );

        await new Promise(resolve =>
            setTimeout(resolve, delay)
        );
    }
}
