import React, { useEffect, useId, useRef } from 'react';

export interface PortalDialogProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  ariaLabel?: string;
  maxWidthClass?: string;
  lightDismiss?: boolean;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  panelClassName?: string;
  hideHeader?: boolean;
}

/**
 * Accessible native <dialog> modal wrapper.
 * Provides top-layer rendering, Escape/back-gesture dismissal, inert background,
 * scroll containment, and automatic focus restoration via showModal().
 */
export const PortalDialog: React.FC<PortalDialogProps> = ({
  open,
  onClose,
  title,
  ariaLabel,
  maxWidthClass = 'max-w-lg',
  lightDismiss = true,
  headerRight,
  children,
  panelClassName = '',
  hideHeader = false,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const pressedOutsideRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;

  const isInsideDialogContent = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return false;
    if (panelRef.current?.contains(target)) return true;
    // Ignore clicks on portaled dropdowns/calendars (e.g. BrandSelect/BrandDatePicker extending below dialog rect)
    if (target.closest('[data-portal-popup="true"], [role="listbox"], [role="dialog"]')) {
      return target.closest('[role="dialog"]') !== dialogRef.current;
    }
    return false;
  };

  const isBackdropPress = (e: React.PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement) => {
    if (isInsideDialogContent(e.target)) return false;
    const r = dialog.getBoundingClientRect();
    return (
      e.target === dialog ||
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={title && !hideHeader ? titleId : undefined}
      aria-label={!title || hideHeader ? (ariaLabel || title || 'Dialog') : undefined}
      {...({ closedby: lightDismiss ? 'any' : 'closerequest' } as any)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        if (!lightDismiss || !dialogRef.current) return;
        pressedOutsideRef.current = isBackdropPress(e, dialogRef.current);
      }}
      onPointerUp={(e) => {
        if (!lightDismiss || !dialogRef.current) return;
        if (pressedOutsideRef.current && isBackdropPress(e, dialogRef.current)) {
          onClose();
        }
        pressedOutsideRef.current = false;
      }}
      className={`portal-dialog w-[calc(100%-2rem)] mx-auto ${maxWidthClass}`}
    >
      <div
        ref={panelRef}
        className={`bg-white rounded-3xl border border-[#EDE8DF] shadow-2xl overflow-hidden flex flex-col max-h-[86dvh] ${panelClassName}`}
      >
        {!hideHeader && (
          <div className="px-6 py-4 border-b border-[#EDE8DF] bg-[#FDFBF7] flex items-center justify-between gap-3 shrink-0">
            <h1 id={titleId} className="font-display font-bold text-base sm:text-lg text-slate-900 truncate">
              {title}
            </h1>
            <div className="flex items-center gap-2 shrink-0">
              {headerRight}
              <button
                type="button"
                aria-label={`Close ${title || 'dialog'}`}
                onClick={onClose}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">close</span>
              </button>
            </div>
          </div>
        )}
        <div className="overflow-y-auto overscroll-contain flex-1 custom-scrollbar">
          {children}
        </div>
      </div>
    </dialog>
  );
};
