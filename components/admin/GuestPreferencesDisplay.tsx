import React from 'react';
import {
  AlertCircle,
  BedDouble,
  Car,
  Clock,
  Compass,
  FileText,
  MapPin,
  Plane,
  Sparkles,
  Tag,
  Users,
  Utensils,
} from 'lucide-react';
import {
  PreferenceIconKey,
  parseGuestPreferences,
} from '../../utils/preferencesFormatter';

interface GuestPreferencesDisplayProps {
  value: unknown;
  title?: string;
  variant?: 'card' | 'compact';
  hideHeader?: boolean;
  className?: string;
}

function renderEntryIcon(iconKey: PreferenceIconKey) {
  const cls = 'shrink-0 text-violet-500 dark:text-violet-300';
  switch (iconKey) {
    case 'hotel':
      return <BedDouble size={12} className={cls} aria-hidden="true" />;
    case 'meal':
    case 'food':
      return <Utensils size={12} className={cls} aria-hidden="true" />;
    case 'room':
      return <BedDouble size={12} className={cls} aria-hidden="true" />;
    case 'vehicle':
      return <Car size={12} className={cls} aria-hidden="true" />;
    case 'pace':
    case 'route':
      return <Compass size={12} className={cls} aria-hidden="true" />;
    case 'location':
      return <MapPin size={12} className={cls} aria-hidden="true" />;
    case 'transit':
      return <Plane size={12} className={cls} aria-hidden="true" />;
    case 'child':
      return <Users size={12} className={cls} aria-hidden="true" />;
    case 'coupon':
      return <Tag size={12} className={cls} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles size={12} className={cls} aria-hidden="true" />;
    default:
      return <FileText size={12} className={cls} aria-hidden="true" />;
  }
}

export const GuestPreferencesDisplay: React.FC<GuestPreferencesDisplayProps> = ({
  value,
  title = 'Guest Preferences & Notes',
  variant = 'card',
  hideHeader = false,
  className = '',
}) => {
  const parsed = parseGuestPreferences(value);
  if (parsed.mode === 'empty') return null;

  if (variant === 'compact') {
    if (parsed.mode === 'text') {
      return (
        <p className={`text-[11px] text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed break-words ${className}`}>
          {parsed.rawText}
        </p>
      );
    }

    return (
      <div className={`space-y-1.5 min-w-0 ${className}`}>
        {(parsed.sourceLabel || parsed.submittedAtLabel) && !hideHeader && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
            {parsed.sourceLabel && (
              <span className="px-1.5 py-0.5 rounded bg-violet-100/80 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300 font-bold">
                {parsed.sourceLabel}
              </span>
            )}
            {parsed.submittedAtLabel && <span>{parsed.submittedAtLabel}</span>}
          </div>
        )}
        {parsed.entries.length > 0 && (
          <dl className="flex flex-wrap gap-1.5 m-0">
            {parsed.entries.map((entry) => (
              <div
                key={entry.key}
                className="inline-flex items-baseline gap-1 px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-[11px] max-w-full"
              >
                <dt className="font-bold text-slate-500 dark:text-slate-400 shrink-0">{entry.label}:</dt>
                <dd className="font-bold text-slate-800 dark:text-slate-100 m-0 break-words">{entry.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {parsed.notes.map((note) => (
          <p
            key={note.key}
            className={`text-[11px] leading-relaxed whitespace-pre-wrap break-words rounded-lg px-2 py-1 ${
              note.tone === 'amber'
                ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 border border-amber-200/70 dark:border-amber-800/50'
                : 'bg-white/70 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 border border-slate-200/70 dark:border-slate-700'
            }`}
          >
            <strong className="font-black mr-1">{note.label}:</strong>
            {note.text}
          </p>
        ))}
      </div>
    );
  }

  return (
    <article
      className={`guest-pref-card p-3.5 rounded-2xl bg-violet-50/70 dark:bg-violet-950/20 border border-violet-200/70 dark:border-violet-800/40 space-y-2.5 ${className}`}
    >
      {!hideHeader && (
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[10px] font-black uppercase tracking-wider text-violet-700 dark:text-violet-300">
            {title}
          </h3>
          {(parsed.sourceLabel || parsed.submittedAtLabel) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {parsed.sourceLabel && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-900/50 border border-violet-200/80 dark:border-violet-700/60 text-[10px] font-bold text-violet-700 dark:text-violet-200">
                  {parsed.sourceLabel}
                </span>
              )}
              {parsed.submittedAtLabel && (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  <Clock size={10} aria-hidden="true" />
                  {parsed.submittedAtLabel}
                </span>
              )}
            </div>
          )}
        </header>
      )}

      {parsed.mode === 'text' ? (
        <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed break-words">
          {parsed.rawText}
        </p>
      ) : (
        <>
          {parsed.entries.length > 0 ? (
            <dl className="guest-pref-grid">
              {parsed.entries.map((entry) => (
                <div
                  key={entry.key}
                  className={`guest-pref-item rounded-xl bg-white/85 dark:bg-slate-900/65 border border-violet-200/60 dark:border-violet-800/40 px-2.5 py-2 ${
                    entry.spanFull ? 'guest-pref-item-full' : ''
                  }`}
                >
                  <dt className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-0.5">
                    {renderEntryIcon(entry.iconKey)}
                    <span>{entry.label}</span>
                  </dt>
                  <dd className="m-0 text-xs font-bold text-slate-800 dark:text-slate-100 leading-snug">
                    {entry.value}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            parsed.notes.length === 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                No specific preferences entered yet.
              </p>
            )
          )}

          {parsed.notes.length > 0 && (
            <div className="space-y-2">
              {parsed.notes.map((note) => (
                <div
                  key={note.key}
                  className={`rounded-xl px-3 py-2 border ${
                    note.tone === 'amber'
                      ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/50'
                      : 'bg-white/85 dark:bg-slate-900/65 border-violet-200/60 dark:border-violet-800/40'
                  }`}
                >
                  <div
                    className={`flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wide mb-0.5 ${
                      note.tone === 'amber'
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-violet-700 dark:text-violet-300'
                    }`}
                  >
                    {note.tone === 'amber' ? (
                      <AlertCircle size={11} aria-hidden="true" />
                    ) : (
                      <FileText size={11} aria-hidden="true" />
                    )}
                    <span>{note.label}</span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed break-words">
                    {note.text}
                  </p>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </article>
  );
};
