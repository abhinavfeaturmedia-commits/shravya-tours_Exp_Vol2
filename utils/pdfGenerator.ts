import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Proposal, Lead, ProposalOption, MasterHotel, MasterActivity } from '../types';
import { formatTripDuration } from './packageUtils';

const loadLogo = (logoUrl: string = '/logo.png'): Promise<HTMLImageElement | null> => {
    return new Promise((resolve) => {
        if (typeof window === 'undefined') {
            resolve(null);
            return;
        }
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = logoUrl;
    });
};

export const generateProposalPDF = async (proposal: Proposal, lead: Lead, masterHotels: MasterHotel[] = [], masterActivities: MasterActivity[] = []) => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.width;
    const pageHeight = doc.internal.pageSize.height;

    const logoImg = await loadLogo();

    // ─── Header: Luxury Deep Slate Banner with Gold Accent ───
    doc.setFillColor(15, 23, 42); // Slate-900
    doc.rect(0, 0, pageWidth, 44, 'F');

    // Gold accent divider strip
    doc.setFillColor(217, 119, 6); // Amber-600 gold accent
    doc.rect(0, 43, pageWidth, 1.5, 'F');

    // Logo / Branding Monogram
    if (logoImg) {
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(15, 8, 28, 28, 2, 2, 'F');
        doc.addImage(logoImg, "PNG", 16.5, 9.5, 25, 25);

        doc.setTextColor(255, 255, 255);
        doc.setFontSize(15);
        doc.setFont("helvetica", "bold");
        doc.text("SHRAWELLO TRAVEL HUB", 48, 18);
        doc.setFontSize(9);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(203, 213, 225); // Slate-300
        doc.text("AND EVENTS LLP", 48, 23);
        doc.setFontSize(7.5);
        doc.setTextColor(245, 158, 11); // Amber-400
        doc.text("Bespoke Holidays & Curated Experiences", 48, 28);
    } else {
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(18);
        doc.setFont("helvetica", "bold");
        doc.text("SHRAWELLO TRAVEL HUB", 15, 20);
        doc.setFontSize(9);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(203, 213, 225);
        doc.text("AND EVENTS LLP • Bespoke Holidays", 15, 26);
    }

    // Top Right: Quotation & Version Badge
    doc.setTextColor(148, 163, 184); // Slate-400
    doc.setFontSize(8);
    doc.setFont("helvetica", "bold");
    doc.text("EXCLUSIVE QUOTATION", pageWidth - 15, 16, { align: 'right' });

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text(`#${proposal.id}`, pageWidth - 15, 23, { align: 'right' });

    // Version Pill Badge
    const revText = `Version: ${proposal.version || 'v1'}${proposal.revisionNumber && proposal.revisionNumber > 1 ? ` (Rev ${proposal.revisionNumber})` : ''}`;
    doc.setFillColor(79, 70, 229); // Indigo-600
    doc.roundedRect(pageWidth - 62, 27, 47, 6.5, 1.5, 1.5, 'F');
    doc.setFontSize(7.5);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(255, 255, 255);
    doc.text(revText, pageWidth - 38.5, 31.5, { align: 'center' });

    // Revision note if present
    if (proposal.revisionNote) {
        doc.setFontSize(7);
        doc.setFont("helvetica", "italic");
        doc.setTextColor(203, 213, 225);
        doc.text(`Note: ${proposal.revisionNote}`, pageWidth - 15, 38, { align: 'right' });
    }

    let yPos = 52;

    // ─── Proposal Title ───
    doc.setFontSize(16);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(15, 23, 42); // Slate-900
    doc.text(proposal.title, 15, yPos);
    yPos += 7;

    // ─── Executive Metadata Cards (Side-by-Side) ───
    const cardWidth = (pageWidth - 36) / 2;
    const cardHeight = 30;

    // Card A: Prepared For
    doc.setFillColor(248, 250, 252); // Slate-50
    doc.setDrawColor(226, 232, 240); // Slate-200
    doc.roundedRect(15, yPos, cardWidth, cardHeight, 2, 2, 'FD');

    // Accent tag
    doc.setFillColor(79, 70, 229); // Indigo
    doc.rect(15, yPos, 3, cardHeight, 'F');

    doc.setFontSize(7.5);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(99, 102, 241); // Indigo-500
    doc.text("PREPARED EXCLUSIVELY FOR", 22, yPos + 6);

    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(15, 23, 42);
    doc.text(lead.name || 'Valued Client', 22, yPos + 13);

    doc.setFontSize(8.5);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(100, 116, 139); // Slate-500
    if (lead.phone) doc.text(`Phone: ${lead.phone}`, 22, yPos + 19);
    if (lead.email) doc.text(`Email: ${lead.email}`, 22, yPos + 24);

    // Card B: Tour Overview
    const cardBX = 15 + cardWidth + 6;
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(cardBX, yPos, cardWidth, cardHeight, 2, 2, 'FD');

    doc.setFillColor(217, 119, 6); // Amber
    doc.rect(cardBX, yPos, 3, cardHeight, 'F');

    doc.setFontSize(7.5);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(217, 119, 6);
    doc.text("TRIP SPECIFICATIONS", cardBX + 7, yPos + 6);

    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(15, 23, 42);
    doc.text(`Destination: ${lead.destination || 'Custom Journey'}`, cardBX + 7, yPos + 13);

    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(100, 116, 139);
    const validUntilStr = proposal.validUntil ? new Date(proposal.validUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '7 Days from issue';
    doc.text(`Valid Until: ${validUntilStr}`, cardBX + 7, yPos + 19);
    doc.text(`Status: ${proposal.status || 'Draft'} • ${proposal.options.length} Option Tier${proposal.options.length > 1 ? 's' : ''}`, cardBX + 7, yPos + 24);

    yPos += cardHeight + 10;

    // ─── Multi-Tier Quick Comparison Matrix (if more than 1 option) ───
    if (proposal.options.length > 1) {
        doc.setFontSize(11);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text("Executive Tier Comparison Matrix", 15, yPos);
        yPos += 4;

        const comparisonRows = proposal.options.map((opt, i) => {
            const hotelPreviews = opt.hotels.map(hId => {
                const h = masterHotels.find(mh => mh.id === hId);
                return h ? `${h.name} (${h.rating}★)` : hId;
            }).join(', ') || 'Hotels on request';

            const inclusionSummary = opt.inclusions.slice(0, 2).join('; ') + (opt.inclusions.length > 2 ? ` (+${opt.inclusions.length - 2} more)` : '');

            return [
                opt.name,
                opt.hotelStarRating || opt.tier || `Tier ${i + 1}`,
                hotelPreviews,
                inclusionSummary,
                `Rs. ${opt.price.toLocaleString('en-IN')}`
            ];
        });

        autoTable(doc, {
            startY: yPos,
            margin: { left: 15, right: 15 },
            head: [['Package Option', 'Category', 'Accommodation Preview', 'Key Inclusions', 'Total Investment']],
            body: comparisonRows,
            theme: 'grid',
            headStyles: {
                fillColor: [30, 41, 59], // Slate-800
                textColor: [255, 255, 255],
                fontStyle: 'bold',
                fontSize: 8,
                cellPadding: 3
            },
            styles: {
                fontSize: 8,
                cellPadding: 3.5,
                valign: 'middle'
            },
            columnStyles: {
                0: { cellWidth: 32, fontStyle: 'bold', textColor: [79, 70, 229] },
                1: { cellWidth: 26, fontStyle: 'bold' },
                2: { cellWidth: 55 },
                3: { cellWidth: 'auto' },
                4: { cellWidth: 32, fontStyle: 'bold', halign: 'right', textColor: [16, 185, 129] }
            }
        });

        // @ts-ignore
        yPos = doc.lastAutoTable.finalY + 12;
    }

    // ─── Detailed Options Breakdown ───
    proposal.options.forEach((option, index) => {
        // Page break if near bottom
        if (yPos > pageHeight - 65) {
            doc.addPage();
            yPos = 20;
        }

        // Option Section Header Card
        doc.setFillColor(241, 245, 249); // Slate-100
        doc.roundedRect(15, yPos, pageWidth - 30, 16, 2, 2, 'F');

        // Color tag based on tier
        const isLuxury = (option.tier === 'Luxury' || option.hotelStarRating === '5 Star');
        const isDeluxe = (option.tier === 'Deluxe' || option.hotelStarRating === '4 Star');
        doc.setFillColor(isLuxury ? 217 : isDeluxe ? 79 : 100, isLuxury ? 119 : isDeluxe ? 70 : 116, isLuxury ? 6 : isDeluxe ? 229 : 139);
        doc.rect(15, yPos, 4, 16, 'F');

        // Option Name & Tier Badge
        doc.setFontSize(11);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(option.name, 23, yPos + 10.5);

        // Tier / Star rating pill
        const tierLabel = option.hotelStarRating || option.tier || `Option ${index + 1}`;
        doc.setFontSize(7.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(79, 70, 229);
        doc.text(`[ ${tierLabel.toUpperCase()} ]`, 23 + doc.getTextWidth(option.name) + 5, yPos + 10.5);

        // Price Tag
        doc.setFontSize(13);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(15, 23, 42);
        doc.text(`Rs. ${option.price.toLocaleString('en-IN')}`, pageWidth - 20, yPos + 11, { align: 'right' });

        yPos += 20;

        // Content Resolution
        const hotelNames = option.hotels.map(hId => {
            const h = masterHotels.find(mh => mh.id === hId);
            return h ? `• ${h.name} (${h.rating} Star)` : `• ${hId}`;
        });

        const activityNames = (option.activities || []).map(aId => {
            const a = masterActivities.find(ma => ma.id === aId);
            return a ? `• ${a.name} (${a.duration || 'Half Day'})` : `• ${aId}`;
        });

        const inclusions = (option.inclusions || []).map(i => `✓ ${i}`);
        const exclusions = (option.exclusions || []).map(e => `✕ ${e}`);

        const bodyRows: string[][] = [];

        if (hotelNames.length > 0) {
            bodyRows.push(['Accommodation', hotelNames.join('\n')]);
        }
        if (activityNames.length > 0) {
            bodyRows.push(['Sightseeing & Experiences', activityNames.join('\n')]);
        }
        if (inclusions.length > 0) {
            bodyRows.push(['Package Inclusions', inclusions.join('\n')]);
        }
        if (exclusions.length > 0) {
            bodyRows.push(['Exclusions', exclusions.join('\n')]);
        }

        autoTable(doc, {
            startY: yPos,
            margin: { left: 15, right: 15 },
            head: [],
            body: bodyRows,
            theme: 'grid',
            styles: { fontSize: 8.5, cellPadding: 3.5, valign: 'top' },
            columnStyles: {
                0: { cellWidth: 45, fontStyle: 'bold', textColor: [30, 41, 59], fillColor: [248, 250, 252] },
                1: { cellWidth: 'auto', textColor: [51, 65, 85] }
            },
        });

        // @ts-ignore
        yPos = doc.lastAutoTable.finalY + 10;
    });

    // ─── Footer on Every Page ───
    const pageCount = doc.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setDrawColor(226, 232, 240);
        doc.line(15, pageHeight - 14, pageWidth - 15, pageHeight - 14);

        doc.setFontSize(7.5);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(148, 163, 184); // Slate-400
        doc.text("Shrawello Travel Hub and Events LLP • Pune, MH • Tel: +91 80109 55675 • shrawello@gmail.com", 15, pageHeight - 9);
        doc.text(`Page ${i} of ${pageCount}`, pageWidth - 15, pageHeight - 9, { align: 'right' });
    }

    doc.save(`Quotation_${(lead.name || 'Client').replace(/\s+/g, '_')}_${proposal.version || 'v1'}_${proposal.id}.pdf`);
};

export const generateProformaInvoice = async (proposal: Proposal, optionId: string, lead: Lead) => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.width;
    const option = proposal.options.find(o => o.id === optionId);

    if (!option) return;

    // --- Company Data ---
    const company = {
        name: "Shrawello Travel Hub and Events LLP",
        addressLine1: "A508, Wisteria, Patil Nagar,",
        addressLine2: "Chikhali, PCMC, Pune, MH - 411062",
        phone: "+91 80109 55675",
        email: "shrawello@gmail.com",
        gstin: "27BKSPK0858C1Z6", // Updated Validation
        bank: {
            name: "KOTAK MAHINDRA BANK",
            accountName: "SHRAWELLO TRAVELHUB AND EVENTS LLP",
            accountNo: "4054789256",
            ifsc: "KKBK0002119",
            branch: "Pune"
        }
    };

    // --- Calculations (Assuming 5% GST Inclusive) ---
    const gstRate = 5;
    const totalPrice = option.price;
    const taxableValue = totalPrice / (1 + gstRate / 100);
    const gstAmount = totalPrice - taxableValue;
    const cgst = gstAmount / 2;
    const sgst = gstAmount / 2;

    // --- Header ---
    doc.setFillColor(255, 255, 255);
    doc.setFontSize(22);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(0, 0, 0);
    doc.text("PROFORMA INVOICE", pageWidth - 15, 25, { align: 'right' });

    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(100, 100, 100);
    doc.text(`Date: ${new Date().toLocaleDateString()}`, pageWidth - 15, 33, { align: 'right' });
    doc.text(`Ref No: PI-${proposal.id.slice(-6).toUpperCase()}`, pageWidth - 15, 38, { align: 'right' });

    // Logo Placeholder or Text
    const logoImg = await loadLogo();
    if (logoImg) {
        doc.addImage(logoImg, "PNG", 15, 12, 30, 28.5);
    } else {
        doc.setFontSize(18);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(88, 28, 135);
        doc.text(company.name, 15, 25);
    }

    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(0, 0, 0);
    doc.text(company.addressLine1, 15, 32);
    doc.text(company.addressLine2, 15, 36);
    doc.text(`Phone: ${company.phone}`, 15, 40);
    doc.text(`Email: ${company.email}`, 15, 44);
    doc.text(`GSTIN: ${company.gstin}`, 15, 48);

    doc.setDrawColor(200, 200, 200);
    doc.line(15, 55, pageWidth - 15, 55);

    // Bill To
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("Bill To:", 15, 65);

    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(lead.name, 15, 71);
    if (lead.email) doc.text(lead.email, 15, 76);
    if (lead.phone) doc.text(lead.phone, 15, 81);
    doc.text(`Place of Supply: ${lead.location || 'State Code 00'}`, 15, 86);

    // --- Table ---
    autoTable(doc, {
        startY: 95,
        head: [['S.No', 'Description', 'HSN/SAC', 'Taxable Val', 'CGST (2.5%)', 'SGST (2.5%)', 'Total']],
        body: [[
            '1',
            `Tour Package: ${proposal.title}\nOption: ${option.name}`,
            '998555', // Tour Operator Service
            taxableValue.toFixed(2),
            cgst.toFixed(2),
            sgst.toFixed(2),
            totalPrice.toLocaleString('en-IN')
        ]],
        foot: [[
            '', 'Total', '', taxableValue.toFixed(2), cgst.toFixed(2), sgst.toFixed(2), `INR ${totalPrice.toLocaleString('en-IN')}`
        ]],
        theme: 'grid',
        headStyles: { fillColor: [88, 28, 135], textColor: 255, halign: 'center' },
        bodyStyles: { valign: 'middle', halign: 'center' },
        footStyles: { fillColor: [243, 244, 246], textColor: 0, fontStyle: 'bold', halign: 'center' },
        columnStyles: {
            1: { halign: 'left', cellWidth: 60 }
        }
    });

    // --- Bank Details ---
    // @ts-ignore
    let yPos = doc.lastAutoTable.finalY + 15;

    doc.setFillColor(243, 244, 246);
    doc.roundedRect(15, yPos, pageWidth / 2, 45, 3, 3, 'F');

    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text("Bank Details:", 20, yPos + 8);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    yPos += 14;
    doc.text(`Account Name: ${company.bank.accountName}`, 20, yPos);
    doc.text(`Bank Name: ${company.bank.name}`, 20, yPos + 5);
    doc.text(`Account Number: ${company.bank.accountNo}`, 20, yPos + 10);
    doc.text(`IFSC Code: ${company.bank.ifsc}`, 20, yPos + 15);
    doc.text(`Branch: ${company.bank.branch}`, 20, yPos + 20);

    // --- Terms ---
    // @ts-ignore
    yPos = doc.lastAutoTable.finalY + 15;
    const termsX = pageWidth / 2 + 20;

    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text("Terms & Conditions:", termsX, yPos + 8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text("1. This is a computer generated invoice.", termsX, yPos + 14);
    doc.text("2. 100% Advance payment required.", termsX, yPos + 19);
    doc.text("3. Non-refundable as per policy.", termsX, yPos + 24);

    // Footer
    const pageHeight = doc.internal.pageSize.height;
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 150);
    doc.text("Thank you for choosing Shrawello Travel Hub and Events LLP!", pageWidth / 2, pageHeight - 15, { align: 'center' });

    doc.save(`Proforma_${lead.name.replace(/\s+/g, '_')}_${proposal.id}.pdf`);
};

export const generateBookingInvoice = async (booking: any, customer: any) => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.width;

    // --- Mock Company Data ---
    const company = {
        name: "Shrawello Travel Hub and Events LLP",
        addressLine1: "A508, Wisteria, Patil Nagar,",
        addressLine2: "Chikhali, PCMC, Pune, MH - 411062",
        phone: "+91 80109 55675",
        email: "shrawello@gmail.com",
        gstin: "27BKSPK0858C1Z6",
        bank: {
            name: "KOTAK MAHINDRA BANK",
            accountName: "SHRAWELLO TRAVELHUB AND EVENTS LLP",
            accountNo: "4054789256",
            ifsc: "KKBK0002119",
            branch: "Pune"
        }
    };

    // --- Header ---
    doc.setFillColor(255, 255, 255);
    doc.setFontSize(22);
    doc.setFont("helvetica", "bold");
    doc.text("INVOICE", pageWidth - 15, 25, { align: 'right' });

    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(`Invoice No: ${booking.invoiceNo || 'DRAFT'}`, pageWidth - 15, 33, { align: 'right' });
    doc.text(`Date: ${new Date(booking.date).toLocaleDateString()}`, pageWidth - 15, 38, { align: 'right' });

    // Company Info
    const logoImg = await loadLogo();
    if (logoImg) {
        doc.addImage(logoImg, "PNG", 15, 12, 30, 28.5);
    } else {
        doc.setFontSize(18);
        doc.setFont("helvetica", "bold");
        doc.text(company.name, 15, 25);
    }
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.text(company.addressLine1, 15, 32);
    doc.text(company.addressLine2, 15, 36);
    doc.text(`Phone: ${company.phone}`, 15, 40);
    doc.text(`Email: ${company.email}`, 15, 44);
    doc.text(`GSTIN: ${company.gstin}`, 15, 48);

    doc.line(15, 55, pageWidth - 15, 55);

    // Bill To
    doc.setFontSize(11);
    doc.setFont("helvetica", "bold");
    doc.text("Bill To:", 15, 65);
    doc.setFont("helvetica", "normal");
    doc.text(customer?.name || booking.customer || 'Valued Customer', 15, 71);
    if (customer?.email || booking.email) doc.text(customer?.email || booking.email, 15, 76);
    if (customer?.phone || booking.phone) doc.text(customer?.phone || booking.phone, 15, 81);
    doc.text(`Place of Supply: ${customer?.location || 'State Code 00'}`, 15, 86);

    // --- Table ---
    autoTable(doc, {
        startY: 95,
        head: [['S.No', 'Description', 'HSN/SAC', 'Taxable Val', 'GST (5%)', 'Total']],
        body: [[
            '1',
            `Booking Ref: ${booking.title}`,
            '996601',
            (booking.amount / 1.05).toFixed(2),
            (booking.amount - (booking.amount / 1.05)).toFixed(2),
            booking.amount.toLocaleString('en-IN')
        ]],
        foot: [[
            '', 'Total', '', '', '', `INR ${booking.amount.toLocaleString('en-IN')}`
        ]],
        theme: 'grid',
        headStyles: { fillColor: [88, 28, 135], textColor: 255 },
        footStyles: { fillColor: [243, 244, 246], textColor: 0, fontStyle: 'bold' }
    });

    // --- Bank Details ---
    // @ts-ignore
    let yPos = doc.lastAutoTable.finalY + 15;

    doc.setFontSize(10);
    doc.setFont("helvetica", "bold");
    doc.text("Bank Details:", 15, yPos);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    yPos += 6;
    doc.text(`Account Name: ${company.bank.accountName}`, 15, yPos);
    doc.text(`Bank Name: ${company.bank.name}`, 15, yPos + 5);
    doc.text(`Account Number: ${company.bank.accountNo}`, 15, yPos + 10);
    doc.text(`IFSC Code: ${company.bank.ifsc}`, 15, yPos + 15);

    // --- Footer ---
    doc.save(`Invoice_${booking.invoiceNo || booking.id}.pdf`);
};

const cleanText = (val: any): string => {
    if (val === null || val === undefined) return '';
    let str = String(val);
    // Standardize bullet points
    str = str.replace(/[\u2022\u2023\u25E6\u2043\u2219]/g, "• ");
    // Convert markdown bold, italic, strikethrough, code cleanly
    str = str.replace(/\*\*(.*?)\*\*/g, "$1");
    str = str.replace(/\*(.*?)\*/g, "$1");
    str = str.replace(/~~(.*?)~~/g, "$1");
    str = str.replace(/`([^`]+)`/g, "$1");
    // Normalize blockquotes
    str = str.replace(/^>\s*/gm, "“ ");
    // Strip non-printable characters while preserving newlines, spaces and clean symbols
    return str.replace(/[^\x20-\x7E\n\r•“”]/g, "").trim();
};

export function numberToWords(amount: number): string {
    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    
    const num = Math.floor(amount);
    const paise = Math.round((amount - num) * 100);
    
    if (num === 0 && paise === 0) return 'Zero Rupees Only';
    
    const convert = (x: number): string => {
        if (x < 20) return ones[x];
        if (x < 100) return tens[Math.floor(x/10)] + (x%10 ? ' ' + ones[x%10] : '');
        if (x < 1000) return ones[Math.floor(x/100)] + ' Hundred' + (x%100 ? ' ' + convert(x%100) : '');
        if (x < 100000) return convert(Math.floor(x/1000)) + ' Thousand' + (x%1000 ? ' ' + convert(x%1000) : '');
        if (x < 10000000) return convert(Math.floor(x/100000)) + ' Lakh' + (x%100000 ? ' ' + convert(x%100000) : '');
        return convert(Math.floor(x/10000000)) + ' Crore' + (x%10000000 ? ' ' + convert(x%10000000) : '');
    };
    
    let words = convert(num) + ' Rupees';
    if (paise > 0) {
        words += ' and ' + convert(paise) + ' Paise';
    }
    return words + ' Only';
}

const parseDaysKm = (val: string | number | undefined | null): number => {
    if (val === undefined || val === null) return 1;
    const str = String(val).trim();
    if (!str) return 1;
    const match = str.match(/[\d.]+/);
    if (match) {
        const num = parseFloat(match[0]);
        return !isNaN(num) && num > 0 ? num : 1;
    }
    return 1;
};

// Formats unit rates: shows decimals up to 2 places if present (e.g. 12.5 -> "12.5", 12.75 -> "12.75"), or clean integers (e.g. 13 -> "13", 2500 -> "2,500")
const formatRate = (rate: number): string => {
    const num = Number(rate) || 0;
    return num % 1 === 0
        ? num.toLocaleString('en-IN')
        : num.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
};

// Formats monetary amounts: shows whole rupees cleanly (e.g. 3,750), or exactly 2 decimal places if paise exist (e.g. 3,750.50)
// Formats location-agnostic calendar dates (YYYY-MM-DD) safely without timezone drift
const formatPdfCalendarDate = (val: string | Date | null | undefined): string => {
    if (!val) return '';
    if (typeof val === 'string') {
        const match = val.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (match) {
            const yr = parseInt(match[1], 10);
            const mo = parseInt(match[2], 10) - 1;
            const da = parseInt(match[3], 10);
            return new Date(yr, mo, da).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        }
    }
    const d = new Date(val);
    return isNaN(d.getTime()) ? String(val) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const formatAmount = (val: number): string => {
    const num = Number(val) || 0;
    return num % 1 === 0
        ? num.toLocaleString('en-IN')
        : num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

export const generateTrueInvoicePDF = async (
    docData: any,
    items: any[],
    company: any,
    finance: any,
    customFields?: { label: string; amount: number; is_deduction: boolean }[],
    fieldLabels?: Record<string, string>,
    options?: { returnBlob?: boolean }
) => {
    // ── Load UPI QR Code Asynchronously ──
    const loadQrCode = (upiId: string, amount: number, customQr?: string): Promise<HTMLImageElement | null> => {
        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            if (customQr) {
                img.src = customQr;
            } else {
                const upiUrl = `upi://pay?pa=${upiId}&pn=Shrawello%20Travel%20Hub&am=${amount}`;
                img.src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(upiUrl)}`;
            }
        });
    };

    const finalTotal = Number(docData.total_amount) || 0;
    const qrAdvanceReceived = Number(docData.advance_received || 0);
    const qrAmountPaid = Number(docData.amount_paid || 0);
    const qrBalanceDue = finalTotal - (qrAmountPaid + qrAdvanceReceived);
    const qrAmount = Math.max(0, qrBalanceDue);
    const qrImageObj = await loadQrCode(finance?.upiId || 'shrawello@kotak', qrAmount, finance?.upiQrImage);

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.width;
    const pageHeight = doc.internal.pageSize.height;

    const isProforma = docData.document_type === 'Proforma';
    const isQuote = docData.document_type === 'Quotation';
    const isCreditNote = docData.document_type === 'CreditNote' || docData.document_type === 'Credit Note';
    const prefix = isCreditNote ? (finance?.creditNotePrefix || 'CN') : (finance?.invoicePrefix || (isProforma ? 'PI' : isQuote ? 'QT' : 'ST'));
    
    // Official GST Invoice Number (Rule 46)
    const invNoStr = docData.invoice_no
        ? docData.invoice_no
        : (docData.status === 'Draft' || !docData.id ? 'DRAFT' : `${prefix}-${String(docData.id).slice(0, 6).toUpperCase()}`);
    
    const hasDueDate = !!docData.due_date && !isCreditNote;
    const copyType = docData.copy_type || 'ORIGINAL FOR RECIPIENT';

    // ── FIX #19: Bottom stripe helper — called on EVERY page ──
    const drawBottomStripe = () => {
        doc.setFillColor(9, 28, 59);
        doc.rect(0, pageHeight - 3, pageWidth * 0.7, 3, 'F');
        doc.setFillColor(242, 98, 34);
        doc.rect(pageWidth * 0.7, pageHeight - 3, pageWidth * 0.3, 3, 'F');
    };

    // ── FIX #18: Compact continuation header for page 2+ ──
    const drawCompactHeader = () => {
        doc.setFillColor(255, 255, 255);
        
        // Line 1: Shrawello Travel Hub
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.setTextColor(242, 98, 34); // Orange
        doc.text("Shrawello", 15, 9);
        const shWidth = doc.getTextWidth("Shrawello");
        
        doc.setTextColor(9, 28, 59); // Navy
        doc.text(" Travel Hub", 15 + shWidth, 9);

        // Line 2: and Events LLP
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139); // Slate Gray
        doc.text("and Events LLP", 15, 13);

        // Right-aligned: Document ID and Continued indicator
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
        doc.setTextColor(148, 163, 184);
        doc.text(`${invNoStr}  ·  Continued`, pageWidth - 15, 11.5, { align: 'right' });

        // Underline divider
        doc.setDrawColor(242, 98, 34);
        doc.setLineWidth(0.6);
        doc.line(15, 15, pageWidth - 15, 15);
    };

    // ═══════════════════════════════════════════════════════════
    // PAGE 1 — BRAND HEADER
    // ═══════════════════════════════════════════════════════════
    const logoImg = await loadLogo();
    if (logoImg) {
        doc.addImage(logoImg, "PNG", 15, 12, 30, 28.5);
    } else {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(26);
        doc.setTextColor(242, 98, 34);
        doc.text("SHRAWELLO", 15, 23);
        doc.setTextColor(9, 28, 59);
        doc.text("TRAVEL HUB", 15, 31);

        doc.setFontSize(7.5);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(148, 163, 184);
        doc.text("CORPORATE TRAVEL AND EVENTS", 15, 36);

        doc.setDrawColor(242, 98, 34);
        doc.setLineWidth(1);
        doc.line(15, 39, 45, 39);
    }

    // ── Invoice type label (TAX INVOICE / CREDIT NOTE / PROFORMA INVOICE / QUOTATION / RETAIL INVOICE) ──
    const invoiceTypeLabel = isCreditNote
        ? 'CREDIT NOTE'
        : isProforma
            ? 'PROFORMA INVOICE'
            : isQuote
                ? 'QUOTATION'
                : (docData.is_gst === 0 ? 'RETAIL INVOICE' : 'TAX INVOICE');
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(9, 28, 59);
    doc.text(invoiceTypeLabel, 105, 21, { align: 'center' });

    // Copy Tag (Rule 48 of CGST Rules)
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`(${copyType})`, 105, 25.5, { align: 'center' });

    // ── Meta card ──
    const metaCardH = hasDueDate ? 29 : 24;
    doc.setFillColor(252, 252, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(138, 11, 57, metaCardH, 1.5, 1.5, 'FD');

    let metaY = 15.5;
    
    // Row 1: INVOICE / DOC NO
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    const docNoLabel = isCreditNote ? 'Credit Note No:' : isQuote ? 'Quote No:' : isProforma ? 'Proforma No:' : 'Invoice No:';
    doc.text(docNoLabel, 141, metaY);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(9, 28, 59);
    doc.text(invNoStr.length > 18 ? invNoStr.slice(0, 18) + '…' : invNoStr, 192, metaY, { align: 'right' });
    metaY += 4.5;

    // Row 2: INVOICE DATE
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text("Date:", 141, metaY);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(9, 28, 59);
    doc.text(formatPdfCalendarDate(docData.issue_date || new Date()), 192, metaY, { align: 'right' });
    metaY += 4.5;

    // Row 3: PLACE OF SUPPLY (Rule 46(d))
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text("Place of Supply:", 141, metaY);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.setTextColor(9, 28, 59);
    const posStr = `${docData.place_of_supply || 'Maharashtra'} (${docData.place_of_supply_code || '27'})`;
    doc.text(posStr.length > 20 ? posStr.slice(0, 20) + '…' : posStr, 192, metaY, { align: 'right' });
    metaY += 4.5;

    // Row 4: REVERSE CHARGE (Rule 46(p))
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text("Reverse Charge:", 141, metaY);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.setTextColor(9, 28, 59);
    doc.text(docData.reverse_charge || 'No', 192, metaY, { align: 'right' });

    if (hasDueDate) {
        metaY += 4.5;
        // Row 5: DUE DATE
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
        doc.setTextColor(220, 38, 38); // Highlight red
        doc.text("Due Date:", 141, metaY);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(220, 38, 38);
        doc.text(formatPdfCalendarDate(docData.due_date), 192, metaY, { align: 'right' });
    }

    // ═══════════════════════════════════════════════════════════
    // BILLED BY & BILLED TO CARDS
    // ═══════════════════════════════════════════════════════════
    const cardY = 44;
    const cardWidth = (pageWidth - 30 - 8) / 2; // ~86mm
    const cardHeight = 46;

    // ── BILLED BY ──
    doc.setFillColor(252, 252, 252);
    doc.setDrawColor(241, 245, 249);
    doc.roundedRect(15, cardY, cardWidth, cardHeight, 2, 2, 'FD');

    // Clean Card Header Tag
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(242, 98, 34); // Accent Orange
    doc.text("BILLED BY", 22, cardY + 6);

    // Subtle divider inside card
    doc.setDrawColor(241, 245, 249);
    doc.line(15, cardY + 8.5, 15 + cardWidth, cardY + 8.5);

    // Company Name
    doc.setFontSize(8.5);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(9, 28, 59);
    const compNameRaw = company.companyName || "SHRAWELLO Travel Hub and Events LLP";
    const compNameLines = doc.splitTextToSize(compNameRaw, cardWidth - 14);
    doc.text(compNameLines.slice(0, 2), 22, cardY + 14);
    const compNameShift = (Math.min(compNameLines.length, 2) - 1) * 3.5;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);

    let addrY = cardY + 18 + compNameShift;
    if (company.registeredAddress) {
        company.registeredAddress.split('\n').slice(0, 2).forEach((line: string) => {
            doc.text(line.trim(), 22, addrY);
            addrY += 3.5;
        });
    } else {
        doc.text("Pimpri Chinchwad, Pune,", 22, addrY); addrY += 3.5;
        doc.text("Maharashtra, India - 411062", 22, addrY); addrY += 3.5;
    }

    // GSTIN & PAN Display
    const compGst = company.gstNumber || '27AFXFS7018E1ZH';
    const compPan = 'AFXFS7018E';
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(`GSTIN: ${compGst}   PAN: ${compPan}`, 22, addrY);
    addrY += 3.8;

    // Email & Phone
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text(`Email: ${company.email || "hello@shrawello.com"}`, 22, addrY);
    addrY += 3.5;
    doc.text(`Phone: ${company.phone || "+91 80109 55675"}`, 22, addrY);

    // ── BILLED TO ──
    doc.setFillColor(252, 252, 252);
    doc.setDrawColor(241, 245, 249);
    doc.roundedRect(109, cardY, cardWidth, cardHeight, 2, 2, 'FD');

    // Clean Card Header Tag
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(242, 98, 34); // Accent Orange
    doc.text("BILLED TO", 116, cardY + 6);

    // Subtle divider inside card
    doc.setDrawColor(241, 245, 249);
    doc.line(109, cardY + 8.5, 109 + cardWidth, cardY + 8.5);

    // Client Name
    doc.setFontSize(8.5);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(9, 28, 59);
    const clientNameRaw = cleanText(docData.client_name || 'Valued Customer');
    const clientNameLines = doc.splitTextToSize(clientNameRaw, cardWidth - 14);
    doc.text(clientNameLines.slice(0, 2), 116, cardY + 14);
    const clientNameShift = (Math.min(clientNameLines.length, 2) - 1) * 3.5;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);

    let clientY = cardY + 18 + clientNameShift;
    if (docData.address) {
        const addrLines = doc.splitTextToSize(cleanText(docData.address), cardWidth - 14);
        addrLines.slice(0, 2).forEach((line: string) => {
            doc.text(line.trim(), 116, clientY);
            clientY += 3.5;
        });
    } else {
        doc.text("Address not specified", 116, clientY);
        clientY += 3.5;
    }

    // Email & Phone
    const clientEmail = cleanText(docData.email || "client@email.com");
    doc.text(`Email: ${clientEmail.length > 28 ? clientEmail.substring(0, 28) + '...' : clientEmail}`, 116, clientY);
    clientY += 3.5;
    doc.text(`Phone: ${cleanText(docData.phone || "+91 00000 00000")}`, 116, clientY);

    if (docData.is_gst === 1 && docData.client_gst) {
        clientY += 3.5;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.8);
        doc.setTextColor(100, 116, 139);
        doc.text(`GSTIN: ${cleanText(docData.client_gst.toUpperCase())}`, 116, clientY);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(71, 85, 105);
    }

    // Travel Dates & Pax (pinned to bottom of card)
    const hasValidTravelDate = docData.travel_date_from && !String(docData.travel_date_from).startsWith('1899') && !String(docData.travel_date_from).startsWith('0000');
    if (hasValidTravelDate || docData.travel_dates || docData.adults) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.8);
        doc.setTextColor(9, 28, 59);
        const travelY = cardY + cardHeight - 8;

        // Build travel date label: prefer date range over single legacy date
        let travelLabel = '';
        if (hasValidTravelDate) {
            const rawFrom = String(docData.travel_date_from).split('T')[0];
            const fromDate = formatPdfCalendarDate(rawFrom);
            const hasValidTravelTo = docData.travel_date_to && !String(docData.travel_date_to).startsWith('1899') && !String(docData.travel_date_to).startsWith('0000');
            if (hasValidTravelTo) {
                const rawTo = String(docData.travel_date_to).split('T')[0];
                const toDate = formatPdfCalendarDate(rawTo);
                const diffMs = new Date(rawTo + 'T00:00:00').getTime() - new Date(rawFrom + 'T00:00:00').getTime();
                const nights = Math.max(0, Math.round(diffMs / (1000 * 60 * 60 * 24)));
                const daysLabel = ` (${formatTripDuration({ nights, days: nights + 1 })})`;
                travelLabel = `${fromDate} - ${toDate}${daysLabel}`;
            } else {
                travelLabel = `From: ${fromDate}`;
            }
        } else if (docData.travel_dates) {
            travelLabel = cleanText(docData.travel_dates);
        }

        if (travelLabel) doc.text(`Travel Dates: ${travelLabel}`, 116, travelY);
        doc.text(`Pax: ${docData.adults || 0} Adults, ${docData.children || 0} Children`, 116, travelY + 3.5);
    }

    // ═══════════════════════════════════════════════════════════
    // LINE ITEMS TABLE
    // ═══════════════════════════════════════════════════════════
    let tableHeaders: string[][] = [];
    let tableColStyles: Record<number, any> = {};
    let bodyData: any[] = [];

    // Helper to resolve accurate metrics for an item with robust fallback inference and locked-total preservation
    const resolveItemMetrics = (item: any) => {
        const qty = Math.max(1, Number(item.quantity) || 1);
        let daysKmStr = item.total_days_km ? String(item.total_days_km).trim() : '';
        let daysKm = parseDaysKm(daysKmStr);
        const rate = Number(item.unit_price) || 0;
        const taxRate = docData.is_gst === 1 ? (Number(item.tax_rate) || 0) : 0;
        const storedTax = Number(item.tax_amount) || 0;
        const storedTotal = Number(item.total) || 0;

        // Resilient inference: If daysKmStr is missing/defaulted to 1, but stored item.total or item.tax_amount
        // indicates multi-day/km fare (e.g. total = 26,775 while rate = 17)
        if ((!daysKmStr || daysKm === 1) && storedTotal > 0 && rate > 0) {
            const baseVal = storedTax > 0 ? (storedTotal - storedTax) : (taxRate > 0 ? (storedTotal / (1 + taxRate / 100)) : storedTotal);
            const inferred = Math.round(baseVal / (qty * rate));
            if (inferred > 1) {
                daysKm = inferred;
                const isKm = /km/i.test(item.description || '') || /km/i.test(daysKmStr);
                daysKmStr = `${daysKm}${isKm ? ' Km' : ''}`;
            }
        }

        // Honor persisted line totals on locked/saved records before falling back to qty * daysKm * rate
        const baseAmount = storedTotal > 0
            ? (storedTax > 0 ? (storedTotal - storedTax) : (taxRate > 0 ? (storedTotal / (1 + taxRate / 100)) : storedTotal))
            : (qty * daysKm * rate);
        const taxAmount = storedTax > 0 ? storedTax : (baseAmount * (taxRate / 100));
        const total = storedTotal > 0 ? storedTotal : (baseAmount + taxAmount);

        return {
            qty,
            daysKmStr: daysKmStr || '1',
            daysKm,
            rate,
            taxRate,
            baseAmount,
            taxAmount,
            total
        };
    };

    const totalQtyDays = items.reduce((acc, item) => acc + resolveItemMetrics(item).daysKm, 0);
    const calculatedSubtotal = items.reduce((acc, item) => acc + resolveItemMetrics(item).baseAmount, 0);
    const calculatedTaxTotal = items.reduce((acc, item) => acc + resolveItemMetrics(item).taxAmount, 0);

    const subtotalAmount = Number(docData.subtotal) > 0 ? Number(docData.subtotal) : calculatedSubtotal;
    const totalTaxAmt = Number(docData.tax_total) > 0 ? Number(docData.tax_total) : calculatedTaxTotal;
    const totalFullAmt = subtotalAmount + totalTaxAmt;

    if (docData.is_gst === 1) {
        const isIGST = docData.gst_type === 'IGST';
        if (isIGST) {
            tableHeaders = [['#', 'DESCRIPTION', 'HSN/SAC', 'QTY', 'DAYS / KM', 'RATE', 'TAXABLE VAL', 'IGST', 'TOTAL']];
            tableColStyles = {
                0: { cellWidth: 7, halign: 'center' },
                1: { halign: 'left', cellWidth: 47 },
                2: { cellWidth: 16, halign: 'center' },
                3: { cellWidth: 10, halign: 'center' },
                4: { cellWidth: 18, halign: 'center' },
                5: { cellWidth: 20, halign: 'right' },
                6: { cellWidth: 21, halign: 'right' },
                7: { cellWidth: 21, halign: 'right' },
                8: { cellWidth: 20, halign: 'right' }
            };

            bodyData = items.map((item, idx) => {
                const m = resolveItemMetrics(item);
                return [
                    (idx + 1).toString(),
                    item.description ? cleanText(item.description) : 'Tour Service Operator',
                    item.hsn_sac || finance?.defaultSacCode || '996601',
                    m.qty.toString(),
                    m.daysKmStr,
                    `Rs. ${formatRate(m.rate)}`,
                    `Rs. ${formatAmount(m.baseAmount)}`,
                    `${m.taxRate}%\nRs. ${formatAmount(m.taxAmount)}`,
                    `Rs. ${formatAmount(m.total)}`
                ];
            });

            bodyData.push(['', 'TOTAL', '', '', '', '', `Rs. ${formatAmount(subtotalAmount)}`, `Rs. ${formatAmount(totalTaxAmt)}`, `Rs. ${formatAmount(totalFullAmt)}`]);
        } else {
            tableHeaders = [['#', 'DESCRIPTION', 'HSN/SAC', 'QTY', 'DAYS / KM', 'RATE', 'TAXABLE VAL', 'CGST', 'SGST', 'TOTAL']];
            tableColStyles = {
                0: { cellWidth: 7, halign: 'center' },
                1: { halign: 'left', cellWidth: 41 },
                2: { cellWidth: 15, halign: 'center' },
                3: { cellWidth: 9, halign: 'center' },
                4: { cellWidth: 17, halign: 'center' },
                5: { cellWidth: 18, halign: 'right' },
                6: { cellWidth: 19, halign: 'right' },
                7: { cellWidth: 18, halign: 'right' },
                8: { cellWidth: 18, halign: 'right' },
                9: { cellWidth: 18, halign: 'right' }
            };

            bodyData = items.map((item, idx) => {
                const m = resolveItemMetrics(item);
                return [
                    (idx + 1).toString(),
                    item.description ? cleanText(item.description) : 'Tour Service Operator',
                    item.hsn_sac || finance?.defaultSacCode || '996601',
                    m.qty.toString(),
                    m.daysKmStr,
                    `Rs. ${formatRate(m.rate)}`,
                    `Rs. ${formatAmount(m.baseAmount)}`,
                    `${(m.taxRate / 2)}%\nRs. ${formatAmount(m.taxAmount / 2)}`,
                    `${(m.taxRate / 2)}%\nRs. ${formatAmount(m.taxAmount / 2)}`,
                    `Rs. ${formatAmount(m.total)}`
                ];
            });

            bodyData.push(['', 'TOTAL', '', '', '', '', `Rs. ${formatAmount(subtotalAmount)}`, `Rs. ${formatAmount(totalTaxAmt / 2)}`, `Rs. ${formatAmount(totalTaxAmt / 2)}`, `Rs. ${formatAmount(totalFullAmt)}`]);
        }
    } else {
        tableHeaders = [['#', 'DESCRIPTION', 'QTY', 'DAYS / KM', 'RATE', 'AMOUNT']];
        tableColStyles = {
            0: { cellWidth: 8, halign: 'center' },
            1: { halign: 'left', cellWidth: 62 },
            2: { cellWidth: 12, halign: 'center' },
            3: { cellWidth: 26, halign: 'center' },
            4: { cellWidth: 36, halign: 'right' },
            5: { cellWidth: 36, halign: 'right' }
        };

        bodyData = items.map((item, idx) => {
            const m = resolveItemMetrics(item);
            return [
                (idx + 1).toString(),
                item.description ? cleanText(item.description) : 'Tour Service Operator',
                m.qty.toString(),
                m.daysKmStr,
                `Rs. ${formatRate(m.rate)}`,
                `Rs. ${formatAmount(m.total)}`
            ];
        });

        bodyData.push(['', 'TOTAL', '', '', '',
            `Rs. ${formatAmount(subtotalAmount)}`]);
    }

    let tableStartY = cardY + cardHeight + 4;
    if (isCreditNote && docData.original_invoice_no) {
        doc.setFillColor(254, 242, 242);
        doc.setDrawColor(254, 202, 202);
        doc.roundedRect(15, tableStartY, pageWidth - 30, 7, 1, 1, 'FD');
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(185, 28, 28);
        const cnRefText = `CREDIT NOTE ISSUED AGAINST TAX INVOICE: ${docData.original_invoice_no}${docData.credit_reason ? ` — Reason: ${docData.credit_reason}` : ''}`;
        doc.text(cnRefText.length > 110 ? cnRefText.slice(0, 110) + '…' : cnRefText, 19, tableStartY + 4.5);
        tableStartY += 9;
    }

    autoTable(doc, {
        startY: tableStartY,
        margin: { left: 15, right: 15 },
        head: tableHeaders,
        body: bodyData,
        theme: 'grid',
        styles: {
            lineColor: [200, 200, 200],
            lineWidth: 0.2
        },
        headStyles: { fillColor: [255, 255, 255], textColor: [9, 28, 59], fontStyle: 'bold', fontSize: 7.5, halign: 'center', valign: 'middle', cellPadding: 3, lineWidth: 0.2, lineColor: [200, 200, 200] },
        bodyStyles: { fontSize: 7.5, valign: 'middle', halign: 'center', cellPadding: 3, textColor: [30, 41, 59] },
        columnStyles: tableColStyles,
        didParseCell: (data) => {
            if (data.row.index === bodyData.length - 1) {
                data.cell.styles.fontStyle = 'bold';
                data.cell.styles.textColor = [9, 28, 59];
                data.cell.styles.fillColor = [250, 250, 250];
                if (data.column.index === 1) data.cell.styles.halign = 'left';
            }
        },
        // ── Compact header + stripe on every continuation page ──
        didDrawPage: (data) => {
            if (data.pageNumber > 1) drawCompactHeader();
            drawBottomStripe();
        }
    });

    // @ts-ignore
    let yPos = doc.lastAutoTable.finalY + 5;

    // ═══════════════════════════════════════════════════════════
    // TOTAL (IN WORDS) — Dynamic height calculation
    // ═══════════════════════════════════════════════════════════
    const words = numberToWords(finalTotal).toUpperCase();
    const wrappedWords = doc.splitTextToSize(words, 78);
    const wordsBoxH = Math.max(12, 7 + wrappedWords.length * 4.0);

    // ═══════════════════════════════════════════════════════════
    // QR CODE + BANK DETAILS — Dynamic card height
    // ═══════════════════════════════════════════════════════════
    const accountName = finance?.bankAccountName || 'SHRAWELLO TRAVELHUB AND EVENTS LLP';
    const wrappedAccountName = doc.splitTextToSize(accountName, 30);
    const nameLines = wrappedAccountName.length;
    const nameShift = (nameLines - 1) * 3.5;
    const bankCardH = Math.max(38, 32 + nameShift);

    // ═══════════════════════════════════════════════════════════
    // TOTALS PANEL — Dynamic row count and height calculation
    // ═══════════════════════════════════════════════════════════
    const taxTotal = Number(docData.tax_total) || 0;
    const discountAmt = Number(docData.discount) || 0;
    const driverStayAllowance = Number(docData.driver_stay_allowance || 0);
    const extraKmCharges = Number(docData.extra_km_charges || 0);
    const extraHrsCharges = Number(docData.extra_hrs_charges || 0);
    const advanceReceived = Number(docData.advance_received || 0);
    const amountPaid = Number(docData.amount_paid || 0);

    // Resolve custom field labels (fallback to defaults with legacy default migration)
    const fl = fieldLabels || {};
    const getEffectiveLabel = (key: string, oldDefault: string, newDefault: string) => {
        const val = fl[key];
        if (!val || val === oldDefault) return newDefault;
        return val;
    };
    const lDriver = getEffectiveLabel('driver_stay_allowance', 'Driver Stay Allowance', 'Driver Allowance');
    const lExtraKm = getEffectiveLabel('extra_km_charges', 'Extra Km Charges', 'Toll/Parking/Permit charges');
    const lExtraHrs = getEffectiveLabel('extra_hrs_charges', 'Extra Hrs. Charges', 'Extra Km/Hr charges');
    const lAdvance = fl['advance_received'] || 'Advance Received';
    const lDiscount = fl['discount'] || 'Discount';

    // Custom fields totals for balance calculation
    const cfList = customFields || [];
    const balanceDue = finalTotal - (amountPaid + advanceReceived);

    // Count rows dynamically (fixed + custom + conditional)
    let rowCount = 5; // subtotal + driver + km + hrs + advance
    if (taxTotal > 0) {
        rowCount += (docData.is_gst === 1 && docData.gst_type !== 'IGST') ? 2 : 1;
    }
    if (discountAmt > 0) rowCount += 1.4;
    rowCount += cfList.length; // custom extra fields
    const totalsCardH = Math.ceil(rowCount * 4.3 + 32); // compact & clean

    const bottomSectionH = Math.max(wordsBoxH + 3.5 + bankCardH, totalsCardH);

    // ═══════════════════════════════════════════════════════════
    // TERMS & CONDITIONS — Height Calculation
    // ═══════════════════════════════════════════════════════════
    const defaultTerms = [
        "Please pay within 3 days from the date of invoice, overdue interest @ 14% will be charged on delayed payments.",
        "Additional 5% charges applicable for Credit card payments.",
        "Additional 1200/- Night charges applicable if trip ends after 11:45PM.",
        "For Outstation trips more than 1 day, driver stay allowance is applicable as per category of city."
    ];

    let termsToDraw = defaultTerms;
    if (docData.notes) {
        const splitNotes = docData.notes.split('\n')
            .map((n: string) => n.replace(/^\d+[\.\s]*/, '').trim())
            .filter(Boolean);
        if (splitNotes.length > 0) termsToDraw = splitNotes.slice(0, 4);
    }

    let tempY = 0;
    termsToDraw.forEach((term) => {
        const wrappedTerm = doc.splitTextToSize(term, pageWidth - 30 - 15);
        tempY += Math.max(4.8, wrappedTerm.length * 3.8);
    });
    const termsBoxH = tempY + 11;
    const footerH = 15;

    // ── Smart Pagination: If Summary Block doesn't fit on current page, move to next page ──
    if (yPos + bottomSectionH > 265) {
        doc.addPage();
        drawCompactHeader();
        yPos = 20;
    }

    // ── 1. Draw TOTAL (IN WORDS) ──
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(15, yPos, 95, wordsBoxH, 1.5, 1.5, 'FD');

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    doc.setTextColor(100, 116, 139);
    doc.text("TOTAL (IN WORDS)", 22, yPos + 4.2);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(9, 28, 59);
    doc.text(wrappedWords, 22, yPos + 8.2);

    // ── 2. Draw QR CODE + BANK DETAILS ──
    const leftRowY = yPos + wordsBoxH + 3.5;

    // QR Code Card
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(15, leftRowY, 35, bankCardH, 2, 2, 'FD');

    if (qrImageObj) {
        doc.addImage(qrImageObj, "PNG", 20.5, leftRowY + 2, 24, 24);
    } else {
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.4);
        doc.roundedRect(20.5, leftRowY + 2, 24, 24, 1.5, 1.5, 'S');
        doc.setFontSize(5.5);
        doc.setTextColor(148, 163, 184);
        doc.text("SCAN TO PAY", 32.5, leftRowY + 14, { align: 'center' });
    }

    doc.setFontSize(6);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(242, 98, 34);
    doc.text("SCAN TO PAY", 32.5, leftRowY + bankCardH - 8, { align: 'center' });
    
    doc.setFontSize(5);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(148, 163, 184);
    doc.text("via UPI", 32.5, leftRowY + bankCardH - 5, { align: 'center' });
    
    const upiStr = finance?.upiId || 'shrawello@kotak';
    doc.text(upiStr.length > 16 ? upiStr.slice(0, 16) + '…' : upiStr, 32.5, leftRowY + bankCardH - 2, { align: 'center' });

    // Bank Details Card
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(54, leftRowY, 56, bankCardH, 2, 2, 'FD');

    doc.setFontSize(7.5);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(242, 98, 34);
    doc.text("BANK DETAILS", 58, leftRowY + 5.5);

    doc.setDrawColor(241, 245, 249);
    doc.setLineWidth(0.3);
    doc.line(54, leftRowY + 7.5, 110, leftRowY + 7.5);

    const bRows: [string, string | string[]][] = [
        ["Account Name", wrappedAccountName],
        ["Account No.", finance?.bankAccountNumber || '4054789256'],
        ["IFSC Code",   finance?.bankIfsc || 'KKBK0002119'],
        ["Account Type","Current"],
        ["Bank",        finance?.bankName || 'KOTAK MAHINDRA BANK'],
    ];

    let bry = leftRowY + 11;
    bRows.forEach(([label, val]) => {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.2);
        doc.setTextColor(100, 116, 139);
        doc.text(label, 58, bry);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.2);
        doc.setTextColor(9, 28, 59);
        if (Array.isArray(val)) {
            doc.setFontSize(val.join(' ').length > 25 ? 5.5 : 6.2);
            doc.text(val, 78, bry);
            bry += val.length * 3.5;
        } else {
            doc.setFontSize(String(val).length > 25 ? 5.5 : 6.2);
            doc.text(String(val), 78, bry);
            bry += 3.8;
        }
    });

    // ── 3. Draw TOTALS PANEL ──
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(114, yPos, 81, totalsCardH, 2, 2, 'FD');

    let ry = yPos + 5.0;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);

    const drawTotRow = (label: string, val: number, isNeg = false, bold = false, col?: [number,number,number]) => {
        doc.setFont("helvetica", bold ? "bold" : "normal");
        doc.setTextColor(col ? col[0] : 71, col ? col[1] : 85, col ? col[2] : 105);
        doc.text(label, 118, ry);
        doc.setTextColor(30, 41, 59);
        if (bold) doc.setFont("helvetica", "bold");
        doc.text(`${isNeg ? '-' : ''}Rs. ${formatAmount(val)}`, 114 + 81 - 4, ry, { align: 'right' });
        ry += 4.2;
    };

    drawTotRow("Subtotal", subtotalAmount, false, true);
    doc.setDrawColor(241, 245, 249);
    doc.setLineWidth(0.2);
    doc.line(117, ry - 1.5, 191, ry - 1.5);

    // Fixed fields with potentially renamed labels
    drawTotRow(lDriver, driverStayAllowance);
    drawTotRow(lExtraKm, extraKmCharges);
    drawTotRow(lExtraHrs, extraHrsCharges);
    drawTotRow(lAdvance, advanceReceived);
    if (taxTotal > 0) {
        if (docData.is_gst === 1) {
            if (docData.gst_type === 'IGST') {
                drawTotRow("IGST (Integrated GST)", taxTotal);
            } else {
                drawTotRow("CGST (Central GST)", taxTotal / 2);
                drawTotRow("SGST (State/UT GST)", taxTotal / 2);
            }
        } else {
            drawTotRow("Tax Total", taxTotal);
        }
    }
    if (discountAmt > 0) {
        doc.setFillColor(254, 242, 242);
        doc.setDrawColor(254, 202, 202);
        doc.setLineWidth(0.2);
        doc.roundedRect(117, ry - 0.8, 74, 5.2, 1.2, 1.2, 'FD');
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7);
        doc.setTextColor(220, 38, 38);
        doc.text(lDiscount || 'Discount', 121, ry + 2.7);
        doc.setFontSize(7.5);
        doc.text(`- Rs. ${formatAmount(discountAmt)}`, 191, ry + 2.7, { align: 'right' });
        ry += 6.0;
    }

    // Custom extra charge/deduction fields
    cfList.forEach(cf => {
        const cfAmt = Number(cf.amount || 0);
        if (cf.is_deduction) {
            doc.setFillColor(254, 242, 242);
            doc.setDrawColor(254, 202, 202);
            doc.setLineWidth(0.2);
            doc.roundedRect(117, ry - 0.8, 74, 5.0, 1.2, 1.2, 'FD');
            doc.setFont("helvetica", "bold");
            doc.setFontSize(6.8);
            doc.setTextColor(220, 38, 38);
            doc.text(cf.label || 'Deduction', 121, ry + 2.5);
            doc.setFontSize(7.2);
            doc.text(`- Rs. ${formatAmount(cfAmt)}`, 191, ry + 2.5, { align: 'right' });
            ry += 5.8;
        } else {
            drawTotRow(cf.label || 'Custom Field', cfAmt, false, false);
        }
    });

    // Divider
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.5);
    doc.line(114, ry + 0.5, 195, ry + 0.5);
    ry += 4.5;

    // TOTAL (INR)
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(9, 28, 59);
    doc.text("TOTAL (INR)", 118, ry);
    doc.setFontSize(11);
    doc.setTextColor(9, 28, 59);
    doc.text(`Rs. ${formatAmount(finalTotal)}`, 191, ry + 0.5, { align: 'right' });
    ry += 6.5;

    // Amount Paid
    doc.setFillColor(240, 253, 244);
    doc.roundedRect(117, ry - 0.5, 74, 5.5, 1.5, 1.5, 'F');
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(22, 163, 74);
    doc.text("AMOUNT PAID", 121, ry + 3.2);
    doc.setTextColor(9, 28, 59);
    doc.text(`Rs. ${formatAmount(amountPaid)}`, 191, ry + 3.2, { align: 'right' });
    ry += 9.5;

    // Balance Due
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    const balColor: [number,number,number] = balanceDue <= 0 ? [22, 163, 74] : [220, 38, 38];
    doc.setTextColor(balColor[0], balColor[1], balColor[2]);
    doc.text("BALANCE DUE", 118, ry);
    doc.setTextColor(9, 28, 59);
    doc.text(`Rs. ${formatAmount(Math.max(0, balanceDue))}`, 191, ry, { align: 'right' });

    // ── Check if Terms & Conditions + Footer fits on current page ──
    let termsY = yPos + bottomSectionH + 4;
    if (termsY + termsBoxH + footerH > 284) {
        doc.addPage();
        drawCompactHeader();
        termsY = 20;
    }

    // ── 4. Draw TERMS & CONDITIONS ──
    doc.setFillColor(250, 250, 250);
    doc.setDrawColor(241, 245, 249);
    doc.roundedRect(15, termsY, pageWidth - 30, termsBoxH, 2, 2, 'FD');

    doc.setFontSize(8);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(242, 98, 34);
    doc.text("TERMS & CONDITIONS", 20, termsY + 5.5);

    let currentTermY = termsY + 9.5;
    termsToDraw.forEach((term, index) => {
        const wrappedTerm = doc.splitTextToSize(term, pageWidth - 30 - 15);
        const termLines = wrappedTerm.length;

        // Circular orange badge
        doc.setFillColor(242, 98, 34);
        doc.circle(23, currentTermY + 1.0, 1.8, 'F');

        doc.setFont("helvetica", "bold");
        doc.setFontSize(6);
        doc.setTextColor(255, 255, 255);
        doc.text(String(index + 1).padStart(2, '0'), 23, currentTermY + 1.8, { align: 'center' });

        // Term body text
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.2);
        doc.setTextColor(71, 85, 105);
        doc.text(wrappedTerm, 28, currentTermY + 1.8);

        currentTermY += Math.max(4.8, termLines * 3.8);
    });

    // ── 5. Draw FOOTER ──
    const footerY = termsY + termsBoxH + 4;

    if (footerY + 10 <= pageHeight - 6) {
        // Headphone icon
        doc.setDrawColor(242, 98, 34);
        doc.setLineWidth(0.45);
        doc.circle(18, footerY + 2.5, 2.5, 'S');
        doc.setFillColor(255, 255, 255);
        doc.rect(15, footerY + 2.6, 6, 3, 'F');
        doc.setFillColor(242, 98, 34);
        doc.roundedRect(15.1, footerY + 2.2, 0.8, 1.8, 0.2, 0.2, 'F');
        doc.roundedRect(19.1, footerY + 2.2, 0.8, 1.8, 0.2, 0.2, 'F');
        doc.setDrawColor(242, 98, 34);
        doc.line(16, footerY + 3.8, 17.5, footerY + 4.8);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.2);
        doc.setTextColor(71, 85, 105);
        const contactStr = `For enquiries, email ${company.email || 'shrawello@gmail.com'}`;
        const wrappedContact = doc.splitTextToSize(contactStr, 90);
        doc.text(wrappedContact[0], 24, footerY + 1.5);
        doc.text(`or call on ${company.phone || '+91 80109 55675'}`, 24, footerY + 5.0);

        // Thank you — right side
        doc.setFont("helvetica", "italic");
        doc.setFontSize(10.5);
        doc.setTextColor(9, 28, 59);
        doc.text("Thank you", pageWidth - 15, footerY + 1, { align: 'right' });
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text("for choosing Shrawello Travel Hub and Events LLP!", pageWidth - 15, footerY + 5.2, { align: 'right' });

        // Paper Airplane
        doc.setDrawColor(242, 98, 34);
        doc.setLineWidth(0.5);
        const ax = pageWidth - 80, ay = footerY + 3.8;
        doc.line(ax, ay, ax + 8, ay - 2);
        doc.line(ax + 8, ay - 2, ax + 4, ay + 4);
        doc.line(ax + 4, ay + 4, ax, ay);
        doc.line(ax + 4, ay + 4, ax + 3, ay + 1.3);
        doc.line(ax + 3, ay + 1.3, ax + 8, ay - 2);
        doc.setLineDashPattern([0.8, 0.8], 0);
        doc.line(ax - 4, ay + 3, ax - 0.5, ay + 1);
        doc.setLineDashPattern([], 0);
    }

    // ═══════════════════════════════════════════════════════════
    // PAGE NUMBER LOOP — FIX #19: stripe on ALL pages
    // ═══════════════════════════════════════════════════════════
    const totalPages = doc.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);

        // Bottom stripe on every page
        drawBottomStripe();

        // Page number bottom-right
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(148, 163, 184);
        doc.text(`Page ${i} of ${totalPages}`, pageWidth - 15, pageHeight - 6, { align: 'right' });
    }

    const safeDocNum = (invNoStr || String(docData.id || 'draft')).replace(/[\/\\]/g, '-');
    const safeClient = (docData.client_name || 'Client').replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = `${docData.document_type || 'Invoice'}_${safeClient}_${safeDocNum}.pdf`;

    if (options?.returnBlob) {
        return {
            fileName,
            blob: doc.output('blob') as Blob,
            doc
        };
    }

    doc.save(fileName);
    return {
        fileName,
        blob: doc.output('blob') as Blob,
        doc
    };
};

export const generateReceiptPDF = async (
    booking: any,
    tx: any,
    customerDetails: any = null,
    vehicleDetails: string = '13 + 1 Seater AC Tempo Traveller',
    routeDetails: string = '',
    finance?: any
) => {
    // ── Load UPI QR Code Asynchronously ──
    const loadQrCode = (upiId: string, amount: number, customQr?: string): Promise<HTMLImageElement | null> => {
        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            if (customQr) {
                img.src = customQr;
            } else {
                const upiUrl = `upi://pay?pa=${upiId}&pn=Shrawello%20Travel%20Hub&am=${amount}`;
                img.src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(upiUrl)}`;
            }
        });
    };

    const qrImageObj = await loadQrCode(finance?.upiId || 'shrawello@kotak', tx.amount, finance?.upiQrImage);

    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.width;
    const pageHeight = doc.internal.pageSize.height;

    // ── Header Brand Identity ──
    const logoImg = await loadLogo();
    if (logoImg) {
        doc.addImage(logoImg, "PNG", 15, 12, 30, 28.5);
    } else {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(26);
        doc.setTextColor(11, 27, 63); // Deep Navy
        doc.text("SHRAWELLO", 15, 22);

        doc.setFontSize(16);
        doc.setTextColor(229, 126, 37); // Accent Orange
        doc.text("T R A V E L   H U B", 15, 30);

        // Orange thin divider line
        doc.setDrawColor(229, 126, 37);
        doc.setLineWidth(0.4);
        doc.line(15, 33, 40, 33);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
        doc.setTextColor(100, 116, 139);
        doc.text("CORPORATE TRAVEL & EVENTS", 45, 33.5);
    }

    // ── Top Right Document Badge & Metadata Card ──
    doc.setFillColor(11, 27, 63);
    doc.roundedRect(148, 10, 47, 8, 1.5, 1.5, 'F');
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(255, 255, 255);
    doc.text("RECEIPT", 171.5, 15.5, { align: 'center' });

    // Background Card for Metadata to keep layout extremely clean
    doc.setFillColor(252, 252, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(148, 21, 47, 27, 1.5, 1.5, 'FD');

    // Generate neat Receipt Number
    const dateObj = new Date(tx.date || new Date());
    const dayVal = String(dateObj.getDate()).padStart(2, '0');
    const monthVal = String(dateObj.getMonth() + 1).padStart(2, '0');
    const txSeq = tx.id ? String(tx.id).replace(/\D/g, '').substring(0, 4) || '0001' : '0001';
    const receiptNo = `RCPT/${dayVal}${monthVal}/${txSeq}`;

    // Receipt No Row
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139); // Slate Label
    doc.text("Receipt No:", 152, 27);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(11, 27, 63); // Deep Navy
    doc.text(receiptNo, 191, 27, { align: 'right' });

    // Receipt Date Row
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text("Date:", 152, 34);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(11, 27, 63);
    const formattedDate = dateObj.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    doc.text(formattedDate, 191, 34, { align: 'right' });

    // Payment Mode Row
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text("Method:", 152, 41);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(11, 27, 63);
    doc.text(tx.method || 'UPI', 191, 41, { align: 'right' });

    // ── Audit Control Notice for Pending Payments ──
    if (tx.status === 'Pending') {
        doc.setFillColor(254, 242, 242);
        doc.setDrawColor(254, 202, 202);
        doc.roundedRect(15, 51, 180, 5.5, 1, 1, 'FD');
        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.2);
        doc.setTextColor(220, 38, 38);
        doc.text("WARNING: RECEIPT STATUS: AWAITING FINANCE VERIFICATION. THIS PAYMENT IS CURRENTLY PENDING APPROVAL.", 105, 54.8, { align: 'center' });
    }

    // ── Thank You Message & Checkmark Icon ──
    const checkX = 105;
    const checkY = tx.status === 'Pending' ? 64 : 58;
    doc.setFillColor(255, 248, 242);
    doc.setDrawColor(229, 126, 37);
    doc.setLineWidth(0.5);
    doc.circle(checkX, checkY, 5.5, 'FD');
    doc.line(checkX - 2.2, checkY, checkX - 0.6, checkY + 1.6);
    doc.line(checkX - 0.6, checkY + 1.6, checkX + 2.2, checkY - 1.6);

    doc.setFont("times", "italic");
    doc.setFontSize(22);
    doc.setTextColor(229, 126, 37);
    doc.text("Thank You!", 105, checkY + 12, { align: 'center' });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text("We have received your payment", 105, checkY + 17, { align: 'center' });

    // ── Symmetrical Details Cards (Side-by-side) ──
    const boxY = checkY + 22;
    const boxH = 38;
    const boxW = 86;

    // LEFT CARD: RECEIVED FROM (CUSTOMER DETAILS)
    doc.setFillColor(248, 250, 252); // Flat cool Slate background
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(15, boxY, boxW, boxH, 2, 2, 'FD');

    // Clean Card Header Tag (Uppercase Slate Label instead of crude vector avatars)
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text("CUSTOMER DETAILS", 22, boxY + 7);

    // Subtle divider inside card
    doc.setDrawColor(241, 245, 249);
    doc.line(15, boxY + 10, 15 + boxW, boxY + 10);

    // Customer Name
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(11, 27, 63);
    const customerLabel = booking.customer || 'Valued Customer';
    doc.text(customerLabel.length > 30 ? customerLabel.substring(0, 30) + '...' : customerLabel, 22, boxY + 16);

    // Location Address
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    const customerLocation = customerDetails?.location || customerDetails?.address || booking.details || 'Pune, MH, India';
    const wrappedLocation = doc.splitTextToSize(customerLocation, boxW - 14);
    doc.text(wrappedLocation.slice(0, 2), 22, boxY + 22.5);

    // Phone Number
    const customerPhone = booking.phone || customerDetails?.phone || '9922503357';
    doc.setFont("helvetica", "bold");
    doc.setTextColor(11, 27, 63);
    doc.text(`Phone: ${customerPhone}`, 22, boxY + 32);


    // RIGHT CARD: AGAINST (BOOKING DETAILS)
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(109, boxY, boxW, boxH, 2, 2, 'FD');

    // Clean Card Header Tag
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text("BOOKING DETAILS", 116, boxY + 7);

    // Subtle divider inside card
    doc.setDrawColor(241, 245, 249);
    doc.line(109, boxY + 10, 109 + boxW, boxY + 10);

    // Against Ref Number
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(11, 27, 63);
    const againstLabel = booking.bookingNumber ? `Quotation No. ${booking.bookingNumber}` : `Booking Ref: ${booking.invoiceNo || booking.id.substring(0, 8).toUpperCase()}`;
    doc.text(againstLabel, 116, boxY + 16);

    // Journey Date
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    const journeyDates = `${booking.date} - ${booking.endDate || booking.date}`;
    doc.text(`Journey Date: ${journeyDates}`, 116, boxY + 22.5);

    // Vehicle transport info (Sanitized fallback for 'done' values)
    const displayVehicle = (vehicleDetails && vehicleDetails !== 'done') ? vehicleDetails : '13 + 1 Seater AC Tempo Traveller';
    doc.text(`Vehicle: ${displayVehicle.length > 32 ? displayVehicle.substring(0, 32) + '...' : displayVehicle}`, 116, boxY + 27);

    // Route / Vehicle info (Intelligent dynamic routing label)
    const displayRoute = routeDetails || booking.title || 'Pune Tour';
    const isVehicleNo = /^[A-Z]{2}[-\s]?\d{2}[-\s]?[A-Z]{1,2}[-\s]?\d{4}$/i.test(displayRoute.trim()) || 
                         displayRoute.toLowerCase().includes('carens') || 
                         displayRoute.toLowerCase().includes('mh');
    const routeLabel = isVehicleNo ? 'Vehicle No.' : 'Route';
    const wrappedRoute = doc.splitTextToSize(`${routeLabel}: ${displayRoute}`, boxW - 14);
    doc.text(wrappedRoute.slice(0, 1), 116, boxY + 31.5);

    // ── Payment Details Section ──
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(11, 27, 63);
    doc.text("PAYMENT DETAILS", 15, boxY + 45);
    
    doc.setDrawColor(229, 126, 37);
    doc.setLineWidth(0.8);
    doc.line(15, boxY + 47, 30, boxY + 47);

    // Resolve transaction sequence label
    let paymentTypeLabel = 'Advance';
    if (tx.type === 'Refund') {
        paymentTypeLabel = 'Refund';
    } else if (booking.transactions) {
        const verifiedPayments = booking.transactions.filter((t: any) => t.type === 'Payment' && t.status === 'Verified');
        if (verifiedPayments.length > 1) {
            const isFirst = verifiedPayments.sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime())[0]?.id === tx.id;
            paymentTypeLabel = isFirst ? 'Advance' : 'Balance / Part Payment';
        }
    }

    autoTable(doc, {
        startY: boxY + 50,
        margin: { left: 15, right: 15 },
        head: [['DESCRIPTION', 'AMOUNT (INR)']],
        body: [
            ['Amount Received', `Rs. ${tx.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`],
            ['Advance / Balance', paymentTypeLabel]
        ],
        foot: [['TOTAL AMOUNT RECEIVED', `Rs. ${tx.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`]],
        theme: 'grid',
        headStyles: { fillColor: [11, 27, 63], textColor: 255, fontStyle: 'bold', fontSize: 8.5, halign: 'left', cellPadding: 4 },
        bodyStyles: { fontSize: 8, halign: 'left', cellPadding: 4, textColor: [11, 27, 63] },
        footStyles: { fillColor: [255, 255, 255], textColor: [229, 126, 37], fontStyle: 'bold', fontSize: 10, halign: 'left', cellPadding: 4 },
        columnStyles: {
            0: { cellWidth: 130 },
            1: { cellWidth: 50, halign: 'right' }
        },
        didParseCell: (data) => {
            if (data.row.section === 'foot') {
                if (data.column.index === 1) {
                    data.cell.styles.halign = 'right';
                    data.cell.styles.fontSize = 12;
                }
            } else if (data.row.section === 'head' && data.column.index === 1) {
                data.cell.styles.halign = 'right';
            } else if (data.row.section === 'body' && data.column.index === 1) {
                data.cell.styles.halign = 'right';
                data.cell.styles.fontStyle = 'bold';
            }
        }
    });

    // @ts-ignore
    const tableEndY = doc.lastAutoTable.finalY || (boxY + 76);

    // ── Amount in Words Bar ──
    const wordsY = tableEndY + 8; // Increased spacing for more breathing room
    doc.setFillColor(255, 248, 242);
    doc.setDrawColor(254, 215, 170);
    doc.setLineWidth(0.3);
    doc.roundedRect(15, wordsY, 180, 12, 1.5, 1.5, 'FD');

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    doc.setTextColor(148, 163, 184);
    doc.text("AMOUNT IN WORDS", 22, wordsY + 4.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(11, 27, 63);
    const amountInWords = numberToWords(tx.amount).toUpperCase();
    doc.text(amountInWords, 22, wordsY + 8.5);

    // ── Center Dot Divider ──
    const sepY = wordsY + 20; // Perfectly balanced vertical margins of 8mm
    doc.setDrawColor(241, 245, 249);
    doc.setLineWidth(0.4);
    doc.line(15, sepY, 195, sepY);
    doc.setFillColor(229, 126, 37);
    doc.circle(105, sepY, 1.5, 'F');

    // ── Bottom Sections (UPI & Bank Details Columns) ──
    const bottomY = sepY + 8; // Perfectly balanced vertical margins of 8mm

    // PAYMENT VIA UPI (Left Column)
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(11, 27, 63);
    doc.text("PAYMENT VIA UPI", 15, bottomY + 4);

    if (qrImageObj) {
        doc.addImage(qrImageObj, "PNG", 30, bottomY + 7, 30, 30);
    } else {
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.4);
        doc.roundedRect(30, bottomY + 7, 30, 30, 1.5, 1.5, 'S');
        doc.setFontSize(6);
        doc.setTextColor(148, 163, 184);
        doc.text("SCAN QR TO PAY", 45, bottomY + 22, { align: 'center' });
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text("UPI ID", 45, bottomY + 39.5, { align: 'center' });
    doc.setFontSize(8);
    doc.setTextColor(11, 27, 63);
    doc.text("shrawello@kotak", 45, bottomY + 43, { align: 'center' });

    // BANK DETAILS (Right Column - completely cleaned from form radio-button vectors)
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(11, 27, 63);
    doc.text("BANK DETAILS", 109, bottomY + 4);

    doc.setDrawColor(229, 126, 37);
    doc.setLineWidth(0.5);
    doc.line(109, bottomY + 6, 124, bottomY + 6);

    const bankList = [
        { label: 'Account Name', val: 'SHRAWELLO TRAVELHUB AND EVENTS LLP' },
        { label: 'Account Number', val: '4054789256' },
        { label: 'IFSC Code', val: 'KKBK0002119' },
        { label: 'Bank Name', val: 'KOTAK MAHINDRA BANK' },
        { label: 'Branch Name', val: 'PUNE' }
    ];

    let detailY = bottomY + 11;
    bankList.forEach(item => {
        // Vertical slate-gray label
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(item.label, 109, detailY);

        // Bold Deep Navy value left-aligned at a fixed offset for premium spacing (dynamic font-size scaling)
        doc.setFont("helvetica", "bold");
        doc.setFontSize(item.val.length > 25 ? 7 : 8);
        doc.setTextColor(11, 27, 63);
        doc.text(item.val, 142, detailY);

        detailY += 5.5;
    });

    // ── Footer ──
    const footerY = 265;
    doc.setDrawColor(226, 232, 240); // Clean Slate border line
    doc.setLineWidth(0.4);
    doc.line(15, footerY, 195, footerY);

    // Elegant text-only inquiry contact footer
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text("For any enquiry, reach out to us:", 15, footerY + 5);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(11, 27, 63);
    doc.text("+91 99222 44412   |   shrawello@gmail.com", 15, footerY + 9.5);

    // Thank you text on right
    doc.setFont("helvetica", "bolditalic");
    doc.setFontSize(11);
    doc.setTextColor(229, 126, 37);
    doc.text("Thank you", pageWidth - 15, footerY + 5, { align: 'right' });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text("for choosing Shrawello Travel Hub and Events LLP!", pageWidth - 15, footerY + 9.5, { align: 'right' });

    // Double colored bottom stripe
    doc.setFillColor(11, 27, 63);
    doc.rect(0, pageHeight - 3, pageWidth * 0.7, 3, 'F');
    doc.setFillColor(229, 126, 37);
    doc.rect(pageWidth * 0.7, pageHeight - 3, pageWidth * 0.3, 3, 'F');

    doc.save(`Receipt_${booking.customer ? booking.customer.replace(/\s+/g, '_') : 'Payment'}_${receiptNo.replace(/\//g, '-')}.pdf`);
};

