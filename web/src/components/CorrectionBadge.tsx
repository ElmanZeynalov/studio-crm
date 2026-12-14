'use client';

import { CorrectionSummary } from '@/lib/types';

export function CorrectionBadge({ summary }: { summary: CorrectionSummary }) {
  switch (summary.state) {
    case 'correction_done':
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          Korreksiya edilib
        </span>
      );
    case 'correction_scheduled':
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200">
          Korreksiya təyin olunub
        </span>
      );
    case 'day13':
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
          13-cü gün • Sabah bitir
        </span>
      );
    case 'last_day':
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-800 border border-rose-300">
          Son gün (14-cü gün)
        </span>
      );
    case 'day10':
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
          10-cu gün • {summary.daysLeft} gün qalıb
        </span>
      );
    case 'active':
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#E9EFEA] text-[#1E2925] border border-[#CFE0D4]">
          Korreksiya: {summary.daysLeft} gün qalıb
        </span>
      );
    case 'expired':
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#F3EFE9] text-[#646E68] border border-[#E8E2D9]">
          Korreksiya bitib
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#F3EFE9] text-[#646E68]">
          Seans yoxdur
        </span>
      );
  }
}
