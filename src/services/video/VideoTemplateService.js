import path from "path";

import { videoDesign } from "../../config/videoDesign.js";
import { videoContent } from "../../config/videoContent.js";

export class VideoTemplateService {
  getWordTemplate(
    languageCount = 5,
    designName = "default",
    contentName = "default",
  ) {
    const design = videoDesign[designName];
    const content = videoContent[contentName];

    if (!design) {
      throw new Error(`Video design not found: ${designName}`);
    }

    if (!content) {
      throw new Error(`Video content profile not found: ${contentName}`);
    }

    const layout = this.getResponsiveLayout(languageCount, design);

    return {
      width: 1080,
      height: 1920,

      colors: {
        ...design.colors,
      },

      title: {
        ...design.title,
      },

      image: {
        ...design.image,
      },

      mainWord: {
        y: layout.mainWordY,
        fontSize: layout.mainWordFontSize,
      },

      translations: {
        layout: design.translations.layout ?? "active",

        rowGap: layout.translationRowGap ?? design.translations.rowGap ?? 0,

        startY: layout.translationStartY,
        lineHeight: layout.translationLineHeight,

        card: {
          x: design.translations.card.x,
          y: layout.translationCardY,
          width: design.translations.card.width,
          height:
            layout.translationCardHeight ?? design.translations.card.height,
        },

        flag: {
          ...design.translations.flag,
          size: layout.translationFlagSize ?? design.translations.flag.size,
        },

        labelX: design.translations.label.x,

        labelFontSize:
          layout.translationLabelFontSize ?? design.translations.label.fontSize,

        textX: design.translations.text.x,

        textFontSize: layout.translationTextFontSize,

        textColor: design.translations.text.color,

        animation: {
          ...design.translations.animation,
        },
      },

      footer: {
        dividerY: layout.footerDividerY,
        textY: layout.footerTextY,
        fontSize: design.footer.fontSize,
        categoryX: design.footer.categoryX,
        levelX: design.footer.levelX,
      },

      margins: {
        ...design.margins,
      },

      content: {
        ...content,
      },

      responsive: {
        languageCount,
        designName,
        contentName,
      },
    };
  }

  getResponsiveLayout(languageCount, design) {
    const count = Math.max(1, Number(languageCount) || 1);

    /*
     * STACKED LAYOUT
     */

    if (design.translations.layout === "stacked") {
      const rowGap = design.translations.rowGap ?? 8;

      const bottomPadding = 36;

      const availableHeight =
        design.footer.dividerY -
        design.translations.card.y -
        bottomPadding -
        (count - 1) * rowGap;

      const cardHeight = Math.min(
        design.translations.card.height,
        Math.floor(availableHeight / count),
      );

      if (cardHeight < 40) {
        throw new Error(
          `Not enough vertical space for ${count} stacked translations.`,
        );
      }

      return {
        mainWordY: design.mainWord.y,

        mainWordFontSize: design.mainWord.fontSize,

        translationStartY:
          design.translations.card.y + Math.round(cardHeight / 2),

        translationCardY: design.translations.card.y,

        translationCardHeight: cardHeight,

        translationRowGap: rowGap,

        translationLineHeight: cardHeight + rowGap,

        translationFlagSize: Math.min(
          design.translations.flag.size,
          cardHeight - 16,
        ),

        translationTextFontSize: Math.min(
          design.translations.text.fontSize,
          cardHeight - 14,
        ),

        translationLabelFontSize: Math.min(
          design.translations.label.fontSize,
          cardHeight - 28,
        ),

        footerDividerY: design.footer.dividerY,

        footerTextY: design.footer.textY,
      };
    }

    /*
     * DEFAULT / MINIMAL LAYOUT
     */

    const referenceCount = 5;

    const extraLanguages = Math.max(0, count - referenceCount);

    const fewerLanguages = Math.max(0, referenceCount - count);

    const translationStartY =
      design.translations.card.y +
      40 -
      extraLanguages * 28 +
      Math.min(fewerLanguages, 2) * 18;

    const translationCardY = translationStartY - 40;

    const footerDividerY =
      design.footer.dividerY + Math.min(extraLanguages, 3) * 10;

    const footerTextY = design.footer.textY + Math.min(extraLanguages, 3) * 10;

    const translationTextFontSize = Math.max(
      56,
      Math.min(
        design.translations.text.fontSize,
        design.translations.text.fontSize - extraLanguages * 2,
      ),
    );

    const mainWordFontSize = Math.max(
      78,
      Math.min(
        design.mainWord.fontSize,
        design.mainWord.fontSize - extraLanguages * 2,
      ),
    );

    const translationLineHeight = Math.max(
      82,
      Math.min(100, 100 - extraLanguages * 4),
    );

    return {
      mainWordY: design.mainWord.y - extraLanguages * 8,

      mainWordFontSize,

      translationStartY,

      translationCardY,

      translationLineHeight,

      translationTextFontSize,

      footerDividerY,

      footerTextY,
    };
  }

  getFont() {
    return path.join(process.env.WINDIR || "C:\\Windows", "Fonts", "arial.ttf");
  }
}
