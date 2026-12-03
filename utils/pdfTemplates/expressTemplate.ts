import autoTable from 'jspdf-autotable';
import {
    EXPRESS_THEME as THEME,
    PreparedItineraryContext,
    cleanText,
    createTemplatePageTools,
    drawCheckIcon,
    drawCrossIcon,
    savePreparedItineraryPdf,
} from '../itineraryPdfShared';

export function renderExpressTemplate(ctx: PreparedItineraryContext): void {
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
        finalPrice,
        isTaxIncluded,
        gstRateLabel,
        validUntilDate,
        primaryFleetTitle,
        fullFleetCircuit,
        hotelRows,
        preparedDays,
        transitMatrix,
        activeInclusions,
        activeExclusions,
        optServices,
        showOptionalUpgrades,
        paymentSchedule,
        cancellationTiers,
    } = ctx;

    const { tripDetails } = params;

    const tools = createTemplatePageTools(ctx, {
        primary: THEME.navy,
        accent: THEME.orange,
        accentText: THEME.orangeDeep,
        border: THEME.border,
        inkMid: THEME.inkMid,
        inkMuted: THEME.inkMuted,
        headerSubtitle: 'EXPRESS HOLIDAY QUOTE & QUICK SUMMARY',
        rightBadgeTitle: 'FAST-TRACK MOBILE PROPOSAL',
    });

    // =========================================================================
    // PAGE 1: PRICE HERO + QUICK SPECS + 1-LINE-PER-DAY SUMMARY + STAYS
    // =========================================================================
    tools.drawPageDecorations();
    let y = CONTENT_TOP_Y - 1.5;

    // 1. Compact Split Hero Banner (Left Navy Info + Right Bold Orange Price Block)
    const bannerH = 26.5;
    const priceBoxW = 60;
    const infoBoxW = contentW - priceBoxW - 2.5;

    doc.setFillColor(...THEME.navy);
    doc.roundedRect(margin, y, infoBoxW, bannerH, 1.6, 1.6, 'F');
    doc.setFillColor(...THEME.orange);
    doc.rect(margin + 2.8, y + 3.2, 1.0, bannerH - 6.4, 'F');

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(...THEME.orange);
    doc.text(
        `PREPARED FOR: ${clientGreetingName.toUpperCase()}${validUntilDate ? `   •   VALID TILL ${cleanText(validUntilDate).toUpperCase()}` : ''}`,
        margin + 6.5,
        y + 6.0,
        { maxWidth: infoBoxW - 9 }
    );

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(12.2);
    doc.setTextColor(...THEME.white);
    const wrappedTitle = doc.splitTextToSize(displayTitle, infoBoxW - 10).slice(0, 2);
    doc.text(wrappedTitle, margin + 6.5, y + 12.2);

    const routeY = wrappedTitle.length > 1 ? y + 22.8 : y + 19.2;
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(7.5);
    doc.setTextColor(210, 224, 238);
    doc.text(cleanCircuitNames.join('  ->  ') || routeString, margin + 6.5, routeY, { maxWidth: infoBoxW - 10 });

    // Right Price Hero Pill
    const px = margin + infoBoxW + 2.5;
    doc.setFillColor(...THEME.orange);
    doc.roundedRect(px, y, priceBoxW, bannerH, 1.6, 1.6, 'F');

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(255, 238, 224);
    doc.text('PER GUEST QUOTE', px + (priceBoxW / 2), y + 5.8, { align: 'center' });

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(15.2);
    doc.setTextColor(...THEME.white);
    doc.text(`${ctx.formatPdfMoney(perPaxAmount)}`, px + (priceBoxW / 2), y + 13.6, { align: 'center' });

    doc.setFont(activeFont, 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...THEME.white);
    doc.text(
        `Total: ${ctx.formatPdfMoney(finalPrice)} (${safeGuests} Pax)`,
        px + (priceBoxW / 2),
        y + 19.2,
        { align: 'center' }
    );

    doc.setFont(activeFont, 'normal');
    doc.setFontSize(6.4);
    doc.setTextColor(255, 240, 225);
    doc.text(
        isTaxIncluded ? 'All Taxes & GST Included' : `+ ${gstRateLabel} Applicable`,
        px + (priceBoxW / 2),
        y + 23.6,
        { align: 'center' }
    );

    y += bannerH + 4.0;

    // 2. 4-Chip Quick Specs Bar
    const specW = (contentW - 6) / 4;
    const specH = 14.5;
    const specs = [
        { k: 'DURATION', v: `${safeNights} Nights / ${safeDays} Days` },
        { k: 'GUESTS & ROOMS', v: `${safeGuests} Pax • ${roomsCount} ${roomsCount === 1 ? 'Room' : 'Rooms'} (${roomSharing})` },
        { k: 'MEAL PLAN', v: `${mealPlanCode} (${mealPlanDisplayName})` },
        { k: 'PRIVATE MOBILITY', v: primaryFleetTitle.replace(/^Dedicated Private /i, '') },
    ];
    specs.forEach((sp, idx) => {
        const sx = margin + (idx * (specW + 2));
        doc.setFillColor(...THEME.coolTint);
        doc.setDrawColor(...THEME.border);
        doc.setLineWidth(0.25);
        doc.roundedRect(sx, y, specW, specH, 1.2, 1.2, 'FD');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(6.0);
        doc.setTextColor(...THEME.orangeDeep);
        doc.text(sp.k, sx + 3, y + 5.0);
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(...THEME.navy);
        doc.text(doc.splitTextToSize(sp.v, specW - 6)[0] || sp.v, sx + 3, y + 10.8);
    });
    y += specH + 4.5;

    // 3. Compact 1-Row-Per-Day Itinerary At-a-Glance Table
    y = tools.drawSectionHeading('Day-by-Day Itinerary At-a-Glance', y);

    const expressDayRows = preparedDays.map((d, idx) => {
        const transitRow = transitMatrix.rows[idx];
        const dist = transitRow?.[2] || '-';
        const highlights = d.timeline
            .filter((t) => !/^(?:Check-in|Stay) at /i.test(t.text) || d.timeline.length === 1)
            .map((t) => (t.time ? `${t.time}: ${t.text}` : t.text))
            .slice(0, 2)
            .join(' | ');
        const summaryCell = highlights && highlights !== d.shortTitle
            ? `${d.shortTitle}\n${highlights}`
            : d.shortTitle;
        const stayCell = d.isDepartureDay ? 'Departure / Tour Ends' : d.stayCity;
        return [
            `Day ${String(d.day).padStart(2, '0')}\n${d.dateLabel}`,
            summaryCell,
            dist,
            stayCell,
        ];
    });

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        theme: 'grid',
        head: [['Day', 'Route & Key Experiences', 'Distance', 'Overnight Stay']],
        body: expressDayRows,
        styles: {
            fontSize: 7.4,
            font: activeFont,
            textColor: THEME.inkMid,
            cellPadding: 2.3,
            lineColor: THEME.border,
            lineWidth: 0.25,
            valign: 'middle',
        },
        headStyles: {
            fillColor: THEME.navy,
            textColor: THEME.white,
            font: activeFont,
            fontStyle: 'bold',
            fontSize: 7.6,
            cellPadding: 2.4,
            valign: 'middle',
        },
        alternateRowStyles: { fillColor: THEME.coolTint },
        columnStyles: {
            0: { cellWidth: 20, halign: 'center', font: activeFont, fontStyle: 'bold', textColor: THEME.navy },
            1: { cellWidth: 'auto' },
            2: { cellWidth: 24, halign: 'center' },
            3: { cellWidth: 42, font: activeFont, fontStyle: 'bold', textColor: THEME.navy },
        },
        didParseCell: (data) => {
            if (data.section === 'head' && (data.column.index === 0 || data.column.index === 2)) {
                data.cell.styles.halign = 'center';
            }
        },
    });
    y = (doc as any).lastAutoTable.finalY + 4.5;

    // 4. Compact Stays & Fleet Summary on Bottom of Page 1
    const estHotelsH = 14 + (hotelRows.length * 6.5) + 12;
    y = tools.ensureSpace(y, Math.min(estHotelsH, 62));
    y = tools.drawSectionHeading('Confirmed Hotel Category & Private Fleet', y);

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        theme: 'grid',
        pageBreak: 'avoid',
        head: [['City', 'Nights', 'Property (or Similar)', 'Room Plan']],
        body: hotelRows,
        styles: {
            fontSize: 7.3,
            font: activeFont,
            textColor: THEME.inkMid,
            cellPadding: 2.1,
            lineColor: THEME.border,
            lineWidth: 0.25,
            valign: 'middle',
        },
        headStyles: {
            fillColor: THEME.navy,
            textColor: THEME.white,
            font: activeFont,
            fontStyle: 'bold',
            fontSize: 7.4,
            cellPadding: 2.1,
            valign: 'middle',
        },
        alternateRowStyles: { fillColor: THEME.coolTint },
        columnStyles: {
            0: { cellWidth: 38, font: activeFont, fontStyle: 'bold', textColor: THEME.navy },
            1: { cellWidth: 18, halign: 'center' },
            2: { cellWidth: 74 },
            3: { cellWidth: 52, halign: 'center' },
        },
        didParseCell: (data) => {
            if (data.section === 'head' && (data.column.index === 1 || data.column.index === 3)) {
                data.cell.styles.halign = 'center';
            }
        },
    });
    y = (doc as any).lastAutoTable.finalY + 3.0;

    const fleetSummaryText = `${primaryFleetTitle} — ${fullFleetCircuit} (Est. Total: ${transitMatrix.totalDistanceString})`;
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.1);
    const fleetWrapped = doc.splitTextToSize(fleetSummaryText, contentW - 31);
    const fleetBarH = Math.max(9.0, (fleetWrapped.length * 3.5) + 4.2);

    if (y + fleetBarH <= SAFE_BOTTOM_Y) {
        doc.setFillColor(...THEME.orangeTint);
        doc.setDrawColor(...THEME.orange);
        doc.setLineWidth(0.25);
        doc.roundedRect(margin, y, contentW, fleetBarH, 1.0, 1.0, 'FD');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.1);
        doc.setTextColor(...THEME.orangeDeep);
        doc.text('FLEET ROUTE:', margin + 3.5, y + 5.2);
        doc.setFont(activeFont, 'normal');
        doc.setTextColor(...THEME.ink);
        doc.text(fleetWrapped, margin + 27.5, y + 5.2);
    }

    // =========================================================================
    // PAGE 2: INCLUSIONS, UPGRADES, INSTANT UPI PAYMENT & QUICK SIGN-OFF
    // =========================================================================
    y = tools.startNewPage();
    y = tools.drawSectionHeading('Inclusions, Pricing & Instant Booking', y);

    // 1. Compact Side-by-Side Inclusions & Exclusions
    const colW = (contentW - 4) / 2;
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.3);
    const measureList = (list: string[]) => {
        let h = 0;
        const wrapped = list.slice(0, 7).map((item) => {
            const lines = doc.splitTextToSize(item, colW - 11);
            h += (lines.length * 3.2) + 1.6;
            return lines;
        });
        return { wrapped, h };
    };
    const incM = measureList(activeInclusions);
    const excM = measureList(activeExclusions);
    const incExcH = Math.max(incM.h, excM.h) + 11.5;

    doc.setFillColor(...THEME.forestTint);
    doc.setDrawColor(...THEME.forestBorder);
    doc.roundedRect(margin, y, colW, incExcH, 1.3, 1.3, 'FD');
    doc.setFillColor(...THEME.forest);
    doc.roundedRect(margin, y, colW, 7.2, 1.3, 1.3, 'F');
    doc.rect(margin, y + 4.5, colW, 2.7, 'F');
    drawCheckIcon(doc, margin + 3.8, y + 3.0, THEME.white);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...THEME.white);
    doc.text('INCLUDED IN QUOTE', margin + 8.5, y + 4.8);

    let iy = y + 10.6;
    incM.wrapped.forEach((lines) => {
        drawCheckIcon(doc, margin + 3.5, iy - 1.4, THEME.forest);
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.3);
        doc.setTextColor(...THEME.ink);
        doc.text(lines, margin + 8.0, iy);
        iy += (lines.length * 3.2) + 1.6;
    });

    const exX = margin + colW + 4;
    doc.setFillColor(...THEME.coolTint);
    doc.setDrawColor(...THEME.border);
    doc.roundedRect(exX, y, colW, incExcH, 1.3, 1.3, 'FD');
    doc.setFillColor(...THEME.navy);
    doc.roundedRect(exX, y, colW, 7.2, 1.3, 1.3, 'F');
    doc.rect(exX, y + 4.5, colW, 2.7, 'F');
    drawCrossIcon(doc, exX + 3.8, y + 2.9, THEME.orange);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...THEME.white);
    doc.text('NOT INCLUDED', exX + 8.2, y + 4.8);

    let ey = y + 10.6;
    excM.wrapped.forEach((lines) => {
        drawCrossIcon(doc, exX + 3.8, ey - 1.4, THEME.inkMuted);
        doc.setFont(activeFont, 'normal');
        doc.setFontSize(7.3);
        doc.setTextColor(...THEME.inkMid);
        doc.text(lines, exX + 8.0, ey);
        ey += (lines.length * 3.2) + 1.6;
    });
    y += incExcH + 5.0;

    // 2. Optional Upgrades Strip
    if (showOptionalUpgrades && optServices.length > 0) {
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(8.4);
        doc.setTextColor(...THEME.navy);
        doc.text('Optional Upgrades & Add-ons', margin, y);
        y += 2.6;

        autoTable(doc, {
            startY: y,
            margin: { left: margin, right: margin },
            theme: 'grid',
            pageBreak: 'avoid',
            head: [['Optional Service', 'Rate']],
            body: optServices,
            styles: {
                fontSize: 7.3,
                font: activeFont,
                textColor: THEME.inkMid,
                cellPadding: 2.0,
                lineColor: THEME.border,
                lineWidth: 0.25,
                valign: 'middle',
            },
            headStyles: {
                fillColor: THEME.navy,
                textColor: THEME.white,
                font: activeFont,
                fontStyle: 'bold',
                fontSize: 7.4,
                cellPadding: 2.0,
                valign: 'middle',
            },
            alternateRowStyles: { fillColor: THEME.coolTint },
            columnStyles: {
                0: { cellWidth: 'auto' },
                1: { cellWidth: 46, halign: 'center', font: activeFont, fontStyle: 'bold', textColor: THEME.orangeDeep },
            },
            didParseCell: (data) => {
                if (data.section === 'head' && data.column.index === 1) data.cell.styles.halign = 'center';
            },
        });
        y = (doc as any).lastAutoTable.finalY + 5.0;
    }

    // 3. Instant Payment Hub (Bank + Big Copyable UPI ID + QR)
    const expBankRaw = [
        { label: 'Bank Name:', value: bankName, bold: false },
        { label: 'Beneficiary:', value: bankAccountName, bold: false },
        { label: 'Account No:', value: bankAccountNumber, bold: true },
        { label: 'IFSC Code:', value: bankIfsc, bold: true },
        { label: 'UPI ID:', value: upiId, bold: true },
    ];
    const expBankMaxW = Math.max(70, contentW - 68);
    const expBankMeasured = expBankRaw.map((bd) => {
        doc.setFont(activeFont, bd.bold ? 'bold' : mediumStyle);
        doc.setFontSize(7.4);
        const valLines = doc.splitTextToSize(bd.value, expBankMaxW);
        return { ...bd, valLines, rowH: (valLines.length * 3.5) + 1.2 };
    });
    const payH = Math.max(36, expBankMeasured.reduce((acc, r) => acc + r.rowH, 13.0) + 2.5);
    y = tools.ensureSpace(y, payH + 5.0);

    doc.setFillColor(...THEME.white);
    doc.setDrawColor(...THEME.navy);
    doc.setLineWidth(0.35);
    doc.roundedRect(margin, y, contentW, payH, 1.5, 1.5, 'FD');

    doc.setFillColor(...THEME.navy);
    doc.roundedRect(margin, y, contentW, 7.6, 1.5, 1.5, 'F');
    doc.rect(margin, y + 4.5, contentW, 3.1, 'F');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(8.0);
    doc.setTextColor(...THEME.white);
    doc.text('INSTANT BOOKING PAYMENT HUB', margin + 4.5, y + 5.2);

    let curExpBankY = y + 13.0;
    expBankMeasured.forEach((bd) => {
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.inkMuted);
        doc.text(bd.label, margin + 5.0, curExpBankY);
        doc.setFont(activeFont, bd.bold ? 'bold' : mediumStyle);
        doc.setTextColor(...(bd.bold ? THEME.orangeDeep : THEME.navy));
        doc.text(bd.valLines, margin + 32.0, curExpBankY);
        curExpBankY += bd.rowH;
    });

    if (bankQrBase64) {
        try {
            const qrSize = 21.5;
            const qrX = margin + contentW - qrSize - 5.5;
            const qrY = y + 9.2;
            doc.setFillColor(...THEME.coolTint);
            doc.setDrawColor(...THEME.border);
            doc.roundedRect(qrX - 1.2, qrY - 0.6, qrSize + 2.4, qrSize + 4.8, 1.0, 1.0, 'FD');
            doc.addImage(bankQrBase64, 'JPEG', qrX, qrY, qrSize, qrSize, undefined, 'FAST');
            doc.setFont(activeFont, 'bold');
            doc.setFontSize(6.2);
            doc.setTextColor(...THEME.navy);
            doc.text('Scan & Pay via UPI', qrX + (qrSize / 2), qrY + qrSize + 2.8, { align: 'center' });
        } catch { /* ignore qr */ }
    }
    y += payH + 5.0;

    // 4. Compact Cancellation & Key Rules Row
    const expToneMap = {
        emerald: THEME.forest,
        ocean: THEME.navy,
        amber: THEME.orangeDeep,
        rose: THEME.roseDeep,
    } as const;
    const termCount = cancellationTiers.length;
    const termGap = 2;
    const termW = (contentW - (termGap * (termCount - 1))) / termCount;
    const termH = 14.5;
    cancellationTiers.forEach((ct, cIdx) => {
        const cx = margin + (cIdx * (termW + termGap));
        const col = expToneMap[ct.tone] || THEME.navy;
        doc.setFillColor(...THEME.coolTint);
        doc.setDrawColor(...THEME.border);
        doc.roundedRect(cx, y, termW, termH, 1.1, 1.1, 'FD');
        doc.setFillColor(col[0], col[1], col[2]);
        doc.rect(cx + 3, y + 1.0, termW - 6, 0.65, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(6.6);
        doc.setTextColor(...THEME.inkMuted);
        doc.text(ct.windowLabel, cx + (termW / 2), y + 5.4, { align: 'center', maxWidth: termW - 4 });
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.6);
        doc.setTextColor(col[0], col[1], col[2]);
        doc.text(ct.feeLabel, cx + (termW / 2), y + 11.2, { align: 'center', maxWidth: termW - 4 });
    });
    y += termH + 3.5;

    const paymentLine = paymentSchedule.map((p) => `${p.title}: ${p.description}`).join('   |   ');
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.0);
    doc.setTextColor(...THEME.inkMid);
    const termsSummaryLines = doc.splitTextToSize(
        `Payment Schedule: ${paymentLine}  •  Original Govt Photo ID mandatory at hotel check-in.`,
        contentW
    );
    doc.text(termsSummaryLines, margin, y + 2.5);
    y += (termsSummaryLines.length * 3.3) + 5.5;

    // 5. Direct Specialist Contact & Quick Acceptance Sign-Off
    const signBoxW = (contentW - 4) / 2;
    const signBoxH = 28;
    y = tools.ensureSpace(y, signBoxH + 10);

    doc.setFillColor(...THEME.coolTint);
    doc.setDrawColor(...THEME.border);
    doc.roundedRect(margin, y, signBoxW, signBoxH, 1.3, 1.3, 'FD');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...THEME.orangeDeep);
    doc.text('YOUR SHRAWELLO TRAVEL SPECIALIST', margin + 4.5, y + 5.4);
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(9.8);
    doc.setTextColor(...THEME.navy);
    doc.text(specialistName, margin + 4.5, y + 11.5);
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(7.3);
    doc.setTextColor(...THEME.inkMid);
    doc.text(`${specialistRole}  •  ${brandName}`, margin + 4.5, y + 16.5, { maxWidth: signBoxW - 9 });
    doc.setFont(activeFont, 'normal');
    doc.text(`Call / WhatsApp: ${specialistPhone}`, margin + 4.5, y + 21.4);
    doc.text(`${specialistEmail}  |  ${brandWebsite}`, margin + 4.5, y + 25.5);

    const clientX = margin + signBoxW + 4;
    doc.setFillColor(...THEME.coolTint);
    doc.setDrawColor(...THEME.border);
    doc.roundedRect(clientX, y, signBoxW, signBoxH, 1.3, 1.3, 'FD');
    doc.setFont(activeFont, 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...THEME.navy);
    doc.text('CLIENT QUOTE APPROVAL', clientX + 4.5, y + 5.4);
    doc.setFont(activeFont, mediumStyle);
    doc.setFontSize(7.5);
    doc.setTextColor(...THEME.inkMid);
    doc.text(`Guest: ${clientGreetingName}`, clientX + 4.5, y + 11.5);
    doc.setFont(activeFont, 'normal');
    doc.setFontSize(7.3);
    doc.text('Signature:', clientX + 4.5, y + 18.5);
    doc.setDrawColor(...THEME.inkMuted);
    doc.setLineWidth(0.3);
    doc.line(clientX + 24.0, y + 18.9, clientX + signBoxW - 5.0, y + 18.9);
    doc.text('Date:', clientX + 4.5, y + 24.6);
    doc.line(clientX + 24.0, y + 25.0, clientX + signBoxW - 5.0, y + 25.0);

    y += signBoxH + 4.5;
    if (y + 11 <= SAFE_BOTTOM_Y) {
        doc.setFillColor(...THEME.navy);
        doc.roundedRect(margin, y, contentW, 10.5, 1.2, 1.2, 'F');
        doc.setFont(activeFont, 'bold');
        doc.setFontSize(7.4);
        doc.setTextColor(...THEME.white);
        doc.text(
            `Reply on WhatsApp (${specialistPhone}) or Email (${specialistEmail}) to lock your dates immediately!`,
            pageW / 2,
            y + 6.5,
            { align: 'center' }
        );
    }

    tools.finalizePageNumbers();
    savePreparedItineraryPdf(ctx, 'Express');
}
