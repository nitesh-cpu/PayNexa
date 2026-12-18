import React from 'react';
import { FlaskConical } from 'lucide-react';

export function SimulatedBanner({ dark = false }) {
  return (
    <div
      role="status"
      className={`flex items-center justify-between px-4 py-2 text-xs font-medium border-b ${
        dark
          ? 'bg-amber-950/60 text-amber-200 border-amber-800/70'
          : 'bg-amber-50 text-amber-900 border-amber-200'
      }`}
    >
      <div className="flex items-center gap-2">
        <FlaskConical className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>
          <strong>SIMULATED / TEST MODE</strong> — Deterministic provider simulator active. No real money is collected, moved, or settled.
        </span>
      </div>
      <span className="hidden sm:inline font-mono uppercase tracking-wider opacity-80">
        INR • T+1
      </span>
    </div>
  );
}
