import React from 'react';

const STATUS_STYLES = {
  succeeded: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  paid_simulated: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  delivered: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  posted: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  enabled: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  resolved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  disabled: 'bg-slate-100 text-slate-700 border-slate-300',
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  processing: 'bg-amber-50 text-amber-800 border-amber-200',
  retrying: 'bg-amber-50 text-amber-800 border-amber-200',
  unknown: 'bg-amber-50 text-amber-800 border-amber-200',
  under_review: 'bg-amber-50 text-amber-800 border-amber-200',
  partially_refunded: 'bg-sky-50 text-sky-800 border-sky-200',
  checkout_open: 'bg-sky-50 text-sky-800 border-sky-200',
  open: 'bg-sky-50 text-sky-800 border-sky-200',
  failed: 'bg-rose-50 text-rose-800 border-rose-200',
  dead_letter: 'bg-rose-50 text-rose-800 border-rose-200',
  suspended: 'bg-rose-50 text-rose-800 border-rose-200',
  revoked: 'bg-rose-50 text-rose-800 border-rose-200',
  refunded: 'bg-slate-100 text-slate-800 border-slate-300',
};

export function StatusBadge({ status }) {
  const normalized = String(status || 'unknown').toLowerCase();
  const classes = STATUS_STYLES[normalized] || 'bg-slate-100 text-slate-700 border-slate-200';
  const label = normalized.replace(/_/g, ' ').toUpperCase();

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-semibold tracking-wide ${classes}`}
    >
      {label}
    </span>
  );
}
