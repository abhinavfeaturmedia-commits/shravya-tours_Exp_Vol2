import React, { useState } from 'react';
import { Calendar, Clock, Lock, MapPin, MessageCircle, Phone } from 'lucide-react';
import { FollowUp, Lead, StaffMember } from '../../../types';
import { formatPriceCompact } from '../../../utils/packageUtils';
import {
  LEAD_STAGES,
  LeadStage,
  STAGE_VISUAL_META,
  getLeadAssignedIds,
  getTravelUrgencyBadge,
} from './leadsUiHelpers';

interface LeadsKanbanBoardProps {
  leads: Lead[];
  staff: StaffMember[];
  activeLeadId: string | null;
  canManage: boolean;
  onSelectLead: (leadId: string) => void;
  onStageChange: (lead: Lead, nextStage: LeadStage) => void;
  getNextFollowUp: (leadId: string) => FollowUp | null;
  isLeadLocked: (lead: Lead) => boolean;
}

export const LeadsKanbanBoard: React.FC<LeadsKanbanBoardProps> = ({
  leads,
  staff,
  activeLeadId,
  canManage,
  onSelectLead,
  onStageChange,
  getNextFollowUp,
  isLeadLocked,
}) => {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<LeadStage | null>(null);

  return (
    <div
      role="region"
      aria-label="Leads pipeline Kanban board"
      tabIndex={0}
      className="flex gap-3.5 overflow-x-auto pb-4 snap-x"
    >
      {LEAD_STAGES.map(stage => {
        const columnLeads = leads.filter(l => l.status === stage);
        const stageTotal = columnLeads.reduce((sum, l) => sum + (Number(l.potentialValue) || 0), 0);
        const meta = STAGE_VISUAL_META[stage];
        const isDropActive = dragOverStage === stage;

        return (
          <section
            key={stage}
            aria-label={`${stage} stage column`}
            onDragOver={(e) => {
              if (!canManage) return;
              e.preventDefault();
              setDragOverStage(stage);
            }}
            onDragLeave={() => {
              if (dragOverStage === stage) setDragOverStage(null);
            }}
            onDrop={(e) => {
              if (!canManage) return;
              e.preventDefault();
              setDragOverStage(null);
              const droppedId = e.dataTransfer.getData('text/plain') || draggingId;
              setDraggingId(null);
              if (!droppedId) return;
              const targetLead = leads.find(l => l.id === droppedId);
              if (targetLead && targetLead.status !== stage) {
                onStageChange(targetLead, stage);
              }
            }}
            className={`w-[295px] shrink-0 snap-start rounded-2xl border flex flex-col max-h-[70vh] transition-colors ${
              isDropActive
                ? 'bg-primary/5 border-primary ring-2 ring-primary/30'
                : 'bg-slate-50/90 dark:bg-[#141E28] border-slate-200 dark:border-slate-800'
            }`}
          >
            {/* Column Header */}
            <div className="p-3.5 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#1A2633] rounded-t-2xl">
              <div className={`h-1 w-10 rounded-full mb-2 ${meta.barBg}`} />
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-white">
                  {stage}
                </h3>
                <span className="text-xs font-black px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                  {columnLeads.length}
                </span>
              </div>
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-1">
                {formatPriceCompact(stageTotal)} pipeline
              </p>
            </div>

            {/* Column Cards */}
            <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1">
              {columnLeads.length === 0 ? (
                <div className="py-8 px-3 text-center text-[11px] text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  No leads in {stage}
                </div>
              ) : (
                columnLeads.map(lead => {
                  const locked = isLeadLocked(lead);
                  const nextFu = getNextFollowUp(lead.id);
                  const travelBadge = getTravelUrgencyBadge(lead.startDate);
                  const assignedIds = getLeadAssignedIds(lead);
                  const primaryStaff = assignedIds[0] ? staff.find(s => String(s.id) === assignedIds[0]) : undefined;
                  const isActive = activeLeadId === lead.id;

                  return (
                    <article
                      key={lead.id}
                      draggable={canManage && !locked}
                      onDragStart={(e) => {
                        setDraggingId(lead.id);
                        e.dataTransfer.setData('text/plain', lead.id);
                      }}
                      onDragEnd={() => {
                        setDraggingId(null);
                        setDragOverStage(null);
                      }}
                      onClick={() => onSelectLead(lead.id)}
                      className={`p-3 rounded-xl bg-white dark:bg-[#1A2633] border border-l-4 shadow-xs hover:shadow-md transition-all cursor-pointer ${
                        meta.accentBorder
                      } ${
                        isActive
                          ? 'ring-2 ring-primary border-primary'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {lead.name}
                          </h4>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 truncate mt-0.5">
                            <MapPin size={11} aria-hidden="true" className="shrink-0" />
                            <span className="truncate">{lead.destination || 'TBD'}</span>
                          </p>
                        </div>
                        <span className="text-xs font-black text-emerald-700 dark:text-emerald-400 shrink-0">
                          {formatPriceCompact(lead.potentialValue || 0)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 mt-2 text-[10px]">
                        {travelBadge && (
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-bold ${
                              travelBadge.isSoon
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            <Calendar size={10} aria-hidden="true" />
                            {travelBadge.label}
                          </span>
                        )}
                        {nextFu && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                            <Clock size={10} aria-hidden="true" />
                            {new Date(nextFu.scheduledAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                          </span>
                        )}
                      </div>

                      {/* Footer: Assignee + Quick Contact + Keyboard/Touch Stage Selector */}
                      <div
                        className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-1">
                          {lead.phone && (
                            <a
                              href={`tel:${lead.phone}`}
                              aria-label={`Call ${lead.name}`}
                              className="p-1 rounded-md text-slate-500 hover:text-primary hover:bg-primary/10"
                              title="Call"
                            >
                              <Phone size={12} aria-hidden="true" />
                            </a>
                          )}
                          {(lead.whatsapp || lead.phone) && (
                            <a
                              href={`https://wa.me/${(lead.whatsapp || lead.phone).replace(/\D/g, '')}`}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`WhatsApp ${lead.name}`}
                              className="p-1 rounded-md text-slate-500 hover:text-emerald-600 hover:bg-emerald-50"
                              title="WhatsApp"
                            >
                              <MessageCircle size={12} aria-hidden="true" />
                            </a>
                          )}
                          {primaryStaff && (
                            <span className="text-[10px] text-slate-400 truncate max-w-[75px] ml-1">
                              {primaryStaff.name}
                            </span>
                          )}
                        </div>

                        {canManage && (
                          <div className="flex items-center gap-1">
                            {locked && <Lock size={10} className="text-amber-600" aria-label="Locked to booking" />}
                            <select
                              aria-label={`Move ${lead.name} to stage`}
                              value={lead.status}
                              disabled={locked}
                              onChange={(e) => onStageChange(lead, e.target.value as LeadStage)}
                              className="text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md px-1.5 py-0.5 cursor-pointer disabled:opacity-60"
                            >
                              {LEAD_STAGES.map(st => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
};
