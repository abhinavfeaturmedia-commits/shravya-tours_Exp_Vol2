import React, { useEffect, useRef } from 'react';

export interface NativeDialogProps {
    isOpen: boolean;
    onClose: () => void;
    ariaLabelledBy?: string;
    ariaLabel?: string;
    closedBy?: 'any' | 'closerequest' | 'none';
    className?: string;
    children: React.ReactNode;
}

/**
 * Accessible modal wrapper backed by native HTML `<dialog>` + `showModal()`.
 * Provides browser top-layer rendering, inert background, Esc dismissal,
 * focus management, scroll containment, and light-dismiss fallback.
 */
export const NativeDialog: React.FC<NativeDialogProps> = ({
    isOpen,
    onClose,
    ariaLabelledBy,
    ariaLabel,
    closedBy = 'any',
    className = 'w-[calc(100%-1.5rem)] max-w-3xl max-h-[88vh] p-0 m-auto bg-white rounded-2xl shadow-2xl border border-stone-200 overflow-hidden',
    children,
}) => {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const pressedOutsideRef = useRef(false);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;

        if (isOpen) {
            if (!dialog.open) {
                dialog.showModal();
            }
        } else if (dialog.open) {
            dialog.close();
        }
    }, [isOpen]);

    // Light-dismiss fallback for browsers without native <dialog closedby="any">
    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog || closedBy !== 'any' || 'closedBy' in HTMLDialogElement.prototype) return;

        const isOutside = (e: PointerEvent) => {
            const r = dialog.getBoundingClientRect();
            return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        };

        const onPointerDown = (e: PointerEvent) => {
            pressedOutsideRef.current = isOutside(e);
        };

        const onPointerUp = (e: PointerEvent) => {
            if (pressedOutsideRef.current && isOutside(e)) {
                dialog.close();
            }
            pressedOutsideRef.current = false;
        };

        dialog.addEventListener('pointerdown', onPointerDown);
        dialog.addEventListener('pointerup', onPointerUp);
        return () => {
            dialog.removeEventListener('pointerdown', onPointerDown);
            dialog.removeEventListener('pointerup', onPointerUp);
        };
    }, [closedBy, isOpen]);

    if (!isOpen) return null;

    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={ariaLabelledBy}
            aria-label={!ariaLabelledBy ? ariaLabel : undefined}
            onCancel={(e) => {
                if (closedBy === 'none') {
                    e.preventDefault();
                }
            }}
            onClose={() => {
                if (dialogRef.current) dialogRef.current.returnValue = '';
                onCloseRef.current();
            }}
            {...({ closedby: closedBy } as any)}
            className={`selector-dialog ${className}`}
        >
            {children}
        </dialog>
    );
};
