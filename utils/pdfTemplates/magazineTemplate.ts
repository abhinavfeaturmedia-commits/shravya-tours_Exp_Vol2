import autoTable from 'jspdf-autotable';
import {
    MAGAZINE_THEME as THEME,
    PreparedItineraryContext,
    cleanText,
    cleanTitle,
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
        coverWideBase64,
        coverPhotoBase64,
        bankQrBase64,
        cleanCircuitNames,
        routeString,
        displayTitle,
        safeNights,
        safeDays,
        safeGuests,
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
        isKerala,
        isPilgrimage,
        primaryFleetTitle,
        fullFleetCircuit,
        hotelRows,
        preparedDays,
        transitMatrix,
        activeInclusions,
        activeExclusions,
        regionalHighlights,
        driveTips,
        advisoryCards,
        optServices,
    } = ctx;

    const { tripDetails } = params;

    const tools = createTemplatePageTools(ctx, {
        primary: THEME.ocean,
        accent: THEME.sunset,
        accentText: THEME.sunsetDeep,
        border: THEME.border,
        inkMid: THEME.inkMid,
        inkMuted: THEME.inkMuted,
        headerSubtitle: 'WANDERLUST TRAVEL MAGAZINE & CURATED ESCAPES',
        rightBadgeTitle: 'SHRAWELLO SIGNATURE EDITION',
    });

    const heroPhoto = coverWideBase64 || coverPhotoBase64;

    // =========================================================================
    // PAGE 1: FULL-BLEED EDITORIAL MAGAZINE COVER
    // =========================================================================
    tools.drawPageDecorations();
    let y = CONTENT_TOP_Y - 1.5;

    // 1. Wide Scenic Photo Frame (182 x 98mm) or Stylized Coastal Cover Graphic
    const photoH = 96;
    doc.setFillColor(...THEME.oceanDark);
    doc.roundedRect(margin, y, contentW, photoH, 2.2, 2.2, 'F');

    if (heroPhoto) {
        try {
            doc.addImage(heroPhoto, 'JPEG', margin + 0.8, y + 0.8, contentW - 1.6, photoH - 1.6, undefined, 'FAST');
        } catch { /* fallback decorative backdrop */ }
    } else {
        // Stylish geometric sunrise coastal cover when offline/no image
        doc.setFillColor(...THEME.ocean);
        doc.roundedRect(margin, y, contentW, photoH, 2.2, 2.2, 'F');
        doc.setFillColor(20, 108, 148);
        doc.circle(margin + contentW - 34, y + 34, 24, 'F');
        doc.setFillColor(...THEME.sunset);
        doc.circle(margin + contentW - 34, y + 34, 13, 'F');
    }

    // Floating Sunset Orange Top-Left Pill
    doc.setFillColor(...THEME.sunset);
    doc.roundedRect(margin + 6, y + 6, 56, 6.8, 1.2, 1.2, 'F');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...THEME.white);
    const magTag = isPilgrimage ? 'SACRED HERITAGE EDITION' : isInternational ? 'GLOBAL EXPEDITION' : 'CURATED HOLIDAY EDITION';
    doc.text(magTag, margin + 34, y + 10.6, { align: 'center' });

    // 2. Overlapping White Editorial Masthead Card
    const mastheadY = y + photoH - 18;
    const mastheadX = margin + 6;
    const mastheadW = contentW - 12;

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(17.5);
    const titleLines = doc.splitTextToSize(displayTitle, mastheadW - 14).slice(0, 2);
    const mastheadH = 30 + (titleLines.length * 6.8);

    doc.setFillColor(...THEME.white);
    doc.setDrawColor(...THEME.border);
    doc.setLineWidth(0.35);
    doc.roundedRect(mastheadX, mastheadY, mastheadW, mastheadH, 2.0, 2.0, 'FD');

    // Sunset accent stripe along top of masthead
    doc.setFillColor(...THEME.sunset);
    doc.rect(mastheadX + 8, mastheadY + 1.5, 28, 0.9, 'F');

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...THEME.sunsetDeep);
    doc.text(
        `PREPARED EXCLUSIVELY FOR ${clientGreetingName.toUpperCase()}`,
        mastheadX + 8,
        mastheadY + 7.5
    );
    if (validUntilDate) {
        doc.setFont(activeFont, mediumStyle);
        doc.setTextColor(...THEME.inkMuted);
        doc.text(`Valid Until ${cleanText(validUntilDate)}`, mastheadX + mastheadW - 8, mastheadY + 7.5, { align: 'right' });
    }

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(17.5);
    doc.setTextColor(...THEME.oceanDark);
    doc.text(titleLines, mastheadX + 8, mastheadY + 15.8);

    const subRouteY = mastheadY + 15.8 + (titleLines.length * 6.8);
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(8.6);
    doc.setTextColor(...THEME.ocean);
    doc.text(cleanCircuitNames.join('   •   ') || routeString, mastheadX + 8, subRouteY, { maxWidth: mastheadW - 16 });

    doc.setFont(activeFont, 'normal');
    doc.setFontSize(8.0);
    doc.setTextColor(...THEME.inkMid);
    const introCopy = `A bespoke ${safeNights}-night, ${safeDays}-day visual journey crafted by ${brandName}. Explore handpicked stays, scenic transitions, and memorable local experiences inside.`;
    doc.text(doc.splitTextToSize(introCopy, mastheadW - 16), mastheadX + 8, subRouteY + 6.0);

    y = mastheadY + mastheadH + 8.0;

    // 3. Magazine "Inside This Issue" 3-Column Feature Teasers
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...THEME.ocean);
    doc.text('JOURNEY MOOD & SIGNATURE HIGHLIGHTS', margin, y);
    y += 3.5;

    const featW = (contentW - 8) / 3;
    const featH = 44;
    regionalHighlights.forEach((rh, idx) => {
        const fx = margin + (idx * (featW + 4));
        doc.setFillColor(...(idx === 1 ? THEME.sunsetTint : THEME.oceanTint));
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.25);
        doc.roundedRect(fx, y, featW, featH, 1.8, 1.8, 'FD');

        // Editorial number pill
        doc.setFillColor(...(idx === 1 ? THEME.sunset : THEME.ocean));
        doc.roundedRect(fx + 4, y + 4.5, 9, 5.5, 1.0, 1.0, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(...THEME.white);
        doc.text(`0${idx + 1}`, fx + 8.5, y + 8.4, { align: 'center' });

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(9.2);
        doc.setTextColor(...THEME.oceanDark);
        const hTitle = doc.splitTextToSize(rh.title, featW - 8);
        doc.text(hTitle, fx + 4, y + 16.0);

        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(...THEME.inkMid);
        doc.text(doc.splitTextToSize(rh.note, featW - 8), fx + 4, y + 16.0 + (hTitle.length * 4.2) + 2.0);
    });

    y += featH + 7.5;

    // 4. Clean At-a-Glance Cover Snapshot Strip
    const snapH = 26;
    doc.setFillColor(...THEME.oceanDark);
    doc.roundedRect(margin, y, contentW, snapH, 2.0, 2.0, 'F');

    const snapCols = [
        { k: 'DURATION', v: `${safeNights} Nights / ${safeDays} Days`, s: `${safeDays} Full Days` },
        { k: 'TRAVELERS', v: `${safeGuests} Guests`, s: `${roomSharing} Sharing` },
        { k: 'DINING & FLEET', v: mealPlanCode, s: `${mealPlanDisplayName}` },
        { k: 'PER GUEST PRICE', v: `${ctx.formatPdfMoney(perPaxAmount)}`, s: isTaxIncluded ? 'Incl. GST' : `+ ${gstRateLabel}` },
    ];
    const sColW = contentW / 4;
    snapCols.forEach((sc, idx) => {
        const sx = margin + (idx * sColW);
        if (idx > 0) {
            doc.setDrawColor(40, 88, 118);
            doc.setLineWidth(0.25);
            doc.line(sx, y + 4, sx, y + snapH - 4);
        }
        if (idx === 3) {
            doc.setFillColor(...THEME.sunset);
            doc.roundedRect(sx + 2, y + 2, sColW - 4, snapH - 4, 1.4, 1.4, 'F');
        }
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(6.6);
        doc.setTextColor(...(idx === 3 ? THEME.white : THEME.sunset));
        doc.text(sc.k, sx + 5, y + 7.5);

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(10.8);
        doc.setTextColor(...THEME.white);
        doc.text(sc.v, sx + 5, y + 14.5);

        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.0);
        doc.setTextColor(224, 238, 246);
        doc.text(sc.s, sx + 5, y + 20.5, { maxWidth: sColW - 9 });
    });

    y += snapH + 6.5;

    // Subtle Magazine Footer Teaser
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(8.0);
    doc.setTextColor(...THEME.ocean);
    doc.text(
        `Included Mobility: ${primaryFleetTitle}  (${fullFleetCircuit})`,
        pageW / 2,
        y,
        { align: 'center', maxWidth: contentW }
    );

    // =========================================================================
    // PAGES 2-3: TWO-COLUMN EDITORIAL DAY SPREADS
    // =========================================================================
    y = tools.startNewPage();
    y = tools.drawSectionHeading('Your Day-by-Day Travel Story', y, 'EDITORIAL ITINERARY SPREADS');

    preparedDays.forEach((dayCard) => {
        const dayPhoto = dayCard.photoWideBase64 || dayCard.photoSplitBase64;
        const hasPhoto = Boolean(dayPhoto);
        const leftNumColW = 19;
        const rightPhotoColW = hasPhoto ? 62 : 0;
        const storyColW = contentW - leftNumColW - rightPhotoColW - (hasPhoto ? 6 : 2);

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(10.0);
        const headlineLines = doc.splitTextToSize(dayCard.shortTitle, storyColW);

        doc.setFont(activeFont, 'normal');
        doc.setFontSize(8.3);
        let storyBodyH = 0;
        dayCard.timeline.forEach((entry) => {
            const prefix = entry.time ? `${entry.time} — ` : '';
            const wrapped = doc.splitTextToSize(`${prefix}${entry.text}`, storyColW - 4);
            storyBodyH += (wrapped.length * 3.8) + 2.0;
        });

        let tipH = 0;
        if (dayCard.tipNote) {
            doc.setFontSize(7.6);
            tipH = (doc.splitTextToSize(`Insider Note: ${dayCard.tipNote}`, storyColW - 6).length * 3.4) + 5.5;
        }

        const photoBlockH = hasPhoto ? 44 : 0;
        const leftColH = (headlineLines.length * 4.5) + 4.0 + storyBodyH + tipH + 10.5;
        const spreadH = Math.max(leftColH, photoBlockH) + 6.0;

        y = tools.ensureSpace(y, spreadH, 'Your Day-by-Day Travel Story (Continued)');

        const sy = y;
        // Left Big Soft-Tint Numeral Column
        doc.setFillColor(...THEME.oceanTint);
        doc.roundedRect(margin, sy, leftNumColW - 2, 22, 1.5, 1.5, 'F');

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(17.5);
        doc.setTextColor(...THEME.ocean);
        doc.text(String(dayCard.day).padStart(2, '0'), margin + (leftNumColW - 2) / 2, sy + 11.5, { align: 'center' });

        doc.setFont(activeFont, 'bold');
        doc.setFontSize(6.6);
        doc.setTextColor(...THEME.sunsetDeep);
        doc.text(dayCard.dateLabel.toUpperCase(), margin + (leftNumColW - 2) / 2, sy + 18.2, { align: 'center', maxWidth: leftNumColW - 4 });

        // Story Column
        const sx = margin + leftNumColW + 2;
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(10.0);
        doc.setTextColor(...THEME.oceanDark);
        doc.text(headlineLines, sx, sy + 4.2);

        let curStoryY = sy + 4.2 + (headlineLines.length * 4.5) + 2.5;
        dayCard.timeline.forEach((entry) => {
            doc.setFillColor(...THEME.sunset);
            doc.circle(sx + 1.2, curStoryY - 0.9, 0.8, 'F');

            const prefix = entry.time ? `${entry.time}  |  ` : '';
            if (entry.time) {
                doc.setFont(activeFont, 'bold');
                doc.setFontSize(7.8);
                doc.setTextColor(...THEME.sunsetDeep);
                doc.text(prefix, sx + 4.0, curStoryY);
                const pw = doc.getTextWidth(prefix);
                doc.setFont(activeFont, 'normal');
                doc.setFontSize(8.2);
                doc.setTextColor(...THEME.inkMid);
                const firstWrap = doc.splitTextToSize(entry.text, storyColW - 4.5 - pw);
                doc.text(firstWrap[0] || '', sx + 4.0 + pw, curStoryY);
                curStoryY += 3.8;
                if (firstWrap.length > 1) {
                    const restText = entry.text.slice((firstWrap[0] || '').length).trim();
                    if (restText) {
                        const restLines = doc.splitTextToSize(restText, storyColW - 4.5);
                        doc.text(restLines, sx + 4.0, curStoryY);
                        curStoryY += restLines.length * 3.8;
                    }
                }
                curStoryY += 1.6;
            } else {
                doc.setFont(activeFont, 'normal');
                doc.setFontSize(8.2);
                doc.setTextColor(...THEME.inkMid);
                const lines = doc.splitTextToSize(entry.text, storyColW - 4.5);
                doc.text(lines, sx + 4.0, curStoryY);
                curStoryY += (lines.length * 3.8) + 1.8;
            }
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
            curStoryY += tbH + 2.5;
        }

        // Right Framed Feature Photo (60 x 40mm)
        if (dayPhoto) {
            try {
                const px = margin + contentW - 60;
                doc.setFillColor(...THEME.oceanTint);
                doc.setDrawColor(...THEME.border);
                doc.setLineWidth(0.3);
                doc.roundedRect(px - 0.6, sy, 60.6, 40.6, 1.8, 1.8, 'FD');
                doc.addImage(dayPhoto, 'JPEG', px, sy + 0.6, 59.4, 39.4, undefined, 'FAST');
            } catch { /* skip broken image */ }
        }

        // Bottom Stay / Departure Badge
        const pillY = Math.max(curStoryY + 1, sy + (hasPhoto ? 42.5 : 0));
        doc.setFillColor(...(dayCard.isDepartureDay ? THEME.forestTint : THEME.oceanTint));
        doc.roundedRect(sx, pillY, storyColW + (hasPhoto ? rightPhotoColW + 4 : 0), 6.5, 1.0, 1.0, 'F');
        if (dayCard.isDepartureDay) {
            drawCompassPin(doc, sx + 3.0, pillY + 3.1, THEME.forest);
        } else {
            drawBedIcon(doc, sx + 2.8, pillY + 3.1, THEME.ocean);
        }
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.6);
        doc.setTextColor(...(dayCard.isDepartureDay ? THEME.forest : THEME.oceanDark));
        doc.text(dayCard.stayText, sx + 8.5, pillY + 4.3);

        const nextY = Math.max(pillY + 9.5, sy + spreadH - 1.5);
        doc.setDrawColor(...THEME.borderSoft);
        doc.setLineWidth(0.25);
        doc.line(margin, nextY, pageW - margin, nextY);
        y = nextY + 4.0;
    });

    // =========================================================================
    // HANDPICKED STAYS SHOWCASE, TRANSIT & ESSENTIALS (Flows naturally after Days!)
    // =========================================================================
    y = tools.ensureSpace(y + 2.0, 62);
    y = tools.drawSectionHeading('Handpicked Stays & Journey Logistics', y, 'ACCOMMODATION & TRANSIT');

    // Boutique 2-Column Property Cards (Visual Cards instead of rigid table!)
    const hCardW = (contentW - 4) / 2;
    const hCardH = 24.5;
    let curRowIdx = 0;
    for (let hIdx = 0; hIdx < hotelRows.length; hIdx++) {
        const hr = hotelRows[hIdx];
        const col = hIdx % 2;
        if (col === 0) {
            const nextRowY = tools.ensureSpace(y, hCardH + 3.5, 'Handpicked Stays (Continued)');
            if (nextRowY !== y) {
                y = nextRowY;
                curRowIdx = 0;
            }
        }
        const hx = margin + (col * (hCardW + 4));
        const hy = y + (curRowIdx * (hCardH + 3.5));

        doc.setFillColor(...THEME.oceanTint);
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.25);
        doc.roundedRect(hx, hy, hCardW, hCardH, 1.4, 1.4, 'FD');

        // City Badge
        doc.setFillColor(...THEME.ocean);
        doc.roundedRect(hx + 3.5, hy + 3.0, 42, 5.2, 0.9, 0.9, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(6.6);
        doc.setTextColor(...THEME.white);
        doc.text(hr[0].replace(/\s*\([^)]*\)/g, '').toUpperCase(), hx + 5.5, hy + 6.5, { maxWidth: 38 });

        // Nights Pill on Right
        doc.setFillColor(...THEME.sunset);
        doc.roundedRect(hx + hCardW - 22, hy + 3.0, 18.5, 5.2, 0.9, 0.9, 'F');
        doc.text(hr[1], hx + hCardW - 12.75, hy + 6.5, { align: 'center' });

        // Hotel Name & Room
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(...THEME.oceanDark);
        const hLines = doc.splitTextToSize(hr[2], hCardW - 7).slice(0, 2);
        doc.text(hLines, hx + 3.5, hy + 12.6);

        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.1);
        doc.setTextColor(...THEME.inkMid);
        doc.text(`${hr[3]}  •  ${mealPlanDisplayName}`, hx + 3.5, hy + hCardH - 2.8, { maxWidth: hCardW - 7 });

        if (col === 1 || hIdx === hotelRows.length - 1) {
            curRowIdx++;
        }
    }

    y += (curRowIdx * (hCardH + 3.5)) + 2.5;

    // Private Mobility Banner (dynamic height so wrapped route never touches border)
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.6);
    const fleetInfoLines = doc.splitTextToSize(
        `${primaryFleetTitle}  •  ${fullFleetCircuit} (Tolls, Fuel, Parking & Driver Included)`,
        contentW - 8
    );
    const fleetBoxH = Math.max(14.5, (fleetInfoLines.length * 3.6) + 9.0);
    y = tools.ensureSpace(y, fleetBoxH + 4);
    doc.setFillColor(...THEME.sunsetTint);
    doc.setDrawColor(...THEME.sunset);
    doc.setLineWidth(0.25);
    doc.roundedRect(margin, y, contentW, fleetBoxH, 1.3, 1.3, 'FD');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...THEME.sunsetDeep);
    doc.text(`PRIVATE CHAUFFEUR FLEET (${safeDays} DAYS):`, margin + 4, y + 5.3);
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...THEME.ink);
    doc.text(fleetInfoLines, margin + 4, y + 10.2);
    y += fleetBoxH + 5.0;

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
            fontSize: 7.4,
            font: activeFont,
            textColor: THEME.inkMid,
            cellPadding: 2.3,
            lineColor: THEME.borderSoft,
            lineWidth: 0.25,
            valign: 'middle',
        },
        headStyles: {
            fillColor: THEME.ocean,
            textColor: THEME.white,
            font: activeFont,
            fontStyle: 'bold',
            fontSize: 7.5,
            cellPadding: 2.3,
            valign: 'middle',
        },
        columnStyles: {
            0: { cellWidth: 15, halign: 'center', font: activeFont, fontStyle: 'bold', textColor: THEME.oceanDark },
            1: { cellWidth: 75 },
            2: { cellWidth: 28, halign: 'center' },
            3: { cellWidth: 'auto' },
        },
        didParseCell: (data) => {
            if (data.section === 'head' && (data.column.index === 0 || data.column.index === 2)) {
                data.cell.styles.halign = 'center';
            }
            if (data.section === 'body' && data.row.index === transitMatrix.rows.length - 1) {
                data.cell.styles.fillColor = THEME.sunsetTint;
                data.cell.styles.fontStyle = 'bold';
                data.cell.styles.textColor = THEME.oceanDark;
            }
        },
    });
    y = (doc as any).lastAutoTable.finalY + 5.5;

    // Compact Inclusions & Exclusions
    const colW = (contentW - 4) / 2;
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.4);
    const measureBullets = (list: string[]) => {
        let h = 0;
        const wrappedList = list.slice(0, 8).map((item) => {
            const lines = doc.splitTextToSize(item, colW - 11);
            h += (lines.length * 3.3) + 1.8;
            return lines;
        });
        return { wrappedList, totalH: h };
    };
    const incM = measureBullets(activeInclusions);
    const excM = measureBullets(activeExclusions);
    const incExcH = Math.max(incM.totalH, excM.totalH) + 12.5;

    y = tools.ensureSpace(y, incExcH + 6, 'Deliverables & Travel Essentials');

    doc.setFillColor(...THEME.forestTint);
    doc.setDrawColor(...THEME.forestBorder);
    doc.roundedRect(margin, y, colW, incExcH, 1.4, 1.4, 'FD');
    doc.setFillColor(...THEME.forest);
    doc.roundedRect(margin, y, colW, 7.5, 1.4, 1.4, 'F');
    doc.rect(margin, y + 4.5, colW, 3.0, 'F');
    drawCheckIcon(doc, margin + 4, y + 3.2, THEME.white);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...THEME.white);
    doc.text("WHAT'S INCLUDED", margin + 8.5, y + 5.0);

    let iy = y + 11.2;
    incM.wrappedList.forEach((lines) => {
        drawCheckIcon(doc, margin + 3.5, iy - 1.4, THEME.forest);
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.ink);
        doc.text(lines, margin + 8.0, iy);
        iy += (lines.length * 3.3) + 1.8;
    });

    const exX = margin + colW + 4;
    doc.setFillColor(...THEME.oceanTint);
    doc.setDrawColor(...THEME.border);
    doc.roundedRect(exX, y, colW, incExcH, 1.4, 1.4, 'FD');
    doc.setFillColor(...THEME.oceanDark);
    doc.roundedRect(exX, y, colW, 7.5, 1.4, 1.4, 'F');
    doc.rect(exX, y + 4.5, colW, 3.0, 'F');
    drawCrossIcon(doc, exX + 4, y + 3.1, THEME.sunset);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...THEME.white);
    doc.text("WHAT'S EXCLUDED", exX + 8.5, y + 5.0);

    let ey = y + 11.2;
    excM.wrappedList.forEach((lines) => {
        drawCrossIcon(doc, exX + 3.8, ey - 1.4, THEME.inkMuted);
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.inkMid);
        doc.text(lines, exX + 8.0, ey);
        ey += (lines.length * 3.3) + 1.8;
    });
    y += incExcH + 5.5;

    // Regional Tips + 24x7 VIP Care (balances Deliverables page cleanly!)
    const tipsH = 40;
    y = tools.ensureSpace(y, tipsH);
    doc.setFillColor(...THEME.white);
    doc.setDrawColor(...THEME.border);
    doc.roundedRect(margin, y, contentW, tipsH, 1.4, 1.4, 'FD');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...THEME.ocean);
    doc.text('TRAVEL ESSENTIALS & DRIVING TIPS', margin + 4.5, y + 6.0);

    const tipColW = (contentW - 14) / 2;
    advisoryCards.slice(0, 4).forEach((ac, idx) => {
        const r = Math.floor(idx / 2);
        const c = idx % 2;
        const tx = margin + 4.5 + (c * (tipColW + 5));
        const ty = y + 11.4 + (r * 13.5);
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.oceanDark);
        doc.text(`${ac.title}:`, tx, ty);
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.0);
        doc.setTextColor(...THEME.inkMid);
        doc.text(doc.splitTextToSize(ac.note, tipColW), tx, ty + 3.8);
    });
    y += tipsH + 5.0;

    if (y + 26 <= SAFE_BOTTOM_Y) {
        doc.setFillColor(...THEME.oceanTint);
        doc.setDrawColor(...THEME.border);
        doc.roundedRect(margin, y, contentW, 24.5, 1.4, 1.4, 'FD');
        doc.setFillColor(...THEME.sunset);
        doc.rect(margin + 3.0, y + 3.0, 1.0, 18.5, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(8.0);
        doc.setTextColor(...THEME.oceanDark);
        doc.text('SHRAWELLO 24x7 CONCIERGE & ON-GROUND SUPPORT PROMISE', margin + 7.0, y + 6.2);
        [
            `Dedicated Escalation Helpline: ${brandPhone} (24/7 direct voice & WhatsApp support throughout travel)`,
            'Zero Hidden Local Costs: Fuel, commercial permits, intercity tolls, parking & driver allowance included',
            'Seamless Arrival & Departure: Chauffeur assigned 24 hrs ahead with flight/train delay tracking',
        ].forEach((line, lIdx) => {
            drawCheckIcon(doc, margin + 7.2, y + 9.8 + (lIdx * 4.7), THEME.ocean);
            doc.setFont(activeFont, 'normal');
            doc.setFontSize(7.2);
            doc.setTextColor(...THEME.inkMid);
            doc.text(line, margin + 12.0, y + 11.3 + (lIdx * 4.7));
        });
    }

    // =========================================================================
    // FINAL PAGE: INVESTMENT, UPGRADES, PAYMENT HUB & SIGN-OFF
    // =========================================================================
    y = tools.startNewPage();
    y = tools.drawSectionHeading('Reserve Your Journey & Booking Details', y, 'INVESTMENT & INSTANT CONFIRMATION');

    const investH = 29;
    doc.setFillColor(...THEME.oceanDark);
    doc.roundedRect(margin, y, contentW, investH, 1.8, 1.8, 'F');
    doc.setFillColor(...THEME.sunset);
    doc.rect(margin + 3.2, y + 3.5, 1.2, investH - 7.0, 'F');

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(...THEME.sunset);
    doc.text('BESPOKE HOLIDAY INVESTMENT PER GUEST', margin + 8.0, y + 6.8);

    const priceHeroStr = `${ctx.formatPdfMoney(perPaxAmount)}`;
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(16.5);
    doc.setTextColor(...THEME.white);
    doc.text(priceHeroStr, margin + 8.0, y + 15.2);

    const pw = doc.getTextWidth(priceHeroStr);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...THEME.sunset);
    doc.text(
        isTaxIncluded ? 'PER GUEST (INCL. TAXES & GST)' : `PER GUEST (LAND PACKAGE • +${gstRateLabel} APPLICABLE)`,
        margin + 8.0 + pw + 4.5,
        y + 14.8
    );

    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(224, 238, 246);
    doc.text(
        `Total Package Investment: ${ctx.formatPdfMoney(finalPrice)} for ${safeGuests} Guests (~${ctx.formatPdfMoney(perDayAmount)} / day per guest)`,
        margin + 8.0,
        y + 21.0
    );
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(7.0);
    doc.setTextColor(186, 214, 230);
    doc.text(
        `${validUntilDate ? `Valid until ${cleanText(validUntilDate)}` : 'Quotation valid for 3 days'}  •  24/7 Shrawello Support: ${brandPhone}`,
        margin + 8.0,
        y + 25.5
    );
    y += investH + 5.5;

    // Optional Upgrades
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...THEME.oceanDark);
    doc.text('Signature Experience Add-ons (Optional)', margin, y);
    y += 2.8;

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        theme: 'grid',
        pageBreak: 'avoid',
        head: [['Optional Experience / Upgrade', 'Investment / Rate']],
        body: optServices,
        styles: {
            fontSize: 7.5,
            font: activeFont,
            textColor: THEME.inkMid,
            cellPadding: 2.3,
            lineColor: THEME.borderSoft,
            lineWidth: 0.25,
            valign: 'middle',
        },
        headStyles: {
            fillColor: THEME.ocean,
            textColor: THEME.white,
            font: activeFont,
            fontStyle: 'bold',
            fontSize: 7.6,
            cellPadding: 2.3,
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
    y = (doc as any).lastAutoTable.finalY + 5.5;

    // Official Bank & UPI Payment Card
    const bankH = 35;
    doc.setFillColor(...THEME.white);
    doc.setDrawColor(...THEME.border);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, y, contentW, bankH, 1.5, 1.5, 'FD');
    doc.setFillColor(...THEME.sunset);
    doc.rect(margin + 3.0, y + 3.5, 1.0, bankH - 7.0, 'F');

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.4);
    doc.setTextColor(...THEME.oceanDark);
    doc.text('Official Bank Transfer & Instant UPI Payment', margin + 7.5, y + 6.6);

    [
        { label: 'Bank Name:', value: bankName, accent: false },
        { label: 'Beneficiary:', value: bankAccountName, accent: false },
        { label: 'Account No:', value: bankAccountNumber, accent: true },
        { label: 'IFSC Code:', value: bankIfsc, accent: true },
        { label: 'UPI ID:', value: upiId, accent: true },
    ].forEach((bd, bIdx) => {
        const by = y + 12.2 + (bIdx * 4.5);
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.inkMuted);
        doc.text(bd.label, margin + 7.5, by);
        doc.setFont(activeFont, bd.accent ? 'bold' : mediumStyle);
        doc.setTextColor(...(bd.accent ? THEME.sunsetDeep : THEME.ink));
        doc.text(bd.value, margin + 35.5, by);
    });

    if (bankQrBase64) {
        try {
            const qrSize = 23;
            const qrX = margin + contentW - qrSize - 6.0;
            const qrY = y + 3.5;
            doc.setFillColor(...THEME.oceanTint);
            doc.setDrawColor(...THEME.border);
            doc.roundedRect(qrX - 1.5, qrY - 0.8, qrSize + 3.0, qrSize + 5.8, 1.2, 1.2, 'FD');
            doc.addImage(bankQrBase64, 'JPEG', qrX, qrY, qrSize, qrSize, undefined, 'FAST');
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(6.4);
            doc.setTextColor(...THEME.oceanDark);
            doc.text('Scan via UPI App', qrX + (qrSize / 2), qrY + qrSize + 3.4, { align: 'center' });
        } catch { /* ignore qr */ }
    }
    y += bankH + 5.5;

    // Payment Schedule & Cancellation
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(...THEME.oceanDark);
    doc.text('Payment Schedule & Cancellation Terms', margin, y);
    y += 3.0;

    const schedW = (contentW - 3) / 2;
    [
        { title: '1. Advance Booking Token (25%)', sub: 'Confirms hotel allocations & dedicated private vehicle immediately.' },
        { title: '2. Balance Payment (75%)', sub: 'Payable 15 days prior to departure before final voucher dispatch.' },
    ].forEach((pm, pIdx) => {
        const sx = margin + (pIdx * (schedW + 3));
        doc.setFillColor(...THEME.sunsetTint);
        doc.setDrawColor(...THEME.border);
        doc.roundedRect(sx, y, schedW, 12.0, 1.2, 1.2, 'FD');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.sunsetDeep);
        doc.text(pm.title, sx + 3.5, y + 5.0);
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(...THEME.inkMid);
        doc.text(pm.sub, sx + 3.5, y + 9.4, { maxWidth: schedW - 7 });
    });
    y += 15.0;

    const cancelW = (contentW - 6) / 4;
    [
        { days: '30+ Days Before', fee: '10% Fee', sub: 'Standard fee', col: THEME.forest },
        { days: '15 - 29 Days', fee: '25% Cancellation', sub: 'Of package value', col: THEME.ocean },
        { days: '7 - 14 Days', fee: '50% Cancellation', sub: 'Of package value', col: THEME.sunsetDeep },
        { days: 'Under 7 Days', fee: '100% Non-refundable', sub: 'Or No-show', col: THEME.roseDeep },
    ].forEach((ct, cIdx) => {
        const cx = margin + (cIdx * (cancelW + 2));
        doc.setFillColor(...THEME.oceanTint);
        doc.setDrawColor(...THEME.border);
        doc.roundedRect(cx, y, cancelW, 16.5, 1.2, 1.2, 'FD');
        doc.setFillColor(ct.col[0], ct.col[1], ct.col[2]);
        doc.rect(cx + 3, y + 1.2, cancelW - 6, 0.7, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(...THEME.inkMuted);
        doc.text(ct.days, cx + (cancelW / 2), y + 5.6, { align: 'center' });
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(ct.col[0], ct.col[1], ct.col[2]);
        doc.text(ct.fee, cx + (cancelW / 2), y + 10.4, { align: 'center' });
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(6.4);
        doc.setTextColor(...THEME.inkMid);
        doc.text(ct.sub, cx + (cancelW / 2), y + 14.2, { align: 'center' });
    });
    y += 22.0;

    // Driving & Buffer Strip
    if (y + 22 <= SAFE_BOTTOM_Y - 35) {
        doc.setFillColor(...THEME.white);
        doc.setDrawColor(...THEME.border);
        doc.roundedRect(margin, y, contentW, 20.5, 1.3, 1.3, 'FD');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.6);
        doc.setTextColor(...THEME.ocean);
        doc.text('CHAUFFEUR & TRANSIT ASSURANCE', margin + 4.5, y + 5.2);
        driveTips.forEach((dt, dIdx) => {
            const dy = y + 9.8 + (dIdx * 4.2);
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(7.0);
            doc.setTextColor(...THEME.oceanDark);
            doc.text(dt.lead, margin + 4.5, dy);
            const lw = doc.getTextWidth(dt.lead);
            doc.setFont(activeFont, 'normal');
            doc.setTextColor(...THEME.inkMid);
            doc.text(dt.text, margin + 5.8 + lw, dy);
        });
        y += 24.5;
    }

    // Specialist & Client Acceptance
    const signBoxW = (contentW - 4) / 2;
    const signBoxH = 29;
    y = tools.ensureSpace(y, signBoxH + 14);

    doc.setFillColor(...THEME.oceanTint);
    doc.setDrawColor(...THEME.border);
    doc.roundedRect(margin, y, signBoxW, signBoxH, 1.5, 1.5, 'FD');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.0);
    doc.setTextColor(...THEME.sunsetDeep);
    doc.text('CURATED BY TRAVEL SPECIALIST', margin + 4.5, y + 5.5);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(10.0);
    doc.setTextColor(...THEME.oceanDark);
    doc.text(specialistName, margin + 4.5, y + 11.8);
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(7.4);
    doc.setTextColor(...THEME.inkMid);
    doc.text(`${specialistRole}  •  ${brandName}`, margin + 4.5, y + 16.8, { maxWidth: signBoxW - 9 });
    doc.setFont(activeFont, 'normal');
    doc.text(`Direct: ${specialistPhone}  |  ${specialistEmail}`, margin + 4.5, y + 22.0, { maxWidth: signBoxW - 9 });
    doc.setTextColor(...THEME.inkMuted);
    doc.text(`Website: ${brandWebsite}`, margin + 4.5, y + 26.2);

    const clientX = margin + signBoxW + 4;
    doc.setFillColor(...THEME.oceanTint);
    doc.setDrawColor(...THEME.border);
    doc.roundedRect(clientX, y, signBoxW, signBoxH, 1.5, 1.5, 'FD');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.0);
    doc.setTextColor(...THEME.oceanDark);
    doc.text('GUEST CONFIRMATION & ACCEPTANCE', clientX + 4.5, y + 5.5);
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(7.6);
    doc.setTextColor(...THEME.inkMid);
    doc.text(`Guest Name: ${clientGreetingName}`, clientX + 4.5, y + 11.8);
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.4);
    doc.text('Authorized Signature:', clientX + 4.5, y + 18.8);
    doc.setDrawColor(...THEME.inkMuted);
    doc.setLineWidth(0.3);
    doc.line(clientX + 36.5, y + 19.2, clientX + signBoxW - 5.0, y + 19.2);
    doc.text('Date of Acceptance:', clientX + 4.5, y + 25.2);
    doc.line(clientX + 36.5, y + 25.6, clientX + signBoxW - 5.0, y + 25.6);

    y += signBoxH + 5.0;
    if (y + 12 <= SAFE_BOTTOM_Y) {
        doc.setFillColor(...THEME.ocean);
        doc.roundedRect(margin, y, contentW, 11.5, 1.4, 1.4, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(...THEME.white);
        doc.text(`READY TO PACK? MESSAGE US ON ${specialistPhone} OR ${specialistEmail}`, pageW / 2, y + 7.1, { align: 'center' });
    }

    tools.finalizePageNumbers();
    savePreparedItineraryPdf(ctx, 'Magazine');
}
