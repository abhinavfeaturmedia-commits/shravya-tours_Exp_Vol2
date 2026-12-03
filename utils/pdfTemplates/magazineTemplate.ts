import autoTable from 'jspdf-autotable';
import {
    MAGAZINE_THEME as THEME,
    PreparedItineraryContext,
    cleanText,
    createTemplatePageTools,
    drawBedIcon,
    drawCheckIcon,
    drawCompassPin,
    drawCrossIcon,
    savePreparedItineraryPdf,
} from '../itineraryPdfShared';

export function renderMagazineTemplate(ctx: PreparedItineraryContext): void {
    const {
        doc,
        pageW,
        margin,
        contentW,
        CONTENT_TOP_Y,
        SAFE_BOTTOM_Y,
        activeFont,
        mediumStyle,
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
        coverWideBase64,
        coverPhotoBase64,
        bankQrBase64,
        cleanCircuitNames,
        routeString,
        displayTitle,
        safeNights,
        safeDays,
        safeGuests,
        roomsCount,
        roomSharing,
        mealPlanCode,
        mealPlanDisplayName,
        perPaxAmount,
        perDayAmount,
        finalPrice,
        isTaxIncluded,
        gstRateLabel,
        validUntilDate,
        isInternational,
        isPilgrimage,
        isKashiCircuit,
        primaryFleetTitle,
        fullFleetCircuit,
        hotelRows,
        preparedDays,
        transitMatrix,
        activeInclusions,
        activeExclusions,
        regionalHighlights,
        advisoryCards,
        optServices,
        showOptionalUpgrades,
        paymentSchedule,
        cancellationTiers,
        faqs,
    } = ctx;

    const tools = createTemplatePageTools(ctx, {
        primary: THEME.ocean,
        accent: THEME.sunset,
        accentText: THEME.sunsetDeep,
        border: THEME.border,
        inkMid: THEME.inkMid,
        inkMuted: THEME.inkMuted,
        headerSubtitle: 'WANDERLUST TRAVEL MAGAZINE & CURATED ESCAPES',
        rightBadgeTitle: 'SHRAWELLO SIGNATURE EDITION',
        useCompactContinuationHeader: true,
    });

    const heroPhoto = coverWideBase64 || coverPhotoBase64;

    // =========================================================================
    // PAGE 1: FULL-BLEED EDITORIAL MAGAZINE COVER
    // =========================================================================
    tools.drawPageDecorations();
    let y = CONTENT_TOP_Y - 1.5;

    // 1. Wide Scenic Photo Frame (182 x 102mm) or Bespoke Architectural Artwork
    const photoH = 102;
    doc.setFillColor(...THEME.oceanDark);
    doc.roundedRect(margin, y, contentW, photoH, 2.2, 2.2, 'F');

    if (heroPhoto) {
        try {
            doc.addImage(heroPhoto, 'JPEG', margin + 0.8, y + 0.8, contentW - 1.6, photoH - 1.6, undefined, 'FAST');
            // Subtle bottom dusk scrim for crisp card contrast
            doc.setFillColor(12, 36, 52);
            doc.rect(margin + 0.8, y + photoH - 22, contentW - 1.6, 21.2, 'F');
        } catch { /* fallback decorative backdrop below */ }
    } else {
        // Editorial Twilight Horizon & Architectural Vector Art (when no curated photo is uploaded)
        doc.setFillColor(15, 58, 86);
        doc.roundedRect(margin, y, contentW, photoH, 2.2, 2.2, 'F');
        // Horizon sky glow band
        doc.setFillColor(24, 82, 114);
        doc.rect(margin, y + 40, contentW, photoH - 40, 'F');
        doc.setFillColor(176, 86, 40);
        doc.rect(margin, y + 66, contentW, 14, 'F');
        doc.setFillColor(14, 42, 64);
        doc.rect(margin, y + 79, contentW, photoH - 79, 'F');

        // Sun / Moon Halo at right
        const sunX = margin + contentW - 34;
        const sunY = y + 36;
        doc.setFillColor(46, 108, 140);
        doc.circle(sunX, sunY, 22, 'F');
        doc.setFillColor(214, 134, 62);
        doc.circle(sunX, sunY, 13.5, 'F');
        doc.setFillColor(245, 206, 138);
        doc.circle(sunX, sunY, 8.5, 'F');

        if (isPilgrimage || isKashiCircuit) {
            // Stylized Temple Shikhara & Ghat Silhouettes
            doc.setFillColor(10, 32, 50);
            const ghatX = margin + contentW - 74;
            const baseGhatY = y + 79;
            doc.rect(ghatX, baseGhatY - 11, 56, 11, 'F');
            doc.triangle(ghatX + 12, baseGhatY - 11, ghatX + 22, baseGhatY - 36, ghatX + 32, baseGhatY - 11, 'F');
            doc.triangle(ghatX + 35, baseGhatY - 11, ghatX + 43, baseGhatY - 28, ghatX + 51, baseGhatY - 11, 'F');
            doc.circle(ghatX + 4, baseGhatY - 13, 5, 'F');
        } else {
            // Layered Mountain Peaks Silhouette
            doc.setFillColor(16, 48, 72);
            doc.triangle(margin + 72, y + 79, margin + 114, y + 44, margin + 156, y + 79, 'F');
            doc.setFillColor(11, 36, 56);
            doc.triangle(margin + 106, y + 79, margin + 144, y + 50, margin + 180, y + 79, 'F');
        }

        // Gentle water / ghat light reflections
        doc.setDrawColor(235, 190, 128);
        doc.setLineWidth(0.35);
        doc.line(sunX - 18, y + 83, sunX + 14, y + 83);
        doc.line(sunX - 11, y + 86.5, sunX + 9, y + 86.5);

        // Editorial Route Typographic Focal Point on Left
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.6);
        doc.setTextColor(...THEME.goldSoft);
        doc.text(`${safeNights} NIGHTS / ${safeDays} DAYS  •  CURATED EXPEDITION`, margin + 8, y + 36);

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(14.0);
        doc.setTextColor(...THEME.white);
        const routeHeroLines = doc.splitTextToSize(cleanCircuitNames.join('  •  ') || routeString, contentW - 86).slice(0, 2);
        doc.text(routeHeroLines, margin + 8, y + 44.5);
    }

    // Floating Terracotta Top-Left Edition Pill (dynamic width)
    const magTag = isPilgrimage ? 'SACRED HERITAGE EDITION' : isInternational ? 'GLOBAL EXPEDITION' : 'CURATED HOLIDAY EDITION';
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.0);
    const tagW = Math.max(46, doc.getTextWidth(magTag) + 12);
    doc.setFillColor(...THEME.sunsetDeep);
    doc.roundedRect(margin + 6, y + 6, tagW, 7.0, 1.2, 1.2, 'F');
    doc.setTextColor(...THEME.white);
    doc.text(magTag, margin + 6 + (tagW / 2), y + 10.6, { align: 'center' });

    // 2. Overlapping White Editorial Masthead Card
    const mastheadY = y + photoH - 20;
    const mastheadX = margin + 6;
    const mastheadW = contentW - 12;

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(16.8);
    const titleLines = doc.splitTextToSize(displayTitle, mastheadW - 16).slice(0, 2);
    const mastheadH = 29 + (titleLines.length * 6.5);

    doc.setFillColor(...THEME.white);
    doc.setDrawColor(...THEME.border);
    doc.setLineWidth(0.35);
    doc.roundedRect(mastheadX, mastheadY, mastheadW, mastheadH, 2.0, 2.0, 'FD');

    // Terracotta accent stripe along top of masthead
    doc.setFillColor(...THEME.sunset);
    doc.rect(mastheadX + 8, mastheadY + 1.5, 28, 0.9, 'F');

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...THEME.sunsetDeep);
    doc.text(
        `PREPARED EXCLUSIVELY FOR ${clientGreetingName.toUpperCase()}`,
        mastheadX + 8,
        mastheadY + 7.6
    );
    if (validUntilDate) {
        doc.setFont(activeFont, mediumStyle);
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.inkMuted);
        doc.text(`Valid Until ${cleanText(validUntilDate)}`, mastheadX + mastheadW - 8, mastheadY + 7.6, { align: 'right' });
    }

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(16.8);
    doc.setTextColor(...THEME.oceanDark);
    doc.text(titleLines, mastheadX + 8, mastheadY + 15.6);

    const subRouteY = mastheadY + 15.6 + (titleLines.length * 6.5);
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(8.8);
    doc.setTextColor(...THEME.ocean);
    doc.text(cleanCircuitNames.join('   •   ') || routeString, mastheadX + 8, subRouteY, { maxWidth: mastheadW - 16 });

    doc.setFont(activeFont, 'normal');
    doc.setFontSize(8.1);
    doc.setTextColor(...THEME.inkMid);
    const introCopy = `A bespoke ${safeNights}-night, ${safeDays}-day visual journey crafted by ${brandName}. Explore handpicked stays, scenic transitions, and memorable local experiences inside.`;
    doc.text(doc.splitTextToSize(introCopy, mastheadW - 16), mastheadX + 8, subRouteY + 5.8);

    y = mastheadY + mastheadH + 7.5;

    // 3. Magazine "Inside This Issue" 3-Column Feature Teasers (Harmonized Linen Palette)
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...THEME.ocean);
    doc.text('JOURNEY MOOD & SIGNATURE HIGHLIGHTS', margin, y);
    y += 3.5;

    const featW = (contentW - 8) / 3;
    const featH = 37;
    regionalHighlights.forEach((rh, idx) => {
        const fx = margin + (idx * (featW + 4));
        doc.setFillColor(...THEME.oceanTint);
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.28);
        doc.roundedRect(fx, y, featW, featH, 1.8, 1.8, 'FD');

        // Subtle terracotta top accent stripe on every card for cohesive rhythm
        doc.setFillColor(...THEME.sunset);
        doc.rect(fx + 3.5, y + 1.2, 16, 0.8, 'F');

        // Editorial number pill
        doc.setFillColor(...THEME.oceanDark);
        doc.roundedRect(fx + 4, y + 4.2, 9, 5.2, 1.0, 1.0, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.white);
        doc.text(`0${idx + 1}`, fx + 8.5, y + 7.9, { align: 'center' });

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(9.0);
        doc.setTextColor(...THEME.oceanDark);
        const hTitle = doc.splitTextToSize(rh.title, featW - 8);
        doc.text(hTitle, fx + 4, y + 14.5);

        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(...THEME.inkMid);
        doc.text(doc.splitTextToSize(rh.note, featW - 8), fx + 4, y + 14.5 + (hTitle.length * 4.0) + 1.8);
    });

    y += featH + 6.5;

    // 4. Clean At-a-Glance Cover Snapshot Strip
    const snapH = 26.5;
    doc.setFillColor(...THEME.oceanDark);
    doc.roundedRect(margin, y, contentW, snapH, 2.0, 2.0, 'F');

    const snapCols = [
        { k: 'DURATION', v: `${safeNights} Nights / ${safeDays} Days`, s: `${roomsCount} Deluxe ${roomsCount === 1 ? 'Room' : 'Rooms'}` },
        { k: 'TRAVELERS', v: `${safeGuests} Guests`, s: `${roomSharing} Sharing` },
        { k: 'MEAL PLAN', v: mealPlanCode, s: `${mealPlanDisplayName}` },
        { k: 'PER GUEST PRICE', v: `${ctx.formatPdfMoney(perPaxAmount)}`, s: isTaxIncluded ? 'Incl. Taxes & GST' : `+ ${gstRateLabel}` },
    ];
    const sColW = contentW / 4;
    snapCols.forEach((sc, idx) => {
        const sx = margin + (idx * sColW);
        if (idx > 0 && idx < 3) {
            doc.setDrawColor(40, 88, 118);
            doc.setLineWidth(0.25);
            doc.line(sx, y + 4.5, sx, y + snapH - 4.5);
        }
        if (idx === 3) {
            doc.setFillColor(...THEME.goldSoft);
            doc.roundedRect(sx + 2, y + 2, sColW - 4, snapH - 4, 1.4, 1.4, 'F');
        }
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.0);
        doc.setTextColor(...(idx === 3 ? THEME.sunsetDeep : THEME.goldSoft));
        doc.text(sc.k, sx + 5.2, y + 7.6);

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(11.0);
        doc.setTextColor(...(idx === 3 ? THEME.oceanDark : THEME.white));
        doc.text(sc.v, sx + 5.2, y + 14.8);

        doc.setFont(activeFont, idx === 3 ? mediumStyle : 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...(idx === 3 ? THEME.inkMid : ([220, 234, 244] as [number, number, number])));
        doc.text(sc.s, sx + 5.2, y + 21.0, { maxWidth: sColW - 9 });
    });

    y += snapH + 5.5;

    // 5. Included Mobility & Route Summary Card (Balances Page 1 Cleanly)
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.6);
    const routeSummaryLines = doc.splitTextToSize(
        `${fullFleetCircuit || routeString}   •   Tolls, Highway Parking, Fuel & Chauffeur Allowance Included`,
        contentW - 14
    );
    const mobilityCoverH = Math.max(18.5, 11.5 + (routeSummaryLines.length * 3.8));
    doc.setFillColor(...THEME.oceanTint);
    doc.setDrawColor(...THEME.border);
    doc.setLineWidth(0.28);
    doc.roundedRect(margin, y, contentW, mobilityCoverH, 1.6, 1.6, 'FD');

    doc.setFillColor(...THEME.sunset);
    doc.rect(margin + 3.2, y + 3.2, 1.1, mobilityCoverH - 6.4, 'F');

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...THEME.sunsetDeep);
    doc.text('INCLUDED PRIVATE MOBILITY & ROUTE CIRCUIT', margin + 7.5, y + 6.4);

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(9.4);
    doc.setTextColor(...THEME.oceanDark);
    doc.text(primaryFleetTitle, margin + 7.5, y + 11.4, { maxWidth: contentW - 14 });

    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...THEME.inkMid);
    doc.text(routeSummaryLines, margin + 7.5, y + 16.0);

    // =========================================================================
    // PAGES 2-3: EDITORIAL DAY SPREADS WITH ALIGNED TIMELINE GRID
    // =========================================================================
    y = tools.startNewPage();
    y = tools.drawSectionHeading('Your Day-by-Day Travel Story', y, 'EDITORIAL ITINERARY SPREADS');

    preparedDays.forEach((dayCard) => {
        const dayPhoto = dayCard.photoWideBase64 || dayCard.photoSplitBase64;
        const hasPhoto = Boolean(dayPhoto);
        const leftNumColW = 19;
        const rightPhotoColW = hasPhoto ? 60 : 0;
        const storyColW = contentW - leftNumColW - rightPhotoColW - (hasPhoto ? 6 : 2);
        const hasAnyTime = dayCard.timeline.some((e) => Boolean(e.time));
        const timeColW = hasAnyTime ? 15.5 : 0;
        const textStartOffset = hasAnyTime ? timeColW + 4.5 : 4.5;
        const textColW = Math.max(40, storyColW - textStartOffset - 1.5);

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(10.0);
        const headlineLines = doc.splitTextToSize(dayCard.shortTitle, storyColW);

        doc.setFont(activeFont, 'normal');
        doc.setFontSize(8.2);
        let storyBodyH = 0;
        dayCard.timeline.forEach((entry) => {
            const wrapped = doc.splitTextToSize(entry.text, textColW);
            storyBodyH += (wrapped.length * 3.6) + 1.4;
        });

        let tipH = 0;
        if (dayCard.tipNote) {
            doc.setFontSize(7.6);
            tipH = (doc.splitTextToSize(`Insider Note: ${dayCard.tipNote}`, storyColW - 6).length * 3.4) + 5.0;
        }

        const photoBlockH = hasPhoto ? 43 : 0;
        const leftColH = (headlineLines.length * 4.4) + 3.2 + storyBodyH + tipH + 9.5;
        const spreadH = Math.max(leftColH, photoBlockH) + 3.5;

        y = tools.ensureSpace(y, spreadH, 'Your Day-by-Day Travel Story (Continued)');

        const sy = y;
        const badgeCenterX = margin + ((leftNumColW - 2) / 2);

        // Left Big Soft-Tint Numeral Pill
        doc.setFillColor(...THEME.oceanTint);
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.25);
        doc.roundedRect(margin, sy, leftNumColW - 2, 21, 1.5, 1.5, 'FD');

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(16.5);
        doc.setTextColor(...THEME.ocean);
        doc.text(String(dayCard.day).padStart(2, '0'), badgeCenterX, sy + 11.0, { align: 'center' });

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(...THEME.sunsetDeep);
        doc.text(dayCard.dateLabel.toUpperCase(), badgeCenterX, sy + 17.5, { align: 'center', maxWidth: leftNumColW - 4 });

        // Story Column
        const sx = margin + leftNumColW + 2;
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(10.0);
        doc.setTextColor(...THEME.oceanDark);
        doc.text(headlineLines, sx, sy + 4.2);

        let curStoryY = sy + 4.2 + (headlineLines.length * 4.4) + 2.2;
        dayCard.timeline.forEach((entry) => {
            doc.setFillColor(...THEME.sunset);
            doc.circle(sx + 1.2, curStoryY - 0.9, 0.75, 'F');

            if (entry.time) {
                doc.setFont(activeFont, 'bold');
                doc.setFontSize(7.6);
                doc.setTextColor(...THEME.sunsetDeep);
                doc.text(entry.time, sx + 3.6, curStoryY, { maxWidth: timeColW - 1.5 });
            }

            doc.setFont(activeFont, 'normal');
            doc.setFontSize(8.2);
            doc.setTextColor(...THEME.inkMid);
            const lines = doc.splitTextToSize(entry.text, textColW);
            doc.text(lines, sx + textStartOffset, curStoryY);
            curStoryY += (lines.length * 3.6) + 1.4;
        });

        if (dayCard.tipNote) {
            const tipLines = doc.splitTextToSize(`Insider Note: ${dayCard.tipNote}`, storyColW - 6);
            const tbH = (tipLines.length * 3.4) + 3.2;
            doc.setFillColor(...THEME.sunsetTint);
            doc.roundedRect(sx, curStoryY, storyColW, tbH, 1.0, 1.0, 'F');
            doc.setFont(activeFont, mediumStyle);
            doc.setFontSize(7.5);
            doc.setTextColor(...THEME.sunsetDeep);
            doc.text(tipLines, sx + 3, curStoryY + 3.6);
            curStoryY += tbH + 2.2;
        }

        // Right Framed Feature Photo (58 x 39mm)
        if (dayPhoto) {
            try {
                const px = margin + contentW - 58;
                doc.setFillColor(...THEME.oceanTint);
                doc.setDrawColor(...THEME.border);
                doc.setLineWidth(0.3);
                doc.roundedRect(px - 0.6, sy, 58.6, 39.6, 1.8, 1.8, 'FD');
                doc.addImage(dayPhoto, 'JPEG', px, sy + 0.6, 57.4, 38.4, undefined, 'FAST');
            } catch { /* skip broken image */ }
        }

        // Bottom Stay / Departure Badge
        const pillY = Math.max(curStoryY + 0.5, sy + (hasPhoto ? 41.5 : 0));

        // Vertical timeline connector rail anchoring badge to stay pill
        if (pillY + 3.2 > sy + 22) {
            doc.setDrawColor(...THEME.border);
            doc.setLineWidth(0.35);
            doc.line(badgeCenterX, sy + 21.8, badgeCenterX, pillY + 3.2);
            doc.line(badgeCenterX, pillY + 3.2, sx - 1.2, pillY + 3.2);
            doc.setFillColor(...THEME.sunset);
            doc.circle(badgeCenterX, pillY + 3.2, 0.9, 'F');
        }

        doc.setFillColor(...(dayCard.isDepartureDay ? THEME.forestTint : THEME.oceanTint));
        doc.roundedRect(sx, pillY, storyColW + (hasPhoto ? rightPhotoColW + 4 : 0), 6.4, 1.0, 1.0, 'F');
        if (dayCard.isDepartureDay) {
            drawCompassPin(doc, sx + 3.0, pillY + 3.1, THEME.forest);
        } else {
            drawBedIcon(doc, sx + 2.8, pillY + 3.1, THEME.ocean);
        }
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.6);
        doc.setTextColor(...(dayCard.isDepartureDay ? THEME.forest : THEME.oceanDark));
        doc.text(dayCard.stayText, sx + 8.5, pillY + 4.3);

        const nextY = Math.max(pillY + 8.5, sy + spreadH - 1.5);
        doc.setDrawColor(...THEME.borderSoft);
        doc.setLineWidth(0.25);
        doc.line(margin, nextY, pageW - margin, nextY);
        y = nextY + 3.5;
    });

    // =========================================================================
    // HANDPICKED STAYS SHOWCASE, TRANSIT & ESSENTIALS
    // =========================================================================
    y = tools.ensureSpace(y + 2.0, 62);
    y = tools.drawSectionHeading('Handpicked Stays & Journey Logistics', y, 'ACCOMMODATION & TRANSIT');

    // Adaptive Boutique Stays Grid (3 cols when count is 3 or 6+, 2 cols otherwise, 1 col if single stay)
    const hCols = hotelRows.length === 1 ? 1 : (hotelRows.length % 3 === 0 || hotelRows.length >= 5) ? 3 : 2;
    const hGap = 4;
    const hCardW = (contentW - (hGap * (hCols - 1))) / hCols;
    const hCardH = hCols === 3 ? 28.0 : 24.5;
    let curRowIdx = 0;

    for (let hIdx = 0; hIdx < hotelRows.length; hIdx++) {
        const hr = hotelRows[hIdx];
        const col = hIdx % hCols;
        if (col === 0) {
            const nextRowY = tools.ensureSpace(y, hCardH + 3.5, 'Handpicked Stays (Continued)');
            if (nextRowY !== y) {
                y = nextRowY;
                curRowIdx = 0;
            }
        }
        const hx = margin + (col * (hCardW + hGap));
        const hy = y + (curRowIdx * (hCardH + 3.5));

        doc.setFillColor(...THEME.oceanTint);
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.28);
        doc.roundedRect(hx, hy, hCardW, hCardH, 1.4, 1.4, 'FD');

        // Dynamic Nights Pill on Right
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(6.8);
        const nightsLabel = hr[1];
        const nightsPillW = Math.max(15, doc.getTextWidth(nightsLabel) + 6.5);
        doc.setFillColor(...THEME.sunsetDeep);
        doc.roundedRect(hx + hCardW - nightsPillW - 3.0, hy + 3.0, nightsPillW, 5.2, 0.9, 0.9, 'F');
        doc.setTextColor(...THEME.white);
        doc.text(nightsLabel, hx + hCardW - 3.0 - (nightsPillW / 2), hy + 6.5, { align: 'center' });

        // Dynamic City Badge Fitting Exact Word Width
        const cityLabel = hr[0].replace(/\s*\([^)]*\)/g, '').toUpperCase();
        const maxCityPillW = Math.max(16, hCardW - nightsPillW - 9.0);
        const cityPillW = Math.min(maxCityPillW, Math.max(18, doc.getTextWidth(cityLabel) + 6.5));
        doc.setFillColor(...THEME.oceanDark);
        doc.roundedRect(hx + 3.0, hy + 3.0, cityPillW, 5.2, 0.9, 0.9, 'F');
        doc.setTextColor(...THEME.white);
        doc.text(cityLabel, hx + 3.0 + (cityPillW / 2), hy + 6.5, { align: 'center', maxWidth: cityPillW - 3 });

        // Hotel Name & Room/Meal Details
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(hCols === 3 ? 8.0 : 8.4);
        doc.setTextColor(...THEME.oceanDark);
        const hLines = doc.splitTextToSize(hr[2], hCardW - 6.5).slice(0, 2);
        doc.text(hLines, hx + 3.0, hy + 12.6);

        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.1);
        doc.setTextColor(...THEME.inkMid);
        const roomMetaText = `${hr[3]}  •  ${mealPlanDisplayName}`;
        const roomMetaLines = doc.splitTextToSize(roomMetaText, hCardW - 6.5).slice(0, 2);
        doc.text(roomMetaLines, hx + 3.0, hy + hCardH - (roomMetaLines.length > 1 ? 5.8 : 3.2));

        if (col === hCols - 1 || hIdx === hotelRows.length - 1) {
            curRowIdx++;
        }
    }

    y += (curRowIdx * (hCardH + 3.5)) + 2.5;

    // Private Mobility Banner (Harmonized Linen + Terracotta Spine)
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.8);
    const fleetInfoLines = doc.splitTextToSize(
        `${primaryFleetTitle}  •  ${fullFleetCircuit} (Tolls, Fuel, Parking & Driver Included)`,
        contentW - 12
    );
    const fleetBoxH = Math.max(15.5, (fleetInfoLines.length * 3.8) + 9.5);
    y = tools.ensureSpace(y, fleetBoxH + 4);
    doc.setFillColor(...THEME.oceanTint);
    doc.setDrawColor(...THEME.border);
    doc.setLineWidth(0.28);
    doc.roundedRect(margin, y, contentW, fleetBoxH, 1.4, 1.4, 'FD');
    doc.setFillColor(...THEME.sunset);
    doc.rect(margin + 3.0, y + 3.0, 1.0, fleetBoxH - 6.0, 'F');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...THEME.sunsetDeep);
    doc.text(`PRIVATE CHAUFFEUR FLEET (${safeDays} DAYS):`, margin + 6.5, y + 5.6);
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...THEME.ink);
    doc.text(fleetInfoLines, margin + 6.5, y + 10.6);
    y += fleetBoxH + 5.5;

    // Route & Distance Matrix Table (Ocean Blue Header)
    const estTransitH = 22 + (transitMatrix.rows.length * 8.2);
    y = tools.ensureSpace(y, Math.min(estTransitH, 95));
    y = tools.drawSectionHeading('Route Distance & Travel Time Guide', y);

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        theme: 'grid',
        pageBreak: 'avoid',
        head: [['Day', 'Route / Excursion Schedule', 'Distance', 'Estimated Drive & Sightseeing']],
        body: transitMatrix.rows,
        styles: {
            fontSize: 7.5,
            font: activeFont,
            textColor: THEME.inkMid,
            cellPadding: 2.4,
            lineColor: THEME.borderSoft,
            lineWidth: 0.25,
            valign: 'middle',
        },
        headStyles: {
            fillColor: THEME.oceanDark,
            textColor: THEME.white,
            font: activeFont,
            fontStyle: 'bold',
            fontSize: 7.6,
            cellPadding: 2.5,
            valign: 'middle',
        },
        columnStyles: {
            0: { cellWidth: 15, halign: 'center', font: activeFont, fontStyle: 'bold', textColor: THEME.oceanDark },
            1: { cellWidth: 74 },
            2: { cellWidth: 28, halign: 'center' },
            3: { cellWidth: 'auto' },
        },
        didParseCell: (data) => {
            if (data.section === 'head' && (data.column.index === 0 || data.column.index === 2)) {
                data.cell.styles.halign = 'center';
            }
            if (data.section === 'body' && data.row.index === transitMatrix.rows.length - 1) {
                data.cell.styles.fillColor = THEME.goldSoft;
                data.cell.styles.fontStyle = 'bold';
                data.cell.styles.textColor = THEME.oceanDark;
            }
        },
    });
    y = (doc as any).lastAutoTable.finalY + 5.5;

    // =========================================================================
    // DELIVERABLES, TRAVEL ESSENTIALS & PLANNING NOTES
    // =========================================================================
    const colW = (contentW - 4) / 2;
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.6);
    const measureBullets = (list: string[]) => {
        let h = 0;
        const wrappedList = list.slice(0, 8).map((item) => {
            const lines = doc.splitTextToSize(item, colW - 11.5);
            h += (lines.length * 3.5) + 1.9;
            return lines;
        });
        return { wrappedList, totalH: h };
    };
    const incM = measureBullets(activeInclusions);
    const excM = measureBullets(activeExclusions);
    const incExcH = Math.max(incM.totalH, excM.totalH) + 13.0;

    y = tools.ensureSpace(y, incExcH + 6, 'Deliverables & Travel Essentials');

    // Included Card (Forest Green Accent)
    doc.setFillColor(...THEME.forestTint);
    doc.setDrawColor(...THEME.forestBorder);
    doc.roundedRect(margin, y, colW, incExcH, 1.5, 1.5, 'FD');
    doc.setFillColor(...THEME.forest);
    doc.roundedRect(margin, y, colW, 7.6, 1.5, 1.5, 'F');
    doc.rect(margin, y + 4.5, colW, 3.1, 'F');
    drawCheckIcon(doc, margin + 4.0, y + 3.8, THEME.white);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.0);
    doc.setTextColor(...THEME.white);
    doc.text("WHAT'S INCLUDED", margin + 8.6, y + 5.2);

    let iy = y + 11.6;
    incM.wrappedList.forEach((lines) => {
        drawCheckIcon(doc, margin + 3.6, iy - 1.0, THEME.forest);
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(...THEME.ink);
        doc.text(lines, margin + 8.2, iy);
        iy += (lines.length * 3.5) + 1.9;
    });

    // Excluded Card (Warm Rose-Slate Accent)
    const exX = margin + colW + 4;
    doc.setFillColor(...THEME.roseTint);
    doc.setDrawColor(...THEME.roseBorder);
    doc.roundedRect(exX, y, colW, incExcH, 1.5, 1.5, 'FD');
    doc.setFillColor(...THEME.roseDeep);
    doc.roundedRect(exX, y, colW, 7.6, 1.5, 1.5, 'F');
    doc.rect(exX, y + 4.5, colW, 3.1, 'F');
    drawCrossIcon(doc, exX + 4.0, y + 3.8, THEME.white);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.0);
    doc.setTextColor(...THEME.white);
    doc.text("WHAT'S EXCLUDED", exX + 8.6, y + 5.2);

    let ey = y + 11.6;
    excM.wrappedList.forEach((lines) => {
        drawCrossIcon(doc, exX + 3.9, ey - 1.0, THEME.roseDeep);
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(...THEME.inkMid);
        doc.text(lines, exX + 8.2, ey);
        ey += (lines.length * 3.5) + 1.9;
    });
    y += incExcH + 5.5;

    // Destination-Aware Travel Essentials & Local Advisories (Dynamic Height)
    const tipColW = (contentW - 15) / 2;
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.4);
    const measuredAdvisories = advisoryCards.slice(0, 4).map((ac) => {
        const noteLines = doc.splitTextToSize(ac.note, tipColW);
        return { ...ac, noteLines, rowH: 6.5 + (noteLines.length * 3.5) + 2.5 };
    });
    const tipRow1H = Math.max(measuredAdvisories[0]?.rowH || 14, measuredAdvisories[1]?.rowH || 14);
    const tipRow2H = Math.max(measuredAdvisories[2]?.rowH || 14, measuredAdvisories[3]?.rowH || 14);
    const tipsH = 12.5 + tipRow1H + tipRow2H;

    y = tools.ensureSpace(y, tipsH + 5);
    doc.setFillColor(...THEME.white);
    doc.setDrawColor(...THEME.border);
    doc.setLineWidth(0.28);
    doc.roundedRect(margin, y, contentW, tipsH, 1.5, 1.5, 'FD');
    doc.setFillColor(...THEME.ocean);
    doc.rect(margin + 3.0, y + 3.2, 1.0, 5.0, 'F');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...THEME.oceanDark);
    doc.text('TRAVEL ESSENTIALS & LOCAL ADVISORIES', margin + 6.0, y + 6.8);

    measuredAdvisories.forEach((ac, idx) => {
        const r = Math.floor(idx / 2);
        const c = idx % 2;
        const tx = margin + 5.0 + (c * (tipColW + 5));
        const ty = y + 12.0 + (r === 0 ? 0 : tipRow1H);
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(...THEME.oceanDark);
        doc.text(ac.title, tx, ty, { maxWidth: tipColW });
        doc.setFont(activeFont, mediumStyle);
        doc.setFontSize(6.9);
        doc.setTextColor(...THEME.sunsetDeep);
        doc.text(ac.sub, tx, ty + 3.5, { maxWidth: tipColW });
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.inkMid);
        doc.text(ac.noteLines, tx, ty + 7.2);
    });
    y += tipsH + 5.0;

    // Guest Planning FAQs OR Pre-Departure Checklist (Cures lower Page 4 void meaningfully!)
    const planningEntries: Array<{ q: string; a: string }> = (faqs && faqs.length > 0)
        ? faqs.slice(0, 4).map((f) => ({ q: cleanText(f.q), a: cleanText(f.a) }))
        : [
            {
                q: 'What documents should every traveler carry?',
                a: 'Original Aadhaar, Passport, or Driving License per guest is mandatory for hotel check-ins and temple queues.',
            },
            {
                q: 'Are highway tolls, parking & driver stay covered?',
                a: 'Yes, state permits, tolls, parking fees, fuel, and chauffeur night allowances are 100% included.',
            },
            {
                q: 'Can sightseeing start timings be adjusted daily?',
                a: 'Your dedicated chauffeur coordinates pickup slots each evening based on darshan queues and comfort preferences.',
            },
            {
                q: 'How are hotel check-in and meal plans handled?',
                a: `Standard check-in is 12:00 PM - 02:00 PM with ${mealPlanDisplayName} (${mealPlanCode}) confirmed per voucher.`,
            },
        ];

    const faqCardW = (contentW - 4) / 2;
    const measureFaqRow = (pair: Array<{ q: string; a: string }>) => {
        let maxH = 0;
        const measured = pair.map((item) => {
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(7.7);
            const qLines = doc.splitTextToSize(item.q, faqCardW - 7).slice(0, 2);
            doc.setFont(activeFont, 'normal');
            doc.setFontSize(7.3);
            const aLines = doc.splitTextToSize(item.a, faqCardW - 7).slice(0, 3);
            const h = 4.5 + (qLines.length * 3.5) + 1.5 + (aLines.length * 3.4) + 3.5;
            if (h > maxH) maxH = h;
            return { qLines, aLines };
        });
        return { measured, rowH: Math.max(20, maxH) };
    };

    const row1Faq = measureFaqRow(planningEntries.slice(0, 2));
    const row2Faq = planningEntries.length > 2 ? measureFaqRow(planningEntries.slice(2, 4)) : null;
    const totalPlanningH = 7.5 + row1Faq.rowH + (row2Faq ? row2Faq.rowH + 3.5 : 0);

    if (y + totalPlanningH + 28 <= SAFE_BOTTOM_Y) {
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(...THEME.ocean);
        doc.text(
            faqs && faqs.length > 0 ? 'FREQUENTLY ASKED QUESTIONS' : 'GOOD TO KNOW & TRIP READINESS',
            margin,
            y + 3.0
        );
        y += 5.5;

        const drawFaqPair = (rowInfo: ReturnType<typeof measureFaqRow>) => {
            rowInfo.measured.forEach((entry, idx) => {
                const fx = margin + (idx * (faqCardW + 4));
                doc.setFillColor(...THEME.oceanTint);
                doc.setDrawColor(...THEME.border);
                doc.setLineWidth(0.24);
                doc.roundedRect(fx, y, faqCardW, rowInfo.rowH, 1.3, 1.3, 'FD');

                doc.setFont(activeFont, 'bold');
                doc.setFontSize(7.7);
                doc.setTextColor(...THEME.oceanDark);
                doc.text(entry.qLines, fx + 3.5, y + 5.2);

                doc.setFont(activeFont, 'normal');
                doc.setFontSize(7.3);
                doc.setTextColor(...THEME.inkMid);
                doc.text(entry.aLines, fx + 3.5, y + 5.2 + (entry.qLines.length * 3.5) + 1.5);
            });
            y += rowInfo.rowH + 3.5;
        };

        drawFaqPair(row1Faq);
        if (row2Faq) drawFaqPair(row2Faq);
    }

    // 24x7 Concierge & On-Ground Support Promise
    if (y + 25 <= SAFE_BOTTOM_Y) {
        doc.setFillColor(...THEME.oceanTint);
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.28);
        doc.roundedRect(margin, y, contentW, 25.0, 1.5, 1.5, 'FD');
        doc.setFillColor(...THEME.sunset);
        doc.rect(margin + 3.0, y + 3.0, 1.0, 19.0, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(...THEME.oceanDark);
        doc.text('SHRAWELLO 24x7 CONCIERGE & ON-GROUND SUPPORT PROMISE', margin + 7.0, y + 6.4);
        [
            `Dedicated Escalation Helpline: ${brandPhone} (24/7 direct voice & WhatsApp support throughout travel)`,
            'Zero Hidden Local Costs: Fuel, commercial permits, intercity tolls, parking & driver allowance included',
            'Seamless Arrival & Departure: Chauffeur assigned 24 hrs ahead with flight/train delay tracking',
        ].forEach((line, lIdx) => {
            drawCheckIcon(doc, margin + 7.2, y + 10.2 + (lIdx * 4.7), THEME.forest);
            doc.setFont(activeFont, 'normal');
            doc.setFontSize(7.5);
            doc.setTextColor(...THEME.inkMid);
            doc.text(line, margin + 12.2, y + 11.4 + (lIdx * 4.7));
        });
    }

    // =========================================================================
    // FINAL PAGE: INVESTMENT, UPGRADES, 3-ZONE PAYMENT HUB & SIGN-OFF
    // =========================================================================
    y = tools.startNewPage();
    y = tools.drawSectionHeading('Reserve Your Journey & Booking Details', y, 'INVESTMENT & INSTANT CONFIRMATION');

    // Harmonized Left/Right Investment Banner (Deep Marine + Champagne Gold Accent)
    const investH = 31;
    doc.setFillColor(...THEME.oceanDark);
    doc.roundedRect(margin, y, contentW, investH, 1.8, 1.8, 'F');
    doc.setFillColor(...THEME.goldSoft);
    doc.rect(margin + 3.2, y + 3.5, 1.2, investH - 7.0, 'F');

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...THEME.goldSoft);
    doc.text('BESPOKE HOLIDAY INVESTMENT PER GUEST', margin + 8.0, y + 7.2);

    const priceHeroStr = `${ctx.formatPdfMoney(perPaxAmount)}`;
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(17.2);
    doc.setTextColor(...THEME.white);
    doc.text(priceHeroStr, margin + 8.0, y + 16.0);

    const pw = doc.getTextWidth(priceHeroStr);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...THEME.goldSoft);
    doc.text(
        isTaxIncluded ? 'PER GUEST (INCL. TAXES & GST)' : `PER GUEST (+${gstRateLabel})`,
        margin + 8.0 + pw + 4.5,
        y + 15.6
    );

    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(7.4);
    doc.setTextColor(200, 224, 238);
    doc.text(
        `${validUntilDate ? `Valid until ${cleanText(validUntilDate)}` : 'Quotation valid for 3 days'}  •  24/7 Shrawello Desk: ${brandPhone}`,
        margin + 8.0,
        y + 24.8
    );

    // Right-Aligned Total Group Investment Panel inside Banner
    const totalBoxW = 62;
    const totalBoxX = margin + contentW - totalBoxW - 3.5;
    doc.setFillColor(18, 66, 94);
    doc.roundedRect(totalBoxX, y + 3.5, totalBoxW, investH - 7.0, 1.4, 1.4, 'F');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...THEME.goldSoft);
    doc.text('TOTAL GROUP PACKAGE', totalBoxX + (totalBoxW / 2), y + 9.2, { align: 'center' });

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(13.0);
    doc.setTextColor(...THEME.white);
    doc.text(ctx.formatPdfMoney(finalPrice), totalBoxX + (totalBoxW / 2), y + 17.5, { align: 'center' });

    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(215, 232, 242);
    doc.text(
        `For ${safeGuests} Guests (~${ctx.formatPdfMoney(perDayAmount)}/day)`,
        totalBoxX + (totalBoxW / 2),
        y + 23.8,
        { align: 'center', maxWidth: totalBoxW - 4 }
    );
    y += investH + 6.0;

    // Optional Upgrades (render only when enabled & non-empty)
    if (showOptionalUpgrades && optServices.length > 0) {
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(9.0);
        doc.setTextColor(...THEME.oceanDark);
        doc.text('Signature Experience Add-ons (Optional)', margin, y);
        y += 3.0;

        autoTable(doc, {
            startY: y,
            margin: { left: margin, right: margin },
            theme: 'grid',
            pageBreak: 'avoid',
            head: [['Optional Experience / Upgrade', 'Investment / Rate']],
            body: optServices,
            styles: {
                fontSize: 7.7,
                font: activeFont,
                textColor: THEME.inkMid,
                cellPadding: 2.5,
                lineColor: THEME.borderSoft,
                lineWidth: 0.25,
                valign: 'middle',
            },
            headStyles: {
                fillColor: THEME.oceanDark,
                textColor: THEME.white,
                font: activeFont,
                fontStyle: 'bold',
                fontSize: 7.8,
                cellPadding: 2.6,
                valign: 'middle',
            },
            alternateRowStyles: { fillColor: THEME.oceanTint },
            columnStyles: {
                0: { cellWidth: 'auto' },
                1: { cellWidth: 48, halign: 'center', font: activeFont, fontStyle: 'bold', textColor: THEME.sunsetDeep },
            },
            didParseCell: (data) => {
                if (data.section === 'head' && data.column.index === 1) data.cell.styles.halign = 'center';
            },
        });
        y = (doc as any).lastAutoTable.finalY + 6.5;
    }

    // 3-Zone Official Bank Transfer + Booking Instructions + Instant UPI QR Card
    const bankRowsRaw = [
        { label: 'Bank Name:', value: bankName, accent: false },
        { label: 'Beneficiary:', value: bankAccountName, accent: false },
        { label: 'Account No:', value: bankAccountNumber, accent: true },
        { label: 'IFSC Code:', value: bankIfsc, accent: true },
        { label: 'UPI ID:', value: upiId, accent: true },
    ];
    const bankValX = margin + 30.5;
    const bankValMaxW = 60;
    const bankRowsMeasured = bankRowsRaw.map((bd) => {
        doc.setFont(activeFont, bd.accent ? 'bold' : mediumStyle);
        doc.setFontSize(7.5);
        const valLines = doc.splitTextToSize(bd.value, bankValMaxW);
        return { ...bd, valLines, rowH: (valLines.length * 3.6) + 1.4 };
    });
    const neededBankTextH = bankRowsMeasured.reduce((acc, r) => acc + r.rowH, 12.6) + 2.5;
    const bankH = Math.max(38, neededBankTextH);

    y = tools.ensureSpace(y, bankH + 6.5);
    doc.setFillColor(...THEME.white);
    doc.setDrawColor(...THEME.border);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, y, contentW, bankH, 1.6, 1.6, 'FD');
    doc.setFillColor(...THEME.sunset);
    doc.rect(margin + 3.0, y + 3.5, 1.0, bankH - 7.0, 'F');

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.6);
    doc.setTextColor(...THEME.oceanDark);
    doc.text('Official Bank Transfer & Instant UPI Payment', margin + 7.5, y + 6.8);

    let curBankY = y + 12.4;
    bankRowsMeasured.forEach((bd) => {
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(...THEME.inkMuted);
        doc.text(bd.label, margin + 7.5, curBankY);
        doc.setFont(activeFont, bd.accent ? 'bold' : mediumStyle);
        doc.setFontSize(7.5);
        doc.setTextColor(...(bd.accent ? THEME.sunsetDeep : THEME.ink));
        doc.text(bd.valLines, bankValX, curBankY);
        curBankY += bd.rowH;
    });

    // Middle Zone: Instant Booking Steps
    const qrSize = 24;
    const qrAreaW = bankQrBase64 ? (qrSize + 10) : 0;
    const stepsZoneX = margin + 96;
    const stepsZoneW = contentW - 96 - qrAreaW - 4;
    if (stepsZoneW >= 36) {
        doc.setDrawColor(...THEME.borderSoft);
        doc.setLineWidth(0.25);
        doc.line(stepsZoneX - 3.5, y + 4.5, stepsZoneX - 3.5, y + bankH - 4.5);

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.ocean);
        doc.text('INSTANT BOOKING STEPS', stepsZoneX, y + 6.8);

        const stepItems = [
            '1. Transfer booking deposit per schedule via NEFT, IMPS, or UPI QR.',
            `2. Share payment screenshot with ${specialistName.split(' ')[0]} on ${specialistPhone}.`,
            '3. Receive confirmed hotel & chauffeur voucher within 4 hours.',
        ];
        let stepY = y + 12.2;
        stepItems.forEach((sLine) => {
            doc.setFont(activeFont, 'normal');
            doc.setFontSize(7.1);
            doc.setTextColor(...THEME.inkMid);
            const wrappedStep = doc.splitTextToSize(sLine, stepsZoneW);
            doc.text(wrappedStep, stepsZoneX, stepY);
            stepY += (wrappedStep.length * 3.4) + 2.0;
        });
    }

    if (bankQrBase64) {
        try {
            const qrX = margin + contentW - qrSize - 6.0;
            const qrY = y + 4.2;
            doc.setFillColor(...THEME.oceanTint);
            doc.setDrawColor(...THEME.border);
            doc.roundedRect(qrX - 1.5, qrY - 0.8, qrSize + 3.0, qrSize + 6.6, 1.2, 1.2, 'FD');
            doc.addImage(bankQrBase64, 'JPEG', qrX, qrY, qrSize, qrSize, undefined, 'FAST');
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(7.2);
            doc.setTextColor(...THEME.oceanDark);
            doc.text('Scan via UPI App', qrX + (qrSize / 2), qrY + qrSize + 4.0, { align: 'center' });
        } catch { /* ignore qr */ }
    }
    y += bankH + 6.5;

    // Payment Schedule & Cancellation Terms (Dynamic from Trip Setup)
    y = tools.ensureSpace(y, 44);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(9.0);
    doc.setTextColor(...THEME.oceanDark);
    doc.text('Payment Schedule & Cancellation Terms', margin, y);
    y += 3.2;

    const schedCols = paymentSchedule.length === 1 ? 1 : paymentSchedule.length === 3 ? 3 : 2;
    const schedGap = 3;
    const schedW = (contentW - (schedGap * (schedCols - 1))) / schedCols;
    const schedRows: Array<typeof paymentSchedule> = [];
    for (let i = 0; i < paymentSchedule.length; i += schedCols) {
        schedRows.push(paymentSchedule.slice(i, i + schedCols));
    }
    schedRows.forEach((rowItems) => {
        const measured = rowItems.map((pm) => {
            doc.setFont(activeFont, 'normal');
            doc.setFontSize(7.3);
            const descLines = doc.splitTextToSize(pm.description, schedW - 7.6).slice(0, 3);
            return { pm, descLines, h: Math.max(13.5, 9.2 + (descLines.length * 3.5)) };
        });
        const rowH = Math.max(...measured.map((m) => m.h));
        measured.forEach((m, pIdx) => {
            const sx = margin + (pIdx * (schedW + schedGap));
            doc.setFillColor(...THEME.sunsetTint);
            doc.setDrawColor(...THEME.border);
            doc.roundedRect(sx, y, schedW, rowH, 1.3, 1.3, 'FD');
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(7.7);
            doc.setTextColor(...THEME.sunsetDeep);
            doc.text(m.pm.title, sx + 3.8, y + 5.2, { maxWidth: schedW - 7.6 });
            doc.setFont(activeFont, 'normal');
            doc.setFontSize(7.3);
            doc.setTextColor(...THEME.inkMid);
            doc.text(m.descLines, sx + 3.8, y + 9.6);
        });
        y += rowH + 3.0;
    });

    const toneColorMap = {
        emerald: THEME.forest,
        ocean: THEME.ocean,
        amber: THEME.sunsetDeep,
        rose: THEME.roseDeep,
    } as const;
    const cancelCount = cancellationTiers.length;
    const cancelGap = 2;
    const cancelW = (contentW - (cancelGap * (cancelCount - 1))) / cancelCount;
    const measuredCancel = cancellationTiers.map((ct) => {
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.2);
        const subLines = doc.splitTextToSize(ct.subLabel || '', cancelW - 4).slice(0, 2);
        return {
            ...ct,
            col: toneColorMap[ct.tone] || THEME.ocean,
            subLines,
            boxH: Math.max(18.0, 14.2 + (subLines.length * 3.2)),
        };
    });
    const cancelH = Math.max(...measuredCancel.map((m) => m.boxH));

    measuredCancel.forEach((ct, cIdx) => {
        const cx = margin + (cIdx * (cancelW + cancelGap));
        doc.setFillColor(...THEME.oceanTint);
        doc.setDrawColor(...THEME.border);
        doc.roundedRect(cx, y, cancelW, cancelH, 1.3, 1.3, 'FD');
        doc.setFillColor(ct.col[0], ct.col[1], ct.col[2]);
        doc.roundedRect(cx, y, cancelW, 2.2, 1.3, 1.3, 'F');
        doc.rect(cx, y + 1.0, cancelW, 1.2, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(...THEME.inkMuted);
        doc.text(ct.windowLabel, cx + (cancelW / 2), y + 6.6, { align: 'center', maxWidth: cancelW - 4 });
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(8.0);
        doc.setTextColor(ct.col[0], ct.col[1], ct.col[2]);
        doc.text(ct.feeLabel, cx + (cancelW / 2), y + 11.4, { align: 'center', maxWidth: cancelW - 4 });
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...THEME.inkMid);
        doc.text(ct.subLines, cx + (cancelW / 2), y + 15.6, { align: 'center' });
    });
    y += cancelH + 5.5;

    // Specialist & Client Acceptance Cards
    const signBoxW = (contentW - 4) / 2;
    const signBoxH = 31;
    y = tools.ensureSpace(y, signBoxH + 15);

    doc.setFillColor(...THEME.oceanTint);
    doc.setDrawColor(...THEME.border);
    doc.roundedRect(margin, y, signBoxW, signBoxH, 1.5, 1.5, 'FD');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...THEME.sunsetDeep);
    doc.text('CURATED BY TRAVEL SPECIALIST', margin + 4.5, y + 5.8);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...THEME.oceanDark);
    doc.text(specialistName, margin + 4.5, y + 12.2);
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(7.6);
    doc.setTextColor(...THEME.inkMid);
    doc.text(`${specialistRole}  •  ${brandName}`, margin + 4.5, y + 17.4, { maxWidth: signBoxW - 9 });
    doc.setFont(activeFont, 'normal');
    doc.text(`Direct: ${specialistPhone}  |  ${specialistEmail}`, margin + 4.5, y + 22.8, { maxWidth: signBoxW - 9 });
    doc.setTextColor(...THEME.inkMuted);
    doc.text(`Website: ${brandWebsite}`, margin + 4.5, y + 27.4);

    const clientX = margin + signBoxW + 4;
    doc.setFillColor(...THEME.oceanTint);
    doc.setDrawColor(...THEME.border);
    doc.roundedRect(clientX, y, signBoxW, signBoxH, 1.5, 1.5, 'FD');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...THEME.oceanDark);
    doc.text('GUEST CONFIRMATION & ACCEPTANCE', clientX + 4.5, y + 5.8);
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(7.8);
    doc.setTextColor(...THEME.inkMid);
    doc.text(`Guest Name: ${clientGreetingName}`, clientX + 4.5, y + 12.2, { maxWidth: signBoxW - 9 });
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.6);
    doc.text('Authorized Signature:', clientX + 4.5, y + 19.6);
    doc.setDrawColor(...THEME.inkMuted);
    doc.setLineWidth(0.3);
    doc.line(clientX + 37.5, y + 20.0, clientX + signBoxW - 5.0, y + 20.0);
    doc.text('Date of Acceptance:', clientX + 4.5, y + 26.2);
    doc.line(clientX + 37.5, y + 26.6, clientX + signBoxW - 5.0, y + 26.6);

    y += signBoxH + 6.0;
    if (y + 12 <= SAFE_BOTTOM_Y) {
        doc.setFillColor(...THEME.oceanDark);
        doc.roundedRect(margin, y, contentW, 12.0, 1.5, 1.5, 'F');
        doc.setFillColor(...THEME.goldSoft);
        doc.rect(margin + 3.0, y + 2.8, 1.0, 6.4, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(8.0);
        doc.setTextColor(...THEME.white);
        doc.text(`READY TO PACK? MESSAGE US ON ${specialistPhone}  •  ${specialistEmail}`, pageW / 2, y + 7.4, { align: 'center' });
    }

    tools.finalizePageNumbers();
    savePreparedItineraryPdf(ctx, 'Magazine');
}
