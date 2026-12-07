/**
 * couponDownloader.ts  ─ Shrawello TravelHub Coupon PNG / PDF Renderer
 * ─────────────────────────────────────────────────────────────────────────────
 * Generates an 880×375px exact brand-matched voucher for PNG / PDF export.
 * Fully compatible with html2canvas ^1.4.1.
 *
 * html2canvas safe rules:
 *  ✓ No `inset` shorthand
 *  ✓ No flex `gap` — use explicit margins or space-between
 *  ✓ No CSS `mask-image` — uses crisp edge-matched cutout circle
 *  ✓ crossorigin="anonymous" on images
 *  ✓ Inline SVG for crisp line icons and subtle mountain silhouettes
 * ─────────────────────────────────────────────────────────────────────────────
 */

import jsPDF from 'jspdf';
import { format } from 'date-fns';
import { Coupon } from '../types';
import {
  COUPON_FONT_STACK,
  COUPON_PALETTE,
  COUPON_TEMPLATES,
  CouponDesignType,
  getCouponCodeFontSizePx,
  getDiscountNumberFontSizePx,
} from './couponTemplates';

// ─── Font injection ───────────────────────────────────────────────────────────
function ensureFontsInjected(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById('shrawello-coupon-fonts')) return;
  const link = document.createElement('link');
  link.id = 'shrawello-coupon-fonts';
  link.rel = 'stylesheet';
  link.href =
    'https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800;900&display=swap';
  document.head.appendChild(link);
}

// ─── DB download tracking ─────────────────────────────────────────────────────
async function trackDownload(couponId: string, currentCount: number): Promise<void> {
  if (!couponId || couponId === 'preview') return;
  try {
    const token = localStorage.getItem('shravya_jwt');
    if (!token) return;
    await fetch(`/api/crud/coupons/${couponId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ download_count: (currentCount || 0) + 1 }),
    });
  } catch (e) {
    console.warn('trackDownload failed:', e);
  }
}

// ─── HTML Escaper ─────────────────────────────────────────────────────────────
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ─── Date formatter ──────────────────────────────────────────────────────────
function fmtDate(d?: string): string {
  if (!d) return '06 JAN 2027';
  try {
    return format(new Date(d), 'dd MMM yyyy').toUpperCase();
  } catch {
    return d.toUpperCase();
  }
}

// ─── 880×375 Exact Coupon HTML Generator ─────────────────────────────────────
export function getCouponHtml(coupon: Coupon): string {
  const designKey: CouponDesignType =
    coupon.type === 'MultiCategory' ? 'MultiCategory' : 'ToursOnly';
  const spec = COUPON_TEMPLATES[designKey];
  const P = COUPON_PALETTE;
  const F = COUPON_FONT_STACK;

  const isPct = coupon.discountType !== 'Price';
  const discValNum = Number(coupon.discountValue) || 10;
  const discValStr = isPct ? String(discValNum) : discValNum.toLocaleString('en-IN');
  const discNumFs = getDiscountNumberFontSizePx(discValStr);
  const code = (coupon.code || spec.defaultCode).toUpperCase();
  const codeFs = getCouponCodeFontSizePx(code);
  const safeCode = escapeHtml(code);
  const expiry = escapeHtml(fmtDate(coupon.validTo));
  const minSpend = Number(coupon.minBookingAmount) || 0;

  const logoUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/suitcase-logo.png`
      : '/suitcase-logo.png';

  const catTileWidth = spec.categories.length === 5 ? 82 : 102;
  const categoryItemsHtml = spec.categories
    .map((cat, idx) => {
      const divider =
        idx > 0
          ? `<div style="width:1px;height:36px;background-color:${P.dividerFaint};margin-top:8px;flex-shrink:0;"></div>`
          : '';
      return `
        ${divider}
        <div style="width:${catTileWidth}px;display:flex;flex-direction:column;align-items:center;text-align:center;">
          <div style="width:40px;height:40px;border-radius:11px;background-color:${P.mintBadgeBg};
                      border:1px solid ${P.mintBadgeBorder};display:flex;align-items:center;justify-content:center;
                      flex-shrink:0;">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none"
                 stroke="${P.emeraldIcon}" stroke-width="1.75" viewBox="0 0 24 24">
              ${cat.svgInner}
            </svg>
          </div>
          <div style="font-family:${F};font-size:9.5px;font-weight:700;color:${P.emeraldDark};
                      line-height:1.22;margin-top:7px;">
            <div>${escapeHtml(cat.line1)}</div>
            <div>${escapeHtml(cat.line2)}</div>
          </div>
        </div>`;
    })
    .join('');

  const trustItemsHtml = spec.trustItems
    .map((item, idx) => {
      const divider =
        idx > 0
          ? `<div style="width:1px;height:20px;background-color:${P.dividerFaint};flex-shrink:0;"></div>`
          : '';
      return `
        ${divider}
        <div style="flex:1;display:flex;align-items:center;justify-content:center;padding:0 6px;">
          <svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" fill="none"
               stroke="${P.emeraldIcon}" stroke-width="1.8" viewBox="0 0 24 24"
               style="flex-shrink:0;margin-right:8px;">
            ${item.svgInner}
          </svg>
          <div style="display:flex;flex-direction:column;line-height:1.15;">
            <span style="font-family:${F};font-size:9.5px;font-weight:700;color:${P.emeraldDark};white-space:nowrap;">${escapeHtml(item.title)}</span>
            <span style="font-family:${F};font-size:7.5px;font-weight:500;color:${P.slateMuted};white-space:nowrap;margin-top:1px;">${escapeHtml(item.subtitle)}</span>
          </div>
        </div>`;
    })
    .join('');

  const minSpendHtml =
    minSpend > 0
      ? `<div style="text-align:center;margin-top:6px;">
           <span style="font-family:${F};font-size:7.5px;font-weight:600;color:rgba(226,238,234,0.85);
                        letter-spacing:0.08em;text-transform:uppercase;white-space:nowrap;">
             MIN. SPEND: &#8377;${minSpend.toLocaleString('en-IN')}
           </span>
         </div>`
      : '';

  return `
    <div style="width:880px;height:375px;position:relative;overflow:hidden;
                border-radius:26px;background-color:${P.outerBg};
                border:1px solid ${P.outerBorder};font-family:${F};box-sizing:border-box;">

      <!-- Left Subtle Misty Mountain Footer Silhouette -->
      <svg style="position:absolute;bottom:0;left:0;width:580px;height:78px;z-index:1;pointer-events:none;"
           viewBox="0 0 580 78" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M0 78 L0 58 Q75 44 135 55 T280 58 Q365 40 450 56 T580 50 L580 78 Z" fill="${P.mistFill}" opacity="0.72"/>
        <path d="M0 78 L0 66 Q95 52 175 63 T345 64 Q440 48 580 62 L580 78 Z" fill="${P.mistFillSecondary}" opacity="0.55"/>
      </svg>

      <!-- ─── LEFT CANVAS (0..571px) ─── -->
      <div style="position:absolute;top:0;left:0;width:571px;height:375px;z-index:5;box-sizing:border-box;">

        <!-- Top Brand Header -->
        <div style="position:absolute;left:48px;top:24px;display:flex;align-items:center;">
          <img src="${logoUrl}" crossorigin="anonymous" alt="Shrawello TravelHub"
               style="height:44px;width:auto;object-fit:contain;flex-shrink:0;" />
          <div style="width:1px;height:40px;background-color:${P.dividerLight};margin-left:14px;margin-right:14px;flex-shrink:0;"></div>
          <div style="display:flex;flex-direction:column;justify-content:center;line-height:1;">
            <div style="font-family:${F};font-size:17px;font-weight:800;color:${P.emeraldDark};letter-spacing:0.02em;line-height:1.08;">SHRAWELLO</div>
            <div style="font-family:${F};font-size:13px;font-weight:700;color:${P.orangeAccent};margin-top:1px;line-height:1.12;">TravelHub</div>
            <div style="font-family:${F};font-size:7.2px;font-weight:600;color:${P.slateMuted};letter-spacing:0.14em;text-transform:uppercase;margin-top:3px;line-height:1;">CORPORATE TRAVEL AND EVENTS</div>
          </div>
        </div>

        <!-- Headline + Accent Bar + Italic Tagline -->
        <div style="position:absolute;left:48px;top:94px;width:492px;display:flex;flex-direction:column;">
          <div style="font-family:${F};font-size:31px;font-weight:800;color:${P.emeraldDark};line-height:1.12;letter-spacing:-0.015em;">
            ${spec.headlineLine1}
          </div>
          <div style="font-family:${F};font-size:31px;font-weight:800;color:${P.orangeAccent};line-height:1.12;letter-spacing:-0.015em;">
            ${spec.headlineLine2}
          </div>
          <div style="width:34px;height:2px;background-color:${P.orangeAccent};margin-top:9px;border-radius:1px;"></div>
          <div style="font-family:${F};font-size:${spec.taglineSizePx}px;font-weight:500;font-style:italic;
                      color:${P.emeraldDark};margin-top:8px;line-height:1.25;">
            ${escapeHtml(spec.tagline)}
          </div>
        </div>

        <!-- Category Icons Row -->
        <div style="position:absolute;left:48px;top:210px;width:486px;
                    display:flex;align-items:flex-start;justify-content:space-between;">
          ${categoryItemsHtml}
        </div>

        <!-- Bottom Trust Feature Pill -->
        <div style="position:absolute;left:48px;top:300px;width:486px;height:42px;
                    border-radius:999px;background-color:rgba(255,255,255,0.9);
                    border:1px solid ${P.dividerFaint};box-sizing:border-box;
                    display:flex;align-items:center;justify-content:space-between;padding:0 12px;">
          ${trustItemsHtml}
        </div>
      </div>

      <!-- ─── RIGHT FLOATING INSET DARK EMERALD CARD (301×357px) ─── -->
      <div style="position:absolute;top:8px;right:8px;width:301px;height:357px;
                  border-radius:21px;overflow:hidden;z-index:10;box-sizing:border-box;
                  background:linear-gradient(160deg, ${P.emeraldTop} 0%, ${P.emeraldMid} 48%, ${P.emeraldDeep} 100%);">

        <!-- Subtle Mountain Ridge Inside Green Stub -->
        <svg style="position:absolute;bottom:0;right:0;width:301px;height:145px;z-index:1;pointer-events:none;"
             viewBox="0 0 301 145" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M120 145 L252 38 L301 76 L301 145 Z" fill="${P.emeraldMountainHighlight}"/>
          <path d="M40 145 L195 72 L301 118 L301 145 Z" fill="rgba(0,0,0,0.12)"/>
        </svg>

        <!-- Zone 1: Offer Header with Flanking Lines -->
        <div style="position:absolute;top:34px;left:0;width:301px;z-index:10;
                    display:flex;align-items:center;justify-content:center;">
          <div style="width:28px;height:1px;background-color:rgba(255,255,255,0.42);"></div>
          <span style="font-family:${F};font-size:10.5px;font-weight:500;color:${P.stubTextLight};
                       letter-spacing:0.18em;text-transform:uppercase;margin:0 12px;white-space:nowrap;">
            ${spec.offerHeader}
          </span>
          <div style="width:28px;height:1px;background-color:rgba(255,255,255,0.42);"></div>
        </div>

        <!-- Zone 2: Discount Value + Subtitle -->
        <div style="position:absolute;top:72px;left:0;width:301px;z-index:10;
                    display:flex;flex-direction:column;align-items:center;">
          <div style="display:flex;align-items:center;justify-content:center;height:68px;">
            <span style="font-family:${F};font-size:${discNumFs}px;font-weight:800;color:#ffffff;
                         line-height:0.95;letter-spacing:-0.03em;margin-right:7px;">
              ${discValStr}
            </span>
            <div style="display:flex;flex-direction:column;align-items:flex-start;justify-content:center;line-height:1;">
              <span style="font-family:${F};font-size:25px;font-weight:700;color:#ffffff;line-height:1;">
                ${isPct ? '%' : '&#8377;'}
              </span>
              <span style="font-family:${F};font-size:13.5px;font-weight:700;color:#ffffff;
                           letter-spacing:0.05em;text-transform:uppercase;margin-top:3px;line-height:1;">
                ${isPct ? 'OFF' : 'FLAT'}
              </span>
            </div>
          </div>
          <div style="font-family:${F};font-size:10.2px;font-weight:500;color:${P.stubTextLight};
                      letter-spacing:0.14em;text-transform:uppercase;margin-top:12px;
                      text-align:center;white-space:nowrap;">
            ${spec.discountSubtitle}
          </div>
        </div>

        <!-- Zone 3: White Stadium Coupon Code Pill -->
        <div style="position:absolute;top:210px;left:36px;width:229px;z-index:10;">
          <div style="width:229px;height:54px;border-radius:27px;background-color:${P.pillWhite};
                      box-shadow:0 4px 12px rgba(0,0,0,0.12);
                      display:flex;flex-direction:column;align-items:center;justify-content:center;
                      padding:6px 14px;box-sizing:border-box;">
            <div style="display:flex;align-items:center;justify-content:center;width:100%;">
              <div style="width:24px;height:1px;background-color:${P.pillDivider};"></div>
              <span style="font-family:${F};font-size:7.5px;font-weight:600;color:${P.pillLabelText};
                           letter-spacing:0.18em;text-transform:uppercase;margin:0 8px;white-space:nowrap;line-height:1;">
                COUPON CODE
              </span>
              <div style="width:24px;height:1px;background-color:${P.pillDivider};"></div>
            </div>
            <div style="font-family:${F};font-size:${codeFs}px;font-weight:800;color:${P.emeraldPillCode};
                        letter-spacing:0.06em;text-transform:uppercase;margin-top:4px;
                        line-height:1.1;white-space:nowrap;">
              ${safeCode}
            </div>
          </div>
          ${minSpendHtml}
        </div>

        <!-- Zone 4: Valid Till Footer -->
        <div style="position:absolute;bottom:28px;left:0;width:301px;z-index:10;
                    display:flex;align-items:center;justify-content:center;">
          <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="none"
               stroke="${P.stubFooterLight}" stroke-width="1.9" viewBox="0 0 24 24"
               style="flex-shrink:0;margin-right:7px;">
            <rect x="3" y="4" width="18" height="18" rx="2.5" ry="2.5"/>
            <line x1="16" y1="2" x2="16" y2="6"/>
            <line x1="8" y1="2" x2="8" y2="6"/>
            <line x1="3" y1="10" x2="21" y2="10"/>
          </svg>
          <span style="font-family:${F};font-size:9.5px;font-weight:500;color:${P.stubFooterLight};
                       letter-spacing:0.13em;text-transform:uppercase;white-space:nowrap;line-height:1;">
            VALID TILL: ${expiry}
          </span>
        </div>
      </div>

      <!-- Semi-Circular Left Notch Cutout Over Green Card Edge (x=571px, y=126px) -->
      <div style="position:absolute;left:554px;top:109px;width:34px;height:34px;
                  border-radius:50%;background-color:${P.outerBg};z-index:25;pointer-events:none;"></div>
    </div>`;
}

// ─── PNG DOWNLOAD ─────────────────────────────────────────────────────────────
export async function downloadCouponAsImage(
  coupon: Coupon,
  elementRef: HTMLElement | null
): Promise<void> {
  const html2canvas = (await import('html2canvas')).default;
  ensureFontsInjected();

  let target = elementRef;
  let offscreen = false;

  if (!target) {
    target = document.createElement('div');
    target.style.cssText =
      'position:absolute;left:-9999px;top:-9999px;width:880px;height:375px;overflow:hidden;';
    target.innerHTML = getCouponHtml(coupon);
    document.body.appendChild(target);
    offscreen = true;

    await Promise.all(
      Array.from(target.querySelectorAll('img')).map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((r) => {
              img.onload = () => r();
              img.onerror = () => r();
            })
      )
    );
    try {
      await document.fonts.ready;
    } catch (_) {
      /* skip */
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  try {
    const canvas = await html2canvas(target, {
      backgroundColor: '#ffffff',
      scale: 3,
      useCORS: true,
      allowTaint: true,
      logging: false,
      imageTimeout: 8000,
    });
    const link = document.createElement('a');
    link.download = `SHRAWELLO_COUPON_${coupon.code || 'PREVIEW'}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    await trackDownload(coupon.id, coupon.downloadCount || 0);
  } catch (err) {
    console.error('[downloadCouponAsImage]', err);
    throw err;
  } finally {
    if (offscreen && target?.parentNode) target.parentNode.removeChild(target);
  }
}

// ─── PDF DOWNLOAD ─────────────────────────────────────────────────────────────
export async function downloadCouponAsPDF(coupon: Coupon): Promise<void> {
  const html2canvas = (await import('html2canvas')).default;
  ensureFontsInjected();

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: [210, 89.5] });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();

  const container = document.createElement('div');
  container.style.cssText =
    'position:absolute;left:-9999px;top:-9999px;width:880px;height:375px;overflow:hidden;';
  container.innerHTML = getCouponHtml(coupon);
  document.body.appendChild(container);

  await Promise.all(
    Array.from(container.querySelectorAll('img')).map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>((r) => {
            img.onload = () => r();
            img.onerror = () => r();
          })
    )
  );
  try {
    await document.fonts.ready;
  } catch (_) {
    /* skip */
  }
  await new Promise((r) => setTimeout(r, 500));

  try {
    const canvas = await html2canvas(container, {
      backgroundColor: '#ffffff',
      scale: 3.5,
      useCORS: true,
      allowTaint: true,
      logging: false,
      imageTimeout: 8000,
    });
    doc.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, W, H);
    const tag = coupon.type === 'ToursOnly' ? 'TOURS' : 'ALLPASS';
    doc.save(`SHRAWELLO_${tag}_${coupon.code || 'COUPON'}.pdf`);
    await trackDownload(coupon.id, coupon.downloadCount || 0);
  } catch (err) {
    console.error('[downloadCouponAsPDF]', err);
    throw err;
  } finally {
    if (container?.parentNode) container.parentNode.removeChild(container);
  }
}
