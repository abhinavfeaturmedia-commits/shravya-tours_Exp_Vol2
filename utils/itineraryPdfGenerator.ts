import {
    ItineraryPdfParams,
    ItineraryPdfTemplateId,
    PDF_TEMPLATE_OPTIONS,
    PdfTemplateOptionMeta,
    prepareItineraryPdfContext,
} from './itineraryPdfShared';
import { renderPortfolioTemplate } from './pdfTemplates/portfolioTemplate';
import { renderMagazineTemplate } from './pdfTemplates/magazineTemplate';
import { renderExpressTemplate } from './pdfTemplates/expressTemplate';

export type { ItineraryPdfParams, ItineraryPdfTemplateId, PdfTemplateOptionMeta };
export { PDF_TEMPLATE_OPTIONS };

/**
 * Generates a Shrawello-branded itinerary PDF using the selected template style:
 * - 'portfolio': Executive Portfolio (Deep Coastal Ink & Champagne Gold, 4-5 pages)
 * - 'magazine':  Wanderlust Magazine (Ocean Blue & Sunset Coral photo spreads, 4-5 pages)
 * - 'express':   Express Mobile Brief (Navy & Orange 2-page quick quote)
 */
export const generateLuxuryItineraryPDF = async (params: ItineraryPdfParams): Promise<void> => {
    const templateId: ItineraryPdfTemplateId = params.templateId || 'portfolio';
    const ctx = await prepareItineraryPdfContext({ ...params, templateId });

    switch (templateId) {
        case 'magazine':
            renderMagazineTemplate(ctx);
            break;
        case 'express':
            renderExpressTemplate(ctx);
            break;
        case 'portfolio':
        default:
            renderPortfolioTemplate(ctx);
            break;
    }
};
