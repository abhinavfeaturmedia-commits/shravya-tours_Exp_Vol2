import React, { useId, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  History,
  Info,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { ItineraryAuditEntry } from '../../src/lib/masterItinerarySchema';
import {
  ValidationIssue,
  ValidationReport,
  ValidationSeverity,
} from '../../src/lib/itineraryValidator';

interface ValidationPanelProps {
  report: ValidationReport;
  auditTrail?: ItineraryAuditEntry[];
  onDecision: (
    issueId: string,
    decision: 'accepted' | 'rejected' | 'manual_edit',
    manualValue?: string
  ) => void;
  onRunAiAudit?: () => Promise<void>;
  isRunningAiAudit?: boolean;
  compact?: boolean;
}

const SEVERITY_META: Record<
  ValidationSeverity,
  {
    label: string;
    cardCls: string;
    badgeCls: string;
    icon: React.ReactNode;
  }
> = {
  critical: {
    label: 'Critical Error',
    cardCls: 'border-rose-200 bg-rose-50/50',
    badgeCls: 'bg-rose-100 text-rose-800 border-rose-300',
    icon: <AlertCircle size={15} className="text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />,
  },
  warning: {
    label: 'Warning',
    cardCls: 'border-amber-200 bg-amber-50/40',
    badgeCls: 'bg-amber-100 text-amber-900 border-amber-300',
    icon: <AlertTriangle size={15} className="text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />,
  },
  improvement: {
    label: 'Optional Improvement',
    cardCls: 'border-sky-200 bg-sky-50/40',
    badgeCls: 'bg-sky-100 text-sky-800 border-sky-300',
    icon: <Info size={15} className="text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />,
  },
};

export const ValidationPanel: React.FC<ValidationPanelProps> = ({
  report,
  auditTrail = [],
  onDecision,
  onRunAiAudit,
  isRunningAiAudit = false,
  compact = false,
}) => {
  const uid = useId();
  const [filterSeverity, setFilterSeverity] = useState<'all' | ValidationSeverity>('all');
  const [editingIssueId, setEditingIssueId] = useState<string | null>(null);
  const [manualDraft, setManualDraft] = useState('');

  const { summary, score, issues } = report;
  const visibleIssues = issues.filter(i =>
    filterSeverity === 'all' ? true : i.severity === filterSeverity
  );

  const scoreTone =
    summary.pendingCriticalCount > 0
      ? 'text-rose-700 bg-rose-50 border-rose-200'
      : summary.pendingWarningCount > 0
        ? 'text-amber-800 bg-amber-50 border-amber-200'
        : 'text-emerald-800 bg-emerald-50 border-emerald-200';

  const startEdit = (issue: ValidationIssue) => {
    setEditingIssueId(issue.id);
    setManualDraft(
      String(
        issue.manualEditableField?.currentValue ??
          issue.sourceContext?.supplierValue ??
          ''
      )
    );
  };

  const commitEdit = (issueId: string) => {
    onDecision(issueId, 'manual_edit', manualDraft);
    setEditingIssueId(null);
    setManualDraft('');
  };

  return (
    <section
      aria-labelledby={`${uid}-heading`}
      className={`rounded-2xl border border-stone-200 bg-white ${compact ? 'p-4 space-y-3' : 'p-5 space-y-4'}`}
    >
      {/* Top Health Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-stone-100">
        <div className="flex items-start gap-2.5">
          <div className={`px-2.5 py-1.5 rounded-xl border text-center shrink-0 ${scoreTone}`}>
            <div className="text-[10px] font-black uppercase tracking-wider">Score</div>
            <div className="text-base font-black leading-tight tabular-nums">{score}/100</div>
          </div>
          <div>
            <h3 id={`${uid}-heading`} className="text-sm font-black text-stone-900 flex items-center gap-1.5">
              <ShieldCheck
                size={16}
                className={summary.isReadyForExport ? 'text-emerald-600' : 'text-amber-600'}
                aria-hidden="true"
              />
              Cross-Document Consistency Inspector
            </h3>
            <p className="text-xs text-stone-600 mt-0.5" role="status" aria-live="polite">
              {summary.pendingCriticalCount > 0
                ? `${summary.pendingCriticalCount} critical issue(s) need review before PDF export. Supplier originals are preserved until you approve.`
                : summary.pendingWarningCount > 0
                  ? `${summary.pendingWarningCount} warning(s) flagged — safe to review or export.`
                  : 'All dates, cities, stays, routes, inclusions & pricing match across every page.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onRunAiAudit && (
            <button
              type="button"
              onClick={onRunAiAudit}
              disabled={isRunningAiAudit}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-stone-900 hover:bg-black text-white text-xs font-bold transition-colors disabled:opacity-60 cursor-pointer"
            >
              <Sparkles size={13} className="text-amber-400" aria-hidden="true" />
              {isRunningAiAudit ? 'Auditing with Free AI...' : 'Run Deep AI Audit (Free)'}
            </button>
          )}
        </div>
      </div>

      {/* Severity Filter Pills */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter consistency issues">
        <button
          type="button"
          onClick={() => setFilterSeverity('all')}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
            filterSeverity === 'all'
              ? 'bg-stone-900 text-white border-stone-900'
              : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
          }`}
        >
          All ({issues.length})
        </button>
        <button
          type="button"
          onClick={() => setFilterSeverity('critical')}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
            filterSeverity === 'critical'
              ? 'bg-rose-700 text-white border-rose-700'
              : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
          }`}
        >
          Critical ({summary.criticalCount})
        </button>
        <button
          type="button"
          onClick={() => setFilterSeverity('warning')}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
            filterSeverity === 'warning'
              ? 'bg-amber-700 text-white border-amber-700'
              : 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
          }`}
        >
          Warnings ({summary.warningCount})
        </button>
        <button
          type="button"
          onClick={() => setFilterSeverity('improvement')}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
            filterSeverity === 'improvement'
              ? 'bg-sky-700 text-white border-sky-700'
              : 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100'
          }`}
        >
          Improvements ({summary.improvementCount})
        </button>
      </div>

      {/* Empty Passed State */}
      {visibleIssues.length === 0 ? (
        <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center gap-2.5 text-emerald-900 text-xs font-bold">
          <CheckCircle2 size={16} className="text-emerald-600 shrink-0" aria-hidden="true" />
          No {filterSeverity === 'all' ? '' : `${filterSeverity} `}issues detected across the Master Itinerary.
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
          {visibleIssues.map(issue => {
            const meta = SEVERITY_META[issue.severity];
            const isResolved = issue.status !== 'pending';
            const isEditing = editingIssueId === issue.id;

            return (
              <div
                key={issue.id}
                className={`p-3.5 rounded-xl border transition-all ${
                  isResolved ? 'border-stone-200 bg-stone-50/70 opacity-85' : meta.cardCls
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    {isResolved ? (
                      <CheckCircle2 size={15} className="text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      meta.icon
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded border ${meta.badgeCls}`}>
                          {meta.label}
                        </span>
                        <span className="text-[10px] font-bold text-stone-600 bg-white px-1.5 py-0.5 rounded border border-stone-200">
                          {issue.sourceContext.locationLabel}
                          {issue.sourceContext.pageNumber ? ` · Page ${issue.sourceContext.pageNumber}` : ''}
                        </span>
                        {isResolved && (
                          <span className="text-[10px] font-black uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                            {issue.status}
                          </span>
                        )}
                      </div>
                      <h4 className="text-xs font-black text-stone-900 mt-1">{issue.title}</h4>
                      <p className="text-[11px] text-stone-700 mt-0.5 leading-relaxed">{issue.explanation}</p>
                    </div>
                  </div>
                </div>

                {/* Expandable Source Evidence (Native <details> accordion) */}
                {(issue.sourceContext.rawSnippet ||
                  issue.sourceContext.supplierValue !== undefined ||
                  issue.sourceContext.calculatedValue !== undefined) && (
                  <details className="mt-2 rounded-lg bg-white/80 border border-stone-200/80 px-2.5 py-1.5 text-[11px] text-stone-700">
                    <summary className="font-bold text-stone-600 cursor-pointer select-none">
                      View Source Reference &amp; Comparison
                    </summary>
                    <div className="mt-1.5 space-y-1 text-[11px]">
                      {issue.sourceContext.supplierValue !== undefined && (
                        <div>
                          <span className="font-bold text-stone-800">Supplier / Current Value: </span>
                          <span className="font-mono bg-stone-100 px-1 py-0.5 rounded">
                            {String(issue.sourceContext.supplierValue)}
                          </span>
                        </div>
                      )}
                      {issue.sourceContext.calculatedValue !== undefined && (
                        <div>
                          <span className="font-bold text-stone-800">Expected / Calculated: </span>
                          <span className="font-mono bg-emerald-50 text-emerald-800 px-1 py-0.5 rounded">
                            {String(issue.sourceContext.calculatedValue)}
                          </span>
                        </div>
                      )}
                      {issue.sourceContext.rawSnippet && (
                        <div className="text-stone-500 italic">
                          Source excerpt: &ldquo;{issue.sourceContext.rawSnippet}&rdquo;
                        </div>
                      )}
                    </div>
                  </details>
                )}

                {/* Manual Edit Form */}
                {isEditing && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 bg-white p-2 rounded-lg border border-stone-200">
                    <label htmlFor={`${uid}-edit-${issue.id}`} className="sr-only">
                      {issue.manualEditableField?.label || 'Edit value'}
                    </label>
                    <input
                      id={`${uid}-edit-${issue.id}`}
                      type={issue.manualEditableField?.inputType || 'text'}
                      value={manualDraft}
                      onChange={e => setManualDraft(e.target.value)}
                      placeholder={issue.manualEditableField?.placeholder || 'Enter corrected value...'}
                      className="flex-1 min-w-[180px] border border-stone-300 rounded-lg px-2.5 py-1 text-xs text-stone-900"
                    />
                    <button
                      type="button"
                      onClick={() => commitEdit(issue.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                    >
                      <Check size={12} aria-hidden="true" /> Save Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingIssueId(null)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-stone-200 text-stone-600 text-[11px] font-bold cursor-pointer"
                    >
                      <X size={12} aria-hidden="true" /> Cancel
                    </button>
                  </div>
                )}

                {/* Accept / Manual Edit / Reject Controls */}
                {!isResolved && !isEditing && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {issue.suggestedFix && (
                      <button
                        type="button"
                        onClick={() => onDecision(issue.id, 'accepted')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
                      >
                        <Check size={12} aria-hidden="true" /> Accept: {issue.suggestedFix.label}
                      </button>
                    )}
                    {issue.manualEditableField && (
                      <button
                        type="button"
                        onClick={() => startEdit(issue)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-stone-100 border border-stone-300 text-stone-800 text-[11px] font-bold cursor-pointer"
                      >
                        <Edit3 size={12} aria-hidden="true" /> Edit Manually
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDecision(issue.id, 'rejected')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-stone-100 border border-stone-200 text-stone-600 text-[11px] font-bold cursor-pointer"
                    >
                      Keep Supplier Original
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Audit Trail Accordion */}
      {auditTrail.length > 0 && (
        <details className="rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2.5">
          <summary className="text-xs font-bold text-stone-700 cursor-pointer flex items-center gap-1.5 select-none">
            <History size={14} className="text-stone-500" aria-hidden="true" />
            Change Audit Trail ({auditTrail.length} recorded decision{auditTrail.length === 1 ? '' : 's'})
          </summary>
          <ul className="mt-2 space-y-1.5 max-h-40 overflow-y-auto text-[11px] text-stone-600">
            {auditTrail.slice().reverse().map(entry => (
              <li key={entry.id} className="bg-white rounded-lg border border-stone-200 px-2.5 py-1.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-bold text-stone-900 uppercase text-[10px] mr-1.5">[{entry.action}]</span>
                  <span className="font-semibold text-stone-800">{entry.reason}</span>
                  <div className="text-[10px] text-stone-500 mt-0.5">
                    Supplier: <span className="font-mono">{String(entry.originalSupplierValue ?? '—')}</span> → Final:{' '}
                    <span className="font-mono text-emerald-700">{String(entry.finalValue ?? '—')}</span>
                  </div>
                </div>
                <span className="text-[10px] text-stone-400 shrink-0 tabular-nums">
                  {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
};
