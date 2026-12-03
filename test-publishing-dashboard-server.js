
import assert from "node:assert/strict";

import {
    mkdir,
    mkdtemp,
    readFile,
    rm,
    writeFile,
} from "node:fs/promises";

import os from "node:os";
import path from "node:path";

import {
    PublicationTrackingService,
} from "./src/services/PublicationTrackingService.js";

import {
    PublishingDashboardServer,
} from "./src/services/PublishingDashboardServer.js";

async function runTests() {
    const projectRoot = await mkdtemp(
        path.join(os.tmpdir(), "publishing-dashboard-server-test-")
    );

    let server;

    try {
        console.log("▶ Testing PublishingDashboardServer...");

        const dashboardPath = path.join(
            projectRoot,
            "output",
            "publishing",
            "dashboard.html"
        );

        await mkdir(path.dirname(dashboardPath), {
            recursive: true,
        });

        await writeFile(
            dashboardPath,
            "<!DOCTYPE html><html><head></head><body>Dashboard</body></html>",
            "utf8"
        );

        const queueItems = [
            {
                word: "Bicycle",
                platforms: [
                    "tiktok",
                    "instagram",
                    "youtubeShorts",
                ],
            },
        ];

        let queueBuildCount = 0;
        let dashboardGenerateCount = 0;

        server = await PublishingDashboardServer.start({
            projectRoot,
            dashboardPath,
            port: 0,

            queueBuilder: async ({ projectRoot: receivedRoot }) => {
                queueBuildCount += 1;

                assert.equal(
                    receivedRoot,
                    path.resolve(projectRoot)
                );

                return {
                    items: queueItems,
                };
            },

            trackingService: PublicationTrackingService,

            dashboardService: {
                async generate(options) {
                    dashboardGenerateCount += 1;

                    assert.equal(
                        options.projectRoot,
                        path.resolve(projectRoot)
                    );

                    assert.equal(
                        options.outputFile.split(path.sep).join("/"),
                        "output/publishing/dashboard.html"
                    );

                    return {
                        report: {
                            status: "ready_for_review",
                        },
                    };
                },
            },
        });

        console.log("✅ Local HTTP server started");

        assert.ok(
            server.url.startsWith("http://127.0.0.1:")
        );

        console.log("✅ Server binds only to localhost");

        // 1. Отримуємо HTML та CSRF-токен.
        const pageResponse = await fetch(server.url);

        assert.equal(pageResponse.status, 200);

        const html = await pageResponse.text();

        const tokenMatch = html.match(
            /window\.__PUBLISHING_DASHBOARD_CONFIG__=(\{.*?\});<\/script>/
        );

        assert.ok(tokenMatch);

        const config = JSON.parse(tokenMatch[1]);
        const csrfToken = config.csrfToken;

        assert.equal(config.enabled, true);
        assert.match(csrfToken, /^[a-f0-9]{64}$/);

        console.log("✅ Dashboard HTML includes a session CSRF token");

        assert.equal(
            pageResponse.headers.get("access-control-allow-origin"),
            null
        );

        console.log("✅ Cross-origin access is not enabled");

        const endpoint =
            `${server.url}/api/publication-status`;

        const origin = server.url;

        async function update(payload, headers = {}) {
            return fetch(endpoint, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Origin: origin,
                    "X-CSRF-Token": csrfToken,
                    ...headers,
                },
                body: JSON.stringify(payload),
            });
        }

        // 2. Запит без CSRF-токена.
        const missingToken = await update(
            {
                word: "Bicycle",
                platform: "tiktok",
                status: "published",
                url: "https://example.com/bicycle",
                publishedAt: "2026-11-29T18:00:00.000Z",
            },
            {
                "X-CSRF-Token": "",
            }
        );

        assert.equal(missingToken.status, 403);

        console.log("✅ Missing CSRF token is rejected");

        // 3. Запит з іншого Origin.
        const foreignOrigin = await update(
            {
                word: "Bicycle",
                platform: "tiktok",
                status: "published",
                url: "https://example.com/bicycle",
                publishedAt: "2026-11-29T18:00:00.000Z",
            },
            {
                Origin: "http://example.com",
            }
        );

        assert.equal(foreignOrigin.status, 403);

        console.log("✅ Cross-origin requests are rejected");

        // 4. Непідтримуваний Content-Type.
        const unsupportedContentType = await update(
            {
                word: "Bicycle",
                platform: "tiktok",
                status: "pending",
            },
            {
                "Content-Type": "text/plain",
            }
        );

        assert.equal(unsupportedContentType.status, 415);

        console.log("✅ Unsupported content types are rejected");

        // 5. Невідоме слово.
        const unknownWord = await update({
            word: "UnknownWord",
            platform: "tiktok",
            status: "pending",
        });

        assert.equal(unknownWord.status, 404);

        console.log("✅ Unknown publishing packages are rejected");

        // 6. Непідтримувана платформа.
        const unsupportedPlatform = await update({
            word: "Bicycle",
            platform: "unsupported",
            status: "pending",
        });

        assert.equal(unsupportedPlatform.status, 400);

        console.log("✅ Unsupported platforms are rejected");

        // 7. Published без URL.
        const missingUrl = await update({
            word: "Bicycle",
            platform: "tiktok",
            status: "published",
            publishedAt: "2026-11-29T18:00:00.000Z",
        });

        assert.equal(missingUrl.status, 400);

        console.log("✅ Published status requires a URL");

        // 8. Невалідний протокол URL.
        const invalidUrl = await update({
            word: "Bicycle",
            platform: "tiktok",
            status: "published",
            url: "ftp://example.com/bicycle",
            publishedAt: "2026-11-29T18:00:00.000Z",
        });

        assert.equal(invalidUrl.status, 400);

        console.log("✅ Unsupported URL protocols are rejected");

        // 9. Успішно встановлюємо Published.
        const publishedAt = "2026-11-29T18:00:00.000Z";
        const publishedUrl = "https://example.com/bicycle";

        const publishResponse = await update({
            word: "Bicycle",
            platform: "tiktok",
            status: "published",
            url: publishedUrl,
            publishedAt,
        });

        assert.equal(publishResponse.status, 200);

        const publishResult = await publishResponse.json();

        assert.equal(publishResult.ok, true);
        assert.equal(publishResult.word, "Bicycle");
        assert.equal(publishResult.platform, "tiktok");
        assert.equal(
            publishResult.publication.status,
            "published"
        );

        console.log("✅ Published status is saved through the API");

        // 10. Перевіряємо реальний JSON на диску.
        const savedStatus =
            await PublicationTrackingService.getForWord({
                word: "Bicycle",
                platforms: ["tiktok"],
                projectRoot,
            });

        assert.deepEqual(savedStatus.platforms.tiktok, {
            status: "published",
            publishedAt,
            url: publishedUrl,
        });

        console.log("✅ Publication status is persisted correctly");

        // 11. Скидаємо статус назад у Pending.
        const pendingResponse = await update({
            word: "Bicycle",
            platform: "tiktok",
            status: "pending",
        });

        assert.equal(pendingResponse.status, 200);

        const pendingResult = await pendingResponse.json();

        assert.equal(
            pendingResult.publication.status,
            "pending"
        );

        assert.equal(
            pendingResult.publication.url,
            null
        );

        console.log("✅ Pending status resets URL and date");

        // 12. Перевіряємо JSON після скидання.
        const resetStatus =
            await PublicationTrackingService.getForWord({
                word: "Bicycle",
                platforms: ["tiktok"],
                projectRoot,
            });

        assert.deepEqual(resetStatus.platforms.tiktok, {
            status: "pending",
            publishedAt: null,
            url: null,
        });

        console.log("✅ Reset status is persisted correctly");

        // 13. Після кожної зміни Dashboard перебудовується.
        assert.equal(queueBuildCount, 3);
        assert.equal(dashboardGenerateCount, 2);

        console.log("✅ Dashboard is regenerated after successful updates");

        // 14. Перевіряємо реальний файл status.
        const statusFile = path.join(
            projectRoot,
            "output",
            "publishing",
            "publication-status.json"
        );

        const savedFile = JSON.parse(
            await readFile(statusFile, "utf8")
        );

        assert.equal(
            savedFile.items.Bicycle.tiktok.status,
            "pending"
        );

        console.log("✅ Publication tracking JSON is valid");

        console.log(
            "\n✅ All PublishingDashboardServer tests passed."
        );
    } finally {
        if (server) {
            await server.close();
            console.log("🛑 Local HTTP server stopped");
        }

        await rm(projectRoot, {
            recursive: true,
            force: true,
        });

        console.log("🧹 Temporary server files removed");
    }
}

runTests().catch((error) => {
    console.error(
        "\n❌ PublishingDashboardServer tests failed."
    );

    console.error(error);
    process.exitCode = 1;
});
