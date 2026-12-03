import autoTable from 'jspdf-autotable';
import {
    PORTFOLIO_THEME as THEME,
    PreparedItineraryContext,
    cleanText,
    cleanTitle,
    createTemplatePageTools,
    drawBedIcon,
    drawCheckIcon,
    drawChevron,
    drawCompassPin,
    drawCrossIcon,
    drawDiamondAccent,
    drawSnapshotIcon,
    savePreparedItineraryPdf,
    toTitleCase,
} from '../itineraryPdfShared';

export function renderPortfolioTemplate(ctx: PreparedItineraryContext): void {
    const {
        doc,
        pageW,
        margin,
        contentW,
        CONTENT_TOP_Y,
        SAFE_BOTTOM_Y,
        activeFont,
        mediumStyle,
        params,
        brandName,
        brandPhone,
        brandWebsite,
        bankName,
        bankAccountName,
        bankAccountNumber,
        bankIfsc,
        upiId,
        specialistName,
        specialistRole,
        specialistPhone,
        specialistEmail,
        clientGreetingName,
        coverPhotoBase64,
        bankQrBase64,
        cleanCircuitNames,
        routeString,
        displayTitle,
        safeNights,
        safeDays,
        safeGuests,
        mealPlanCode,
        mealPlanDisplayName,
        perPaxAmount,
        perDayAmount,
        finalPrice,
        isTaxIncluded,
        gstRateLabel,
        validUntilDate,
        isInternational,
        isKerala,
        isPilgrimage,
        hotelRows,
        vehicleRows,
        preparedDays,
        transitMatrix,
        activeInclusions,
        activeExclusions,
        regionalHighlights,
        driveTips,
        advisoryCards,
        optServices,
        showOptionalUpgrades,
        paymentSchedule,
        cancellationTiers,
        faqs,
    } = ctx;

    const { tripDetails, masterLocations } = params;

    const tools = createTemplatePageTools(ctx, {
        primary: THEME.ink,
        accent: THEME.gold,
        accentText: THEME.goldDeep,
        border: THEME.border,
        inkMid: THEME.inkMid,
        inkMuted: THEME.inkMuted,
        headerSubtitle: 'BESPOKE HOLIDAYS & CURATED EXPERIENCES',
        rightBadgeTitle: 'BESPOKE LUXURY ITINERARY PORTFOLIO',
        useCompactContinuationHeader: true,
    });

    // =========================================================================
    // PAGE 1: EDITORIAL SPLIT HERO, SNAPSHOT CARDS, ROUTE STRIP, STAYS & FLEET
    // =========================================================================
    tools.drawPageDecorations();
    let y = CONTENT_TOP_Y - 1.5;

    const heroH = 50;
    const heroPhotoW = coverPhotoBase64 ? 72 : 0;
    const heroLeftW = contentW - heroPhotoW;

    doc.setFillColor(...THEME.ink);
    doc.roundedRect(margin, y, contentW, heroH, 2.0, 2.0, 'F');

    if (coverPhotoBase64) {
        try {
            doc.setFillColor(...THEME.ivory);
            doc.roundedRect(margin + heroLeftW, y + 1.5, heroPhotoW - 1.5, heroH - 3.0, 1.5, 1.5, 'F');
            doc.addImage(coverPhotoBase64, 'JPEG', margin + heroLeftW + 0.6, y + 2.1, heroPhotoW - 2.7, heroH - 4.2, undefined, 'FAST');
        } catch { /* skip broken image */ }
    }

    doc.setFillColor(...THEME.gold);
    doc.rect(margin + 3.2, y + 4.5, 1.1, heroH - 9.0, 'F');

    const heroTagline = isPilgrimage
        ? 'SACRED PILGRIMAGE & HERITAGE JOURNEY'
        : isInternational
            ? 'BESPOKE INTERNATIONAL EXPEDITION'
            : 'CURATED LUXURY ESCAPE & TRAVEL PORTFOLIO';
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.0);
    doc.setTextColor(...THEME.gold);
    doc.text(heroTagline, margin + 7.5, y + 8.5);

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(13.8);
    doc.setTextColor(...THEME.white);
    const wrappedHeroTitle = doc.splitTextToSize(displayTitle, heroLeftW - 13).slice(0, 2);
    doc.text(wrappedHeroTitle, margin + 7.5, y + 15.5);

    const routeSubY = y + 15.5 + (wrappedHeroTitle.length * 5.6) + 1.0;
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(7.8);
    doc.setTextColor(218, 226, 236);
    const wrappedRouteSub = doc.splitTextToSize(cleanCircuitNames.join('  •  ') || routeString, heroLeftW - 13).slice(0, 2);
    doc.text(wrappedRouteSub, margin + 7.5, routeSubY);

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...THEME.gold);
    doc.text(
        `${safeNights} Nights / ${safeDays} Days   |   ${safeGuests} Guests   |   ${mealPlanDisplayName}`,
        margin + 7.5,
        y + heroH - 5.2
    );

    y += heroH + 5.0;

    // Personalized Welcome
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.0);
    doc.setTextColor(...THEME.goldDeep);
    doc.text('PREPARED EXCLUSIVELY FOR', margin, y);

    if (validUntilDate) {
        doc.setFont(activeFont, mediumStyle);
        doc.setFontSize(7.2);
        doc.setTextColor(...THEME.inkMuted);
        doc.text(`Quote Valid Until: ${cleanText(validUntilDate)}`, pageW - margin, y, { align: 'right' });
    }

    y += 4.6;
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(12.0);
    doc.setTextColor(...THEME.ink);
    doc.text(clientGreetingName, margin, y);

    y += 4.8;
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...THEME.inkMid);
    const welcomeText = `Thank you for choosing ${brandName} as your travel partner for "${toTitleCase(displayTitle)}". Below is your tailored itinerary portfolio covering handpicked stays, private mobility, day-by-day experiences, and transparent pricing.`;
    const wrappedWelcome = doc.splitTextToSize(welcomeText, contentW);
    doc.text(wrappedWelcome, margin, y);
    y += (wrappedWelcome.length * 3.7) + 3.5;

    // 4-Card Snapshot Strip
    const bentoW = (contentW - 6) / 4;
    const bentoH = 21.0;
    const bentoMetrics: Array<{ label: string; val: string; sub: string; icon: 'clock' | 'users' | 'meal' | 'price'; highlight?: boolean }> = [
        { label: 'DURATION', val: `${safeNights}N / ${safeDays}D`, sub: `${safeDays} Days Total`, icon: 'clock' },
        { label: 'TRAVEL PARTY', val: `${safeGuests} Guests`, sub: `${tripDetails.adults || 2} Adults${tripDetails.children ? `, ${tripDetails.children} Kids` : ''}`, icon: 'users' },
        { label: 'MEAL PLAN', val: mealPlanCode, sub: mealPlanDisplayName, icon: 'meal' },
        {
            label: 'PER GUEST INVESTMENT',
            val: `${ctx.formatPdfMoney(perPaxAmount)}`,
            sub: `Total: ${ctx.formatPdfMoney(finalPrice)} (${isTaxIncluded ? 'Incl. GST' : `+${gstRateLabel}`})`,
            icon: 'price',
            highlight: true,
        },
    ];

    bentoMetrics.forEach((m, idx) => {
        const bx = margin + (idx * (bentoW + 2));
        doc.setFillColor(...(m.highlight ? THEME.goldTint : THEME.ivory));
        doc.setDrawColor(...(m.highlight ? THEME.gold : THEME.border));
        doc.setLineWidth(m.highlight ? 0.4 : 0.25);
        doc.roundedRect(bx, y, bentoW, bentoH, 1.5, 1.5, 'FD');

        doc.setFillColor(...(m.highlight ? THEME.gold : THEME.ink));
        doc.rect(bx + 3.0, y + 1.2, bentoW - 6.0, 0.5, 'F');

        drawSnapshotIcon(doc, m.icon, bx + bentoW - 4.8, y + 5.2, m.highlight ? THEME.goldDeep : THEME.inkMuted);

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(6.3);
        doc.setTextColor(...(m.highlight ? THEME.goldDeep : THEME.inkMuted));
        doc.text(m.label, bx + 3.2, y + 5.8);

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(10.0);
        doc.setTextColor(...(m.highlight ? THEME.goldDeep : THEME.ink));
        doc.text(m.val, bx + 3.2, y + 12.2);

        doc.setFont(activeFont, 'normal');
        doc.setFontSize(6.7);
        doc.setTextColor(...THEME.inkMid);
        const subClipped = doc.splitTextToSize(m.sub, bentoW - 6)[0] || m.sub;
        doc.text(subClipped, bx + 3.2, y + 17.5);
    });

    y += bentoH + 4.5;

    // Route Flow Ribbon
    if (tripDetails.destinations && tripDetails.destinations.length > 1) {
        const shortenRibbonCity = (raw: string): string => {
            const cleaned = cleanText(raw).replace(/\s*\([^)]*\)/g, '').trim();
            if (/^thiruvananthapuram$/i.test(cleaned)) return 'Trivandrum';
            if (/^chhatrapati\s*sambhajinagar$/i.test(cleaned)) return 'Sambhajinagar';
            return cleaned.length > 15 ? `${cleaned.slice(0, 14)}..` : cleaned;
        };
        const legs = tripDetails.destinations.slice(0, 6).map((leg: any) => {
            const rawLoc = masterLocations?.find((l) => String(l.id) === String(leg.locationId))?.name || leg.locationId || '';
            return { name: shortenRibbonCity(rawLoc), nights: Number(leg.nights) || 1 };
        });

        doc.setFillColor(...THEME.ivory);
        doc.setDrawColor(...THEME.borderSoft);
        doc.setLineWidth(0.25);
        doc.roundedRect(margin, y, contentW, 10.5, 1.4, 1.4, 'FD');

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(6.6);
        doc.setTextColor(...THEME.goldDeep);
        doc.text('ROUTE FLOW:', margin + 3.5, y + 6.4);

        let rx = margin + 26.5;
        const availableRibbonW = contentW - 29.0 - ((legs.length - 1) * 4.2);
        const pillFontSize = legs.length >= 5 ? 6.1 : 6.7;
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(pillFontSize);
        const rawWidths = legs.map((leg: { name: string; nights: number }) => doc.getTextWidth(`${leg.nights}N ${leg.name}`) + 4.4);
        const totalDesiredW = rawWidths.reduce((a: number, b: number) => a + b, 0);
        const widthScale = totalDesiredW > availableRibbonW ? (availableRibbonW / totalDesiredW) : 1;

        legs.forEach((leg: { name: string; nights: number }, lIdx: number) => {
            const pillLabel = `${leg.nights}N ${leg.name}`;
            const labelW = rawWidths[lIdx] * widthScale;
            if (rx + labelW > margin + contentW - 2) return;
            doc.setFillColor(...THEME.white);
            doc.setDrawColor(...THEME.border);
            doc.roundedRect(rx, y + 2.1, labelW, 6.3, 1.0, 1.0, 'FD');
            doc.setTextColor(...THEME.ink);
            doc.text(pillLabel, rx + (labelW / 2), y + 6.1, { align: 'center' });

            rx += labelW + 1.5;
            if (lIdx < legs.length - 1 && rx + 3.5 < margin + contentW - 2) {
                drawChevron(doc, rx, y + 5.2, THEME.goldDeep);
                rx += 2.7;
            }
        });
        y += 14.5;
    }

    // Accommodation Plan Table
    y = tools.drawSectionHeading('Curated Accommodation Plan', y);
    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        theme: 'grid',
        pageBreak: 'avoid',
        head: [['Destination / City', 'Duration', 'Curated Hotel / Property', 'Rooms Allocated']],
        body: hotelRows,
        styles: {
            fontSize: 7.8,
            font: activeFont,
            textColor: THEME.inkMid,
            cellPadding: 2.8,
            lineColor: THEME.borderSoft,
            lineWidth: 0.25,
            valign: 'middle',
        },
        headStyles: {
            fillColor: THEME.ink,
            textColor: THEME.white,
            font: activeFont,
            fontStyle: 'bold',
            fontSize: 7.8,
            cellPadding: 2.8,
            valign: 'middle',
        },
        alternateRowStyles: { fillColor: THEME.ivory },
        columnStyles: {
            0: { cellWidth: 40, font: activeFont, fontStyle: 'bold', textColor: THEME.ink },
            1: { cellWidth: 20, halign: 'center' },
            2: { cellWidth: 72 },
            3: { cellWidth: 50, halign: 'center' },
        },
        didParseCell: (data) => {
            if (data.section === 'head' && (data.column.index === 1 || data.column.index === 3)) {
                data.cell.styles.halign = 'center';
            }
        },
    });
    y = (doc as any).lastAutoTable.finalY + 5.5;

    // Dedicated Private Fleet Table
    y = tools.ensureSpace(y, 26 + (vehicleRows.length * 8));
    y = tools.drawSectionHeading('Dedicated Private Fleet & Mobility', y);
    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        theme: 'grid',
        pageBreak: 'avoid',
        head: [['Sr.', 'Vehicle Type & Capacity', 'Duration', 'Inclusions & Circuit Route']],
        body: vehicleRows,
        styles: {
            fontSize: 7.8,
            font: activeFont,
            textColor: THEME.inkMid,
            cellPadding: 2.8,
            lineColor: THEME.borderSoft,
            lineWidth: 0.25,
            valign: 'middle',
        },
        headStyles: {
            fillColor: THEME.ink,
            textColor: THEME.white,
            font: activeFont,
            fontStyle: 'bold',
            fontSize: 7.8,
            cellPadding: 2.8,
            valign: 'middle',
        },
        columnStyles: {
            0: { cellWidth: 11, halign: 'center', font: activeFont, fontStyle: 'bold', textColor: THEME.ink },
            1: { cellWidth: 55, font: activeFont, fontStyle: 'bold', textColor: THEME.ink },
            2: { cellWidth: 20, halign: 'center' },
            3: { cellWidth: 'auto' },
        },
        didParseCell: (data) => {
            if (data.section === 'head' && (data.column.index === 0 || data.column.index === 2)) {
                data.cell.styles.halign = 'center';
            }
        },
    });
    y = (doc as any).lastAutoTable.finalY + 4.5;

    // 4-Column Quality Assurance Strip
    const pillars = [
        { title: 'Handpicked Stays', desc: `Verified 3/4-star hotels with daily ${mealPlanDisplayName}.` },
        { title: 'Private AC Fleet', desc: 'Commercial permit vehicle, seasoned driver, tolls & fuel.' },
        {
            title: 'Thoughtful Pacing',
            desc: isPilgrimage
                ? 'Balanced darshan slots with comfort & refreshment halts.'
                : 'Relaxed discovery with scenic photo & meal stops.',
        },
        { title: '24x7 Concierge', desc: 'Direct phone & on-ground coordination throughout.' },
    ];
    const qaH = 21.5;
    if (y + qaH <= SAFE_BOTTOM_Y) {
        doc.setFillColor(...THEME.ivory);
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.25);
        doc.roundedRect(margin, y, contentW, qaH, 1.4, 1.4, 'FD');

        const pColW = contentW / 4;
        pillars.forEach((p, idx) => {
            const px = margin + (idx * pColW);
            if (idx > 0) {
                doc.setDrawColor(...THEME.border);
                doc.setLineWidth(0.2);
                doc.line(px, y + 3.5, px, y + qaH - 3.5);
            }
            drawDiamondAccent(doc, px + 4.2, y + 5.6, 0.85, THEME.gold);
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(7.6);
            doc.setTextColor(...THEME.ink);
            doc.text(p.title, px + 6.8, y + 6.4);

            doc.setFont(activeFont, 'normal');
            doc.setFontSize(7.0);
            doc.setTextColor(...THEME.inkMid);
            doc.text(doc.splitTextToSize(p.desc, pColW - 7.5), px + 3.8, y + 11.2);
        });
    }

    // =========================================================================
    // DAY-WISE EXPERIENCE STORYBOOK (Dynamic Flow)
    // =========================================================================
    y = tools.startNewPage();
    y = tools.drawSectionHeading('Day-Wise Experience Storybook', y, 'CURATED DAILY ITINERARY');

    preparedDays.forEach((dayCard) => {
        const hasPhoto = Boolean(dayCard.photoSplitBase64);
        const textBlockW = hasPhoto ? (contentW - 68) : (contentW - 26);

        doc.setFont(activeFont, 'normal');
        doc.setFontSize(8.2);
        let timelineBodyH = 0;
        dayCard.timeline.forEach((entry) => {
            const usableW = entry.time ? (textBlockW - 15) : textBlockW;
            const lines = doc.splitTextToSize(entry.text, usableW);
            timelineBodyH += (lines.length * 3.6) + 2.0;
        });

        let tipH = 0;
        if (dayCard.tipNote) {
            doc.setFontSize(7.4);
            const tipLines = doc.splitTextToSize(`Curator Tip: ${dayCard.tipNote}`, contentW - 16);
            tipH = (tipLines.length * 3.3) + 4.5;
        }

        const contentAreaH = Math.max(timelineBodyH + 4, hasPhoto ? 31 : 0);
        const cardH = 8.8 + 3.5 + contentAreaH + tipH + 8.0 + 3.5;

        y = tools.ensureSpace(y, cardH, 'Day-Wise Experience Storybook (Continued)');

        const cardStartY = y;
        doc.setFillColor(...THEME.white);
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.3);
        doc.roundedRect(margin, cardStartY, contentW, cardH, 1.6, 1.6, 'FD');

        const hBarH = 8.8;
        doc.setFillColor(...THEME.ink);
        doc.roundedRect(margin, cardStartY, contentW, hBarH, 1.6, 1.6, 'F');
        doc.rect(margin, cardStartY + 5.0, contentW, hBarH - 5.0, 'F');

        doc.setFillColor(...THEME.gold);
        doc.rect(margin + 3.0, cardStartY + 2.0, 1.0, hBarH - 4.0, 'F');

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(8.4);
        doc.setTextColor(...THEME.white);
        const clippedHeader = doc.splitTextToSize(dayCard.headerText, contentW - 12)[0] || dayCard.headerText;
        doc.text(clippedHeader, margin + 6.5, cardStartY + 5.9);

        let innerY = cardStartY + hBarH + 4.5;

        if (dayCard.photoSplitBase64) {
            try {
                const photoX = margin + contentW - 48.0;
                const photoY = cardStartY + hBarH + 2.8;
                doc.setDrawColor(...THEME.border);
                doc.setLineWidth(0.25);
                doc.roundedRect(photoX - 0.5, photoY - 0.5, 45.0, 29.0, 1.2, 1.2, 'S');
                doc.addImage(dayCard.photoSplitBase64, 'JPEG', photoX, photoY, 44.0, 28.0, undefined, 'FAST');
            } catch { /* skip broken image */ }
        }

        const dotX = margin + 6.5;
        const nodePositions: number[] = [];
        let probeY = innerY;
        dayCard.timeline.forEach((entry) => {
            nodePositions.push(probeY - 0.8);
            doc.setFont(activeFont, 'normal');
            doc.setFontSize(8.2);
            const usableW = entry.time ? (textBlockW - 15) : textBlockW;
            probeY += (doc.splitTextToSize(entry.text, usableW).length * 3.6) + 2.0;
        });

        if (nodePositions.length > 1) {
            doc.setDrawColor(...THEME.border);
            doc.setLineWidth(0.35);
            doc.line(dotX, nodePositions[0], dotX, nodePositions[nodePositions.length - 1]);
        }

        dayCard.timeline.forEach((entry) => {
            doc.setFillColor(...THEME.gold);
            doc.circle(dotX, innerY - 0.8, 1.0, 'F');
            doc.setDrawColor(...THEME.white);
            doc.setLineWidth(0.25);
            doc.circle(dotX, innerY - 0.8, 1.0, 'S');

            if (entry.time) {
                doc.setFont(activeFont, 'bold');
                doc.setFontSize(7.6);
                doc.setTextColor(...THEME.goldDeep);
                doc.text(entry.time, margin + 10.5, innerY);

                doc.setFont(activeFont, 'normal');
                doc.setFontSize(8.2);
                doc.setTextColor(...THEME.inkMid);
                const wrapped = doc.splitTextToSize(entry.text, textBlockW - 15);
                doc.text(wrapped, margin + 27.0, innerY);
                innerY += (wrapped.length * 3.6) + 2.0;
            } else {
                doc.setFont(activeFont, 'normal');
                doc.setFontSize(8.2);
                doc.setTextColor(...THEME.inkMid);
                const wrapped = doc.splitTextToSize(entry.text, textBlockW);
                doc.text(wrapped, margin + 10.5, innerY);
                innerY += (wrapped.length * 3.6) + 2.0;
            }
        });

        if (dayCard.tipNote) {
            const tipY = Math.max(innerY + 1.0, cardStartY + cardH - 17.5);
            doc.setFillColor(...THEME.goldTint);
            doc.setDrawColor(...THEME.border);
            doc.setLineWidth(0.2);
            doc.setFont(activeFont, mediumStyle);
            doc.setFontSize(7.4);
            const tipWrapped = doc.splitTextToSize(`Curator Tip: ${dayCard.tipNote}`, contentW - 14);
            const tBoxH = (tipWrapped.length * 3.3) + 2.6;
            doc.roundedRect(margin + 4, tipY, contentW - 8, tBoxH, 0.9, 0.9, 'FD');
            doc.setTextColor(...THEME.goldDeep);
            doc.text(tipWrapped, margin + 6.5, tipY + 3.4);
        }

        const stayPillY = cardStartY + cardH - 8.5;
        doc.setFillColor(...(dayCard.isDepartureDay ? THEME.forestTint : THEME.ivory));
        doc.setDrawColor(...(dayCard.isDepartureDay ? THEME.forestBorder : THEME.borderSoft));
        doc.setLineWidth(0.25);
        doc.roundedRect(margin + 4, stayPillY, contentW - 8, 6.2, 1.0, 1.0, 'FD');

        if (dayCard.isDepartureDay) {
            drawCompassPin(doc, margin + 7.0, stayPillY + 2.9, THEME.forest);
        } else {
            drawBedIcon(doc, margin + 6.8, stayPillY + 3.0, THEME.goldDeep);
        }

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(...(dayCard.isDepartureDay ? THEME.forest : THEME.ink));
        doc.text(dayCard.stayText, margin + 12.2, stayPillY + 4.1);

        y = cardStartY + cardH + 4.2;
    });

    // Regional Signature Highlights
    y = tools.ensureSpace(y + 1.5, 34);
    doc.setFillColor(...THEME.ivory);
    doc.setDrawColor(...THEME.border);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, y, contentW, 29, 1.5, 1.5, 'FD');
    doc.setFillColor(...THEME.gold);
    doc.rect(margin + 3.0, y + 3.5, 1.0, 22, 'F');
    drawDiamondAccent(doc, margin + 8.0, y + 6.0, 0.9, THEME.gold);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...THEME.goldDeep);
    doc.text(`SIGNATURE EXPERIENCES ACROSS YOUR ${safeDays}-DAY JOURNEY`, margin + 11.0, y + 6.8);

    const hColW = (contentW - 18) / 3;
    regionalHighlights.forEach((hh, hhIdx) => {
        const hx = margin + 7.5 + (hhIdx * (hColW + 4));
        const hy = y + 12.0;
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(...THEME.ink);
        doc.text(hh.title, hx, hy);
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.3);
        doc.setTextColor(...THEME.inkMid);
        doc.text(doc.splitTextToSize(hh.note, hColW), hx, hy + 4.2);
    });

    y += 35.0;

    // Distance & Transit Matrix
    const travelGuideRows = transitMatrix.rows;
    const estTransitH = 22 + (travelGuideRows.length * 8.5) + 28;
    y = tools.ensureSpace(y, Math.min(estTransitH, 105));
    y = tools.drawSectionHeading('Local Travel Guide (Distance & Transit Matrix)', y, 'ROUTE & TIMING OVERVIEW');

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        theme: 'grid',
        pageBreak: 'avoid',
        head: [['Day', isPilgrimage ? 'Route / Sacred Circuit' : 'Route / Excursion Schedule', 'Approx. Distance', 'Estimated Travel Time']],
        body: travelGuideRows,
        styles: {
            fontSize: 7.5,
            font: activeFont,
            textColor: THEME.inkMid,
            cellPadding: 2.6,
            lineColor: THEME.borderSoft,
            lineWidth: 0.25,
            valign: 'middle',
        },
        headStyles: {
            fillColor: THEME.ink,
            textColor: THEME.white,
            font: activeFont,
            fontStyle: 'bold',
            fontSize: 7.6,
            cellPadding: 2.6,
            valign: 'middle',
        },
        columnStyles: {
            0: { cellWidth: 16, halign: 'center', font: activeFont, fontStyle: 'bold', textColor: THEME.ink },
            1: { cellWidth: 74 },
            2: { cellWidth: 30, halign: 'center' },
            3: { cellWidth: 'auto' },
        },
        didParseCell: (data) => {
            if (data.section === 'head' && (data.column.index === 0 || data.column.index === 2)) {
                data.cell.styles.halign = 'center';
            }
            if (data.section === 'body' && data.row.index === travelGuideRows.length - 1) {
                data.cell.styles.fillColor = THEME.goldTint;
                data.cell.styles.fontStyle = 'bold';
                data.cell.styles.textColor = THEME.ink;
            }
        },
    });
    y = (doc as any).lastAutoTable.finalY + 4.5;

    const protocolH = 27.5;
    y = tools.ensureSpace(y, protocolH);
    doc.setFillColor(...THEME.ivory);
    doc.setDrawColor(...THEME.border);
    doc.setLineWidth(0.25);
    doc.roundedRect(margin, y, contentW, protocolH, 1.4, 1.4, 'FD');
    doc.setFillColor(...THEME.gold);
    doc.rect(margin + 3.0, y + 3.0, 1.0, protocolH - 6.0, 'F');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.0);
    doc.setTextColor(...THEME.ink);
    doc.text(
        isPilgrimage ? 'CIRCUIT DRIVING PROTOCOL & TIMING BUFFERS' : 'CIRCUIT DRIVING PROTOCOL & RECOMMENDED TRAVEL BUFFERS',
        margin + 7.0,
        y + 6.0
    );
    driveTips.forEach((dt, dtIdx) => {
        const ty = y + 11.4 + (dtIdx * 5.2);
        doc.setFillColor(...THEME.gold);
        doc.circle(margin + 7.8, ty - 0.8, 0.7, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.ink);
        doc.text(dt.lead, margin + 10.2, ty);
        const leadW = doc.getTextWidth(dt.lead);
        doc.setFont(activeFont, 'normal');
        doc.setTextColor(...THEME.inkMid);
        doc.text(dt.text, margin + 11.6 + leadW, ty);
    });

    // =========================================================================
    // DELIVERABLES, REGIONAL TRAVEL ADVISORY & GUEST CARE
    // =========================================================================
    y = tools.startNewPage();
    const deliverablesHeading = isPilgrimage
        ? 'Package Deliverables & Sacred Destination Advisory'
        : isInternational
            ? 'Package Deliverables & International Travel Advisory'
            : 'Package Deliverables & Regional Travel Advisory';
    y = tools.drawSectionHeading(deliverablesHeading, y, 'INCLUSIONS & PRE-TRIP GUIDE');

    const colW = (contentW - 4) / 2;
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.6);
    const measureBullets = (list: string[]) => {
        let h = 0;
        const wrappedList = list.slice(0, 8).map((item) => {
            const lines = doc.splitTextToSize(item, colW - 12);
            h += (lines.length * 3.5) + 2.0;
            return lines;
        });
        return { wrappedList, totalH: h };
    };
    const incMeasured = measureBullets(activeInclusions);
    const excMeasured = measureBullets(activeExclusions);
    const incExcH = Math.max(incMeasured.totalH, excMeasured.totalH) + 13.5;

    doc.setFillColor(...THEME.forestTint);
    doc.setDrawColor(...THEME.forestBorder);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, y, colW, incExcH, 1.5, 1.5, 'FD');
    doc.setFillColor(...THEME.forest);
    doc.roundedRect(margin, y, colW, 8.0, 1.5, 1.5, 'F');
    doc.rect(margin, y + 4.5, colW, 3.5, 'F');
    drawCheckIcon(doc, margin + 4.2, y + 3.4, THEME.white);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.0);
    doc.setTextColor(...THEME.white);
    doc.text('BESPOKE PACKAGE INCLUSIONS', margin + 9.0, y + 5.3);

    let incY = y + 12.2;
    incMeasured.wrappedList.forEach((lines) => {
        drawCheckIcon(doc, margin + 3.8, incY - 1.6, THEME.forest);
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(...THEME.ink);
        doc.text(lines, margin + 8.5, incY);
        incY += (lines.length * 3.5) + 2.0;
    });

    const excX = margin + colW + 4;
    doc.setFillColor(...THEME.ivory);
    doc.setDrawColor(...THEME.border);
    doc.setLineWidth(0.3);
    doc.roundedRect(excX, y, colW, incExcH, 1.5, 1.5, 'FD');
    doc.setFillColor(...THEME.ink);
    doc.roundedRect(excX, y, colW, 8.0, 1.5, 1.5, 'F');
    doc.rect(excX, y + 4.5, colW, 3.5, 'F');
    drawCrossIcon(doc, excX + 4.2, y + 3.3, THEME.gold);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.0);
    doc.setTextColor(...THEME.white);
    doc.text('PACKAGE EXCLUSIONS', excX + 8.6, y + 5.3);

    let excY = y + 12.2;
    excMeasured.wrappedList.forEach((lines) => {
        drawCrossIcon(doc, excX + 4.0, excY - 1.5, THEME.inkMuted);
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(...THEME.inkMid);
        doc.text(lines, excX + 8.5, excY);
        excY += (lines.length * 3.5) + 2.0;
    });

    y += incExcH + 6.5;

    const advisoryHeading = isPilgrimage
        ? 'Sacred Destination Timings & Temple Decorum'
        : isInternational
            ? 'International Travel Essentials & Guest Advisory'
            : isKerala
                ? 'Kerala & South India Travel Essentials'
                : 'Regional Travel Essentials & Guest Advisory';
    y = tools.drawSectionHeading(advisoryHeading, y);

    const advW = (contentW - 4) / 2;
    const advH = 26.5;
    advisoryCards.forEach((card, idx) => {
        const row = Math.floor(idx / 2);
        const col = idx % 2;
        const ax = margin + (col * (advW + 4));
        const ay = y + (row * (advH + 3.5));

        doc.setFillColor(...THEME.ivory);
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.25);
        doc.roundedRect(ax, ay, advW, advH, 1.3, 1.3, 'FD');
        doc.setFillColor(...THEME.gold);
        doc.rect(ax + 2.8, ay + 3.2, 0.9, advH - 6.4, 'F');

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(...THEME.ink);
        doc.text(card.title, ax + 6.2, ay + 6.2);

        doc.setFont(activeFont, mediumStyle);
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.goldDeep);
        doc.text(card.sub, ax + 6.2, ay + 11.0);

        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.inkMid);
        doc.text(doc.splitTextToSize(card.note, advW - 9.5), ax + 6.2, ay + 15.8);
    });

    y += (2 * (advH + 3.5)) + 3.5;

    // 24x7 VIP Assurance
    const vipH = 27.0;
    y = tools.ensureSpace(y, vipH);
    doc.setFillColor(...THEME.white);
    doc.setDrawColor(...THEME.gold);
    doc.setLineWidth(0.35);
    doc.roundedRect(margin, y, contentW, vipH, 1.5, 1.5, 'FD');
    doc.setFillColor(...THEME.ink);
    doc.rect(margin + 3.0, y + 3.2, 1.1, vipH - 6.4, 'F');
    drawDiamondAccent(doc, margin + 8.0, y + 5.8, 0.9, THEME.gold);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...THEME.ink);
    doc.text('SHRAWELLO 24x7 ON-GROUND VIP ASSURANCE & SAFETY PROTOCOL', margin + 11.2, y + 6.6);

    const vipPoints = [
        { lead: 'Pre-Briefed Chauffeur:', text: 'Seasoned circuit driver assigned with route clearance and real-time trip coordination.' },
        { lead: 'Transparent Pricing Promise:', text: 'Zero hidden local charges — fuel, intercity permits, tolls, and driver stays covered.' },
        { lead: '24/7 Escalation Helpline:', text: `Round-the-clock guest support desk active throughout your journey (${brandPhone}).` },
    ];
    vipPoints.forEach((vp, vIdx) => {
        const vy = y + 11.8 + (vIdx * 5.0);
        doc.setFillColor(...THEME.gold);
        doc.circle(margin + 7.8, vy - 0.8, 0.7, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.ink);
        doc.text(vp.lead, margin + 10.2, vy);
        const lw = doc.getTextWidth(vp.lead);
        doc.setFont(activeFont, 'normal');
        doc.setTextColor(...THEME.inkMid);
        doc.text(vp.text, margin + 11.6 + lw, vy);
    });
    y += vipH + 5.5;

    const activeFaqs = faqs.slice(0, 3);
    if (activeFaqs.length > 0 && y + 32 <= SAFE_BOTTOM_Y) {
        y = tools.drawSectionHeading('Frequently Asked Questions', y);
        activeFaqs.forEach((fq) => {
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(7.8);
            const qLines = doc.splitTextToSize(`Q: ${cleanText(fq.q)}`, contentW - 6);
            doc.setFont(activeFont, 'normal');
            doc.setFontSize(7.5);
            const aLines = doc.splitTextToSize(cleanText(fq.a), contentW - 6);
            const blockH = (qLines.length * 3.5) + (aLines.length * 3.4) + 3.5;
            if (y + blockH > SAFE_BOTTOM_Y) return;
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(7.8);
            doc.setTextColor(...THEME.ink);
            doc.text(qLines, margin + 2, y);
            y += qLines.length * 3.5;
            doc.setFont(activeFont, 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(...THEME.inkMid);
            doc.text(aLines, margin + 2, y + 0.5);
            y += (aLines.length * 3.4) + 3.2;
        });
    } else if (y + 34 <= SAFE_BOTTOM_Y) {
        y = tools.drawSectionHeading('Quick Pre-Departure Packing Checklist', y);
        const checklist = [
            'Original Government Photo IDs (Aadhaar / Passport) & hotel confirmation vouchers',
            isKerala ? 'Light woollens for Munnar evenings + breathable cottons & umbrella for coast/backwaters' : 'Weather-appropriate layers, sunscreen, sunglasses & comfortable walking shoes',
            'Personal medications, power bank, camera charger & light daypack for sightseeing',
            'Preferred digital payment app / cash for monument tickets, boating & local shopping',
        ];
        doc.setFillColor(...THEME.ivory);
        doc.setDrawColor(...THEME.borderSoft);
        doc.setLineWidth(0.25);
        doc.roundedRect(margin, y, contentW, 26.5, 1.3, 1.3, 'FD');
        let ckY = y + 6.0;
        checklist.forEach((ck) => {
            drawCheckIcon(doc, margin + 4.5, ckY - 1.5, THEME.goldDeep);
            doc.setFont(activeFont, 'normal');
            doc.setFontSize(7.6);
            doc.setTextColor(...THEME.inkMid);
            doc.text(ck, margin + 9.5, ckY);
            ckY += 5.2;
        });
    }

    // =========================================================================
    // FINAL PAGE: COMMERCIALS, PAYMENT HUB, POLICIES & OFFICIAL AUTHORISATION
    // =========================================================================
    y = tools.startNewPage();
    y = tools.drawSectionHeading('Commercials, Payment Policies & Authorisation', y, 'INVESTMENT & BOOKING');

    const investH = 29;
    doc.setFillColor(...THEME.ink);
    doc.roundedRect(margin, y, contentW, investH, 1.6, 1.6, 'F');
    doc.setFillColor(...THEME.gold);
    doc.rect(margin + 3.0, y + 3.5, 1.1, investH - 7.0, 'F');
    drawDiamondAccent(doc, margin + 8.0, y + 6.0, 0.9, THEME.gold);

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...THEME.gold);
    doc.text('BESPOKE TOUR INVESTMENT PER GUEST', margin + 11.2, y + 6.8);

    const priceHeroStr = `${ctx.formatPdfMoney(perPaxAmount)}`;
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(16.5);
    doc.setTextColor(...THEME.white);
    doc.text(priceHeroStr, margin + 8.0, y + 15.2);

    const priceStrWidth = doc.getTextWidth(priceHeroStr);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...THEME.gold);
    doc.text(
        isTaxIncluded ? 'PER GUEST (INCL. TAXES & GST)' : `PER GUEST (LAND PACKAGE • +${gstRateLabel} APPLICABLE)`,
        margin + 8.0 + priceStrWidth + 4.5,
        y + 14.8
    );

    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(226, 232, 240);
    doc.text(
        `Total Package Investment: ${ctx.formatPdfMoney(finalPrice)} for ${safeGuests} Guests (${safeNights} Nights / ${safeDays} Days)`,
        margin + 8.0,
        y + 20.8
    );

    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(7.0);
    doc.setTextColor(203, 213, 225);
    const validityLabel = validUntilDate ? `Valid until ${cleanText(validUntilDate)}` : 'Quotation valid for 3 days from issue';
    doc.text(
        `Value Benchmark: ~${ctx.formatPdfMoney(perDayAmount)} / day per guest   •   ${validityLabel}   •   Subject to hotel availability`,
        margin + 8.0,
        y + 25.4
    );

    y += investH + 5.5;

    if (showOptionalUpgrades && optServices.length > 0) {
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(8.8);
        doc.setTextColor(...THEME.ink);
        doc.text('Curated Optional Concierge & Experience Upgrades', margin, y);
        y += 2.8;

        autoTable(doc, {
            startY: y,
            margin: { left: margin, right: margin },
            theme: 'grid',
            pageBreak: 'avoid',
            head: [['Curated Optional Experience / Service', 'Investment / Rate']],
            body: optServices,
            styles: {
                fontSize: 7.6,
                font: activeFont,
                textColor: THEME.inkMid,
                cellPadding: 2.3,
                lineColor: THEME.borderSoft,
                lineWidth: 0.25,
                valign: 'middle',
            },
            headStyles: {
                fillColor: THEME.ink,
                textColor: THEME.white,
                font: activeFont,
                fontStyle: 'bold',
                fontSize: 7.7,
                cellPadding: 2.3,
                valign: 'middle',
            },
            alternateRowStyles: { fillColor: THEME.ivory },
            columnStyles: {
                0: { cellWidth: 'auto', fontStyle: 'normal' },
                1: { cellWidth: 48, halign: 'center', font: activeFont, fontStyle: 'bold', textColor: THEME.goldDeep },
            },
            didParseCell: (data) => {
                if (data.section === 'head' && data.column.index === 1) {
                    data.cell.styles.halign = 'center';
                }
            },
        });
        y = (doc as any).lastAutoTable.finalY + 5.5;
    }

    const bankDetailsRaw = [
        { label: 'Bank Name:', value: bankName, accent: false },
        { label: 'Beneficiary:', value: bankAccountName, accent: false },
        { label: 'Account No:', value: bankAccountNumber, accent: true },
        { label: 'IFSC Code:', value: bankIfsc, accent: true },
        { label: 'UPI ID:', value: upiId, accent: true },
    ];
    const pBankMaxW = Math.max(70, contentW - 72);
    const pBankMeasured = bankDetailsRaw.map((bd) => {
        doc.setFont(activeFont, bd.accent ? 'bold' : mediumStyle);
        doc.setFontSize(7.4);
        const valLines = doc.splitTextToSize(bd.value, pBankMaxW);
        return { ...bd, valLines, rowH: (valLines.length * 3.5) + 1.2 };
    });
    const bankCardH = Math.max(35, pBankMeasured.reduce((acc, r) => acc + r.rowH, 12.2) + 2.5);
    y = tools.ensureSpace(y, bankCardH + 5.5);

    doc.setFillColor(...THEME.white);
    doc.setDrawColor(...THEME.border);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, y, contentW, bankCardH, 1.5, 1.5, 'FD');
    doc.setFillColor(...THEME.gold);
    doc.rect(margin + 3.0, y + 3.5, 1.0, bankCardH - 7.0, 'F');
    drawDiamondAccent(doc, margin + 8.0, y + 6.0, 0.9, THEME.gold);

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...THEME.ink);
    doc.text('Official Bank Transfer & UPI Payment Hub', margin + 11.2, y + 6.8);

    let pBankY = y + 12.2;
    pBankMeasured.forEach((bd) => {
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.inkMuted);
        doc.text(bd.label, margin + 7.5, pBankY);
        doc.setFont(activeFont, bd.accent ? 'bold' : mediumStyle);
        doc.setTextColor(...(bd.accent ? THEME.goldDeep : THEME.ink));
        doc.text(bd.valLines, margin + 35.5, pBankY);
        pBankY += bd.rowH;
    });

    if (bankQrBase64) {
        try {
            const qrSize = 23;
            const qrX = margin + contentW - qrSize - 6.0;
            const qrY = y + 3.5;
            doc.setFillColor(...THEME.ivory);
            doc.setDrawColor(...THEME.border);
            doc.setLineWidth(0.25);
            doc.roundedRect(qrX - 1.5, qrY - 0.8, qrSize + 3.0, qrSize + 5.8, 1.2, 1.2, 'FD');
            doc.addImage(bankQrBase64, 'JPEG', qrX, qrY, qrSize, qrSize, undefined, 'FAST');
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(6.4);
            doc.setTextColor(...THEME.inkMid);
            doc.text('Scan via any UPI App', qrX + (qrSize / 2), qrY + qrSize + 3.4, { align: 'center' });
        } catch { /* ignore qr errors */ }
    }

    y += bankCardH + 5.5;

    y = tools.ensureSpace(y, 40);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...THEME.ink);
    doc.text('Payment Schedule & Cancellation Policy', margin, y);
    y += 3.0;

    const pSchedCols = paymentSchedule.length === 1 ? 1 : paymentSchedule.length === 3 ? 3 : 2;
    const pSchedGap = 3;
    const schedW = (contentW - (pSchedGap * (pSchedCols - 1))) / pSchedCols;
    for (let i = 0; i < paymentSchedule.length; i += pSchedCols) {
        const rowItems = paymentSchedule.slice(i, i + pSchedCols);
        const measured = rowItems.map((pm) => {
            doc.setFont(activeFont, 'normal');
            doc.setFontSize(7.0);
            const lines = doc.splitTextToSize(pm.description, schedW - 7).slice(0, 3);
            return { pm, lines, h: Math.max(12.5, 8.8 + (lines.length * 3.3)) };
        });
        const rowH = Math.max(...measured.map((m) => m.h));
        measured.forEach((m, pIdx) => {
            const sx = margin + (pIdx * (schedW + pSchedGap));
            doc.setFillColor(...THEME.goldTint);
            doc.setDrawColor(...THEME.border);
            doc.setLineWidth(0.25);
            doc.roundedRect(sx, y, schedW, rowH, 1.2, 1.2, 'FD');
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(7.4);
            doc.setTextColor(...THEME.goldDeep);
            doc.text(m.pm.title, sx + 3.5, y + 5.0, { maxWidth: schedW - 7 });
            doc.setFont(activeFont, 'normal');
            doc.setFontSize(7.0);
            doc.setTextColor(...THEME.inkMid);
            doc.text(m.lines, sx + 3.5, y + 9.2);
        });
        y += rowH + 3.0;
    }

    const pToneMap = {
        emerald: THEME.forest,
        ocean: THEME.goldDeep,
        amber: THEME.amberDeep,
        rose: THEME.roseDeep,
    } as const;
    const pCancelCount = cancellationTiers.length;
    const pCancelGap = 2;
    const cancelW = (contentW - (pCancelGap * (pCancelCount - 1))) / pCancelCount;
    const cancelH = 17.5;
    cancellationTiers.forEach((ct, cIdx) => {
        const cx = margin + (cIdx * (cancelW + pCancelGap));
        const col = pToneMap[ct.tone] || THEME.goldDeep;
        doc.setFillColor(...THEME.ivory);
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.25);
        doc.roundedRect(cx, y, cancelW, cancelH, 1.2, 1.2, 'FD');
        doc.setFillColor(col[0], col[1], col[2]);
        doc.rect(cx + 3.0, y + 1.2, cancelW - 6.0, 0.7, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(6.9);
        doc.setTextColor(...THEME.inkMuted);
        doc.text(ct.windowLabel, cx + (cancelW / 2), y + 5.8, { align: 'center', maxWidth: cancelW - 4 });
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(col[0], col[1], col[2]);
        doc.text(ct.feeLabel, cx + (cancelW / 2), y + 10.6, { align: 'center', maxWidth: cancelW - 4 });
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(6.6);
        doc.setTextColor(...THEME.inkMid);
        doc.text(ct.subLabel || '', cx + (cancelW / 2), y + 14.6, { align: 'center', maxWidth: cancelW - 4 });
    });

    y += cancelH + 5.5;

    y = tools.ensureSpace(y, 26);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...THEME.ink);
    doc.text('Effortless 3-Step Booking Confirmation Journey', margin, y);
    y += 3.0;

    const stepGap = 4.0;
    const stepW = (contentW - (stepGap * 2)) / 3;
    const stepH = 18.0;
    [
        { num: '01', title: 'Advance Deposit', desc: 'Pay advance booking amount to lock hotel rooms & dedicated private fleet.' },
        { num: '02', title: 'Official Vouchers', desc: 'Hotel confirmation vouchers & final itinerary dispatched in 24 hrs.' },
        { num: '03', title: 'Chauffeur & Concierge', desc: 'Driver contact & 24/7 trip manager assigned 24 hrs prior to travel.' },
    ].forEach((st, sIdx) => {
        const sx = margin + (sIdx * (stepW + stepGap));
        doc.setFillColor(...THEME.ivory);
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.25);
        doc.roundedRect(sx, y, stepW, stepH, 1.3, 1.3, 'FD');
        doc.setFillColor(...THEME.gold);
        doc.rect(sx + 3.0, y + 1.2, stepW - 6.0, 0.55, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.goldDeep);
        doc.text(`STEP ${st.num}: ${st.title}`, sx + 3.5, y + 6.0);
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.0);
        doc.setTextColor(...THEME.inkMid);
        doc.text(doc.splitTextToSize(st.desc, stepW - 7), sx + 3.5, y + 10.6);
        if (sIdx < 2) {
            drawChevron(doc, sx + stepW + 1.2, y + (stepH / 2), THEME.goldDeep);
        }
    });

    y += stepH + 5.5;

    const signBoxW = (contentW - 4) / 2;
    const signBoxH = 29;
    y = tools.ensureSpace(y, signBoxH + 14);

    doc.setFillColor(...THEME.ivory);
    doc.setDrawColor(...THEME.border);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, y, signBoxW, signBoxH, 1.5, 1.5, 'FD');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.0);
    doc.setTextColor(...THEME.goldDeep);
    doc.text('PREPARED BY TRAVEL SPECIALIST', margin + 4.5, y + 5.5);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(10.0);
    doc.setTextColor(...THEME.ink);
    doc.text(specialistName, margin + 4.5, y + 11.8);
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(7.4);
    doc.setTextColor(...THEME.inkMid);
    doc.text(`${specialistRole}  •  ${brandName}`, margin + 4.5, y + 16.8, { maxWidth: signBoxW - 9 });
    doc.setFont(activeFont, 'normal');
    doc.text(`Direct: ${specialistPhone}  |  ${specialistEmail}`, margin + 4.5, y + 22.0, { maxWidth: signBoxW - 9 });
    doc.setTextColor(...THEME.inkMuted);
    doc.text(`Website: ${brandWebsite}`, margin + 4.5, y + 26.2);

    const clientSignX = margin + signBoxW + 4;
    doc.setFillColor(...THEME.ivory);
    doc.setDrawColor(...THEME.border);
    doc.roundedRect(clientSignX, y, signBoxW, signBoxH, 1.5, 1.5, 'FD');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.0);
    doc.setTextColor(...THEME.ink);
    doc.text('CLIENT ACCEPTANCE & CONFIRMATION', clientSignX + 4.5, y + 5.5);
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(7.6);
    doc.setTextColor(...THEME.inkMid);
    doc.text(`Guest Name: ${clientGreetingName}`, clientSignX + 4.5, y + 11.8);
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.4);
    doc.text('Authorized Signature:', clientSignX + 4.5, y + 18.8);
    doc.setDrawColor(...THEME.inkMuted);
    doc.setLineWidth(0.3);
    doc.line(clientSignX + 36.5, y + 19.2, clientSignX + signBoxW - 5.0, y + 19.2);
    doc.text('Date of Acceptance:', clientSignX + 4.5, y + 25.2);
    doc.line(clientSignX + 36.5, y + 25.6, clientSignX + signBoxW - 5.0, y + 25.6);

    y += signBoxH + 5.5;

    if (y + 14 <= SAFE_BOTTOM_Y) {
        doc.setFillColor(...THEME.ink);
        doc.roundedRect(margin, y, contentW, 12.5, 1.4, 1.4, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(...THEME.gold);
        doc.text('WE LOOK FORWARD TO WELCOMING YOU ON THIS JOURNEY', pageW / 2, y + 5.2, { align: 'center' });
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.0);
        doc.setTextColor(226, 232, 240);
        doc.text(`To confirm or customize this itinerary, reply directly to ${specialistEmail} or call ${specialistPhone}`, pageW / 2, y + 9.5, { align: 'center' });
    }

    tools.finalizePageNumbers();
    savePreparedItineraryPdf(ctx);
}
