'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function BottomSheet({ open, onClose, title, subtitle, children }: BottomSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = `sheet-title-${title.replace(/\s+/g, '-').toLowerCase()}`;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };

    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) {
      dialogRef.current.close();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClick={handleBackdropClick}
      className="rounded-t-[28px] sm:rounded-[28px] shadow-2xl"
    >
      <div className="bg-[#FAF8F5] rounded-t-[28px] sm:rounded-[28px] border border-[#E8E2D9] flex flex-col max-h-[92dvh] overflow-hidden">
        <div className="pt-2.5 pb-1 flex justify-center sm:hidden">
          <div className="w-10 h-1 rounded-full bg-[#D5CEC3]" />
        </div>

        <div className="px-5 pt-3 pb-3.5 border-b border-[#E8E2D9] flex items-center justify-between gap-3 bg-white/70">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[18px] font-bold text-[#17201C] leading-tight">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[13px] text-[#646E68] mt-0.5 truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="Bağla"
            className="w-10 h-10 rounded-full bg-[#F3EFE9] text-[#17201C] flex items-center justify-center shrink-0 active:scale-95 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 safe-bottom">{children}</div>
      </div>
    </dialog>
  );
}
