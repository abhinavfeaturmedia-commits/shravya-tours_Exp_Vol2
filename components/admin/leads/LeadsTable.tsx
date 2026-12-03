import React, { useId } from 'react';
import {
  ArrowUpDown, ArrowUp, ArrowDown, Calendar, FileText, Lock,
  MapPin, MessageCircle, Phone, Mail, Clock, Users, ExternalLink
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { FollowUp, Lead, Package, StaffMember } from '../../../types';
import { formatPrice, formatPriceCompact } from '../../../utils/packageUtils';
import { TripFormShareButton } from '../TripFormShareButton';
import { Pagination } from '../../ui/Pagination';
import {
  LEAD_STAGES,
  LeadSortField,
  LeadStage,
  STAGE_VISUAL_META,
  findLinkedPackagesForLead,
  getLeadAssignedIds,
  getTravelUrgencyBadge,
} from './leadsUiHelpers';

interface LeadsTableProps {
  paginatedLeads: Lead[];
  allFilteredCount: number;
  selectedLeadIds: string[];
  activeLeadId: string | null;
  staff: StaffMember[];
  packages: Package[];
  sortField: LeadSortField;
  sortOrder: 'asc' | 'desc';
  canManage: boolean;
  onSort: (field: LeadSortField) => void;
  onSelectLead: (leadId: string) => void;
  onToggleSelectRow: (leadId: string, e: React.SyntheticEvent) => void;
  onToggleSelectPage: () => void;
  onSelectAllFiltered: () => void;
  onClearSelection: () => void;
  onStageChange: (lead: Lead, nextStage: LeadStage) => void;
  getNextFollowUp: (leadId: string) => FollowUp | null;
  isLeadLocked: (lead: Lead) => boolean;
  paginationProps: {
    currentPage: number;
    totalItems: number;
    itemsPerPage: number;
    onPageChange: (page: number) => void;
    onItemsPerPageChange: (itemsPerPage: number) => void;
  };
}

export const LeadsTable: React.FC<LeadsTableProps> = ({
  paginatedLeads,
  allFilteredCount,
  selectedLeadIds,
  activeLeadId,
  staff,
  packages,
  sortField,
  sortOrder,
  canManage,
  onSort,
  onSelectLead,
  onToggleSelectRow,
  onToggleSelectPage,
  onSelectAllFiltered,
  onClearSelection,
  onStageChange,
  getNextFollowUp,
  isLeadLocked,
  paginationProps,
}) => {
  const uid = useId();
  const captionId = `${uid}-leads-caption`;

  const visibleIds = paginatedLeads.map(l => l.id);
  const allOnPageSelected =
    visibleIds.length > 0 && visibleIds.every(id => selectedLeadIds.includes(id));
  const someOnPageSelected =
    visibleIds.some(id => selectedLeadIds.includes(id)) && !allOnPageSelected;

  const renderSortIcon = (field: LeadSortField) => {
    if (sortField !== field) return <ArrowUpDown size={12} aria-hidden="true" className="opacity-45" />;
    return sortOrder === 'asc'
      ? <ArrowUp size={12} aria-hidden="true" className="text-primary" />
      : <ArrowDown size={12} aria-hidden="true" className="text-primary" />;
  };

  if (allFilteredCount === 0) {
    return (
      <div className="bg-white dark:bg-[#1A2633] border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center shadow-sm">
        <div className="mx-auto size-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mb-3">
          <Users size={22} aria-hidden="true" />
        </div>
        <h3 className="text-sm font-black text-slate-800 dark:text-white">No leads match your current filters</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Try clearing your search query or switching to All Stages / All Staff.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-[#1A2633] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
      {/* Page-vs-Filtered Multi-Select Helper Strip */}
      {allOnPageSelected && allFilteredCount > visibleIds.length && selectedLeadIds.length < allFilteredCount && (
        <div className="px-4 py-2 bg-primary/10 border-b border-primary/20 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-700 dark:text-slate-200">
          <span>
            All <strong>{visibleIds.length}</strong> leads on this page are selected.
          </span>
          <button
            type="button"
            onClick={onSelectAllFiltered}
            className="font-black text-primary hover:underline cursor-pointer"
          >
            Select all {allFilteredCount} matching leads
          </button>
        </div>
      )}
      {selectedLeadIds.length >= allFilteredCount && allFilteredCount > visibleIds.length && (
        <div className="px-4 py-2 bg-primary/10 border-b border-primary/20 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-700 dark:text-slate-200">
          <span>
            All <strong>{allFilteredCount}</strong> matching leads are selected.
          </span>
          <button
            type="button"
            onClick={onClearSelection}
            className="font-black text-primary hover:underline cursor-pointer"
          >
            Clear selection
          </button>
        </div>
      )}

      {/* Desktop Semantic Sticky-Header Table */}
      <div
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        className="hidden sm:block overflow-x-auto max-h-[68vh] overflow-y-auto"
      >
        <table className="w-full text-left border-separate border-spacing-0 min-w-[920px]">
          <caption id={captionId} className="sr-only">
            Leads pipeline table with sorting, quick contact actions, and stage selection
          </caption>
          <thead className="sticky top-0 z-10 bg-slate-50/95 dark:bg-slate-900/95 backdrop-blur-sm">
            <tr>
              {canManage && (
                <th scope="col" className="w-11 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
                  <input
                    type="checkbox"
                    aria-label="Select all leads on this page"
                    checked={allOnPageSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someOnPageSelected;
                    }}
                    onChange={onToggleSelectPage}
                    className="rounded border-slate-300 text-primary focus:ring-primary h-4 w-4 cursor-pointer"
                  />
                </th>
              )}
              <th
                scope="col"
                aria-sort={sortField === 'name' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : undefined}
                className="border-b border-slate-200 dark:border-slate-800 text-left"
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => onSort('name')}
                  className="w-full px-3 py-3 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <span>Lead</span>
                  {renderSortIcon('name')}
                </button>
              </th>
              <th
                scope="col"
                aria-sort={sortField === 'destination' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : undefined}
                className="border-b border-slate-200 dark:border-slate-800 text-left"
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => onSort('destination')}
                  className="w-full px-3 py-3 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <span>Destination &amp; Travel</span>
                  {renderSortIcon('destination')}
                </button>
              </th>
              <th
                scope="col"
                aria-sort={sortField === 'nextFollowUp' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : undefined}
                className="border-b border-slate-200 dark:border-slate-800 text-left"
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => onSort('nextFollowUp')}
                  className="w-full px-3 py-3 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <span>Next Follow-Up</span>
                  {renderSortIcon('nextFollowUp')}
                </button>
              </th>
              <th
                scope="col"
                aria-sort={sortField === 'potentialValue' ? (sortOrder === 'asc' ? 'ascending' : 'descending') : undefined}
                className="border-b border-slate-200 dark:border-slate-800 text-left"
              >
                <button
                  type="button"
                  aria-description="Sortable"
                  onClick={() => onSort('potentialValue')}
                  className="w-full px-3 py-3 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <span>Value &amp; Owner</span>
                  {renderSortIcon('potentialValue')}
                </button>
              </th>
              <th
                scope="col"
                className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-right text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400"
              >
                Stage &amp; Actions
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {paginatedLeads.map(lead => {
              const isSelected = selectedLeadIds.includes(lead.id);
              const isActive = activeLeadId === lead.id;
              const isPartner = Boolean(lead.partnerId || lead.source === 'Partner Referral');
              const isHotLead = lead.status === 'Hot' || (lead.potentialValue || 0) >= 150000 || lead.priority === 'High';
              const nextFu = getNextFollowUp(lead.id);
              const fuDate = nextFu?.scheduledAt ? new Date(nextFu.scheduledAt) : null;
              const isFuOverdue = fuDate ? fuDate.getTime() < Date.now() : false;
              const isFuToday = fuDate ? fuDate.toDateString() === new Date().toDateString() : false;
              const travelBadge = getTravelUrgencyBadge(lead.startDate);
              const linkedItins = findLinkedPackagesForLead(lead, packages);
              const primaryItin = linkedItins[0];
              const assignedIds = getLeadAssignedIds(lead);
              const primaryStaff = assignedIds.length > 0 ? staff.find(s => String(s.id) === assignedIds[0]) : undefined;
              const stageMeta = STAGE_VISUAL_META[lead.status as LeadStage] || STAGE_VISUAL_META.New;
              const locked = isLeadLocked(lead);

              const leftAccent = isSelected
                ? 'border-l-primary bg-primary/5 dark:bg-primary/10'
                : isActive
                  ? 'border-l-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/25'
                  : isHotLead
                    ? 'border-l-rose-500 hover:bg-slate-50/90 dark:hover:bg-slate-800/60'
                    : isPartner
                      ? 'border-l-violet-500 hover:bg-violet-50/30 dark:hover:bg-violet-950/20'
                      : 'border-l-transparent hover:bg-slate-50/90 dark:hover:bg-slate-800/60';

              return (
                <tr
                  key={lead.id}
                  onClick={() => onSelectLead(lead.id)}
                  className={`cursor-pointer transition-colors group border-l-4 ${leftAccent}`}
                >
                  {canManage && (
                    <td
                      className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800/80 align-middle"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        aria-label={`Select ${lead.name}`}
                        checked={isSelected}
                        onChange={(e) => onToggleSelectRow(lead.id, e)}
                        className="rounded border-slate-300 text-primary focus:ring-primary h-4 w-4 cursor-pointer"
                      />
                    </td>
                  )}

                  {/* Column 1: Lead Identity */}
                  <td className="px-3 py-3.5 border-b border-slate-100 dark:border-slate-800/80 align-middle max-w-[260px]">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`h-9 w-9 shrink-0 rounded-full flex items-center justify-center font-black text-xs ${lead.avatarColor || 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}>
                        {lead.name?.charAt(0)?.toUpperCase() || '?'}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-sm text-slate-900 dark:text-white truncate max-w-[165px]">
                            {lead.name}
                          </span>
                          {lead.status === 'Hot' && (
                            <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-900/40 text-rose-700 dark:text-rose-300">
                              Hot
                            </span>
                          )}
                          {isPartner && (
                            <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300">
                              Partner
                            </span>
                          )}
                          {lead.isReturningCustomer && (
                            <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">
                              Repeat
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {lead.leadNumber ? (
                            <span className="font-mono font-bold text-primary mr-1.5">
                              LD-{String(lead.leadNumber).padStart(4, '0')}
                            </span>
                          ) : null}
                          <span>{lead.phone || lead.email || 'No contact'}</span>
                        </p>
                      </div>
                    </div>
                  </td>

                  {/* Column 2: Destination + Travel Date + Linked Proposal */}
                  <td className="px-3 py-3.5 border-b border-slate-100 dark:border-slate-800/80 align-middle max-w-[240px]">
                    <div className="flex items-center gap-1.5 text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                      <MapPin size={13} aria-hidden="true" className="text-slate-400 shrink-0" />
                      <span className="truncate">{lead.destination || 'Destination TBD'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {travelBadge ? (
                        <span
                          className={`inline-flex items-center gap-1 font-bold px-1.5 py-0.5 rounded ${
                            travelBadge.isSoon
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          <Calendar size={10} aria-hidden="true" />
                          {travelBadge.label}
                        </span>
                      ) : (
                        <span>Added {new Date(lead.addedOn).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
                      )}
                      {lead.travelers && <span className="truncate max-w-[110px]">· {lead.travelers}</span>}
                    </div>
                    {primaryItin && (
                      <div className="mt-1">
                        <Link
                          to={`/admin/itinerary-builder?edit=${encodeURIComponent(String(primaryItin.id))}&leadId=${encodeURIComponent(String(lead.id))}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-800/50 px-1.5 py-0.5 rounded hover:bg-indigo-100 transition-colors"
                          title={`Open saved itinerary: ${primaryItin.title}`}
                        >
                          <FileText size={10} aria-hidden="true" />
                          <span className="truncate max-w-[130px]">
                            {primaryItin.proposalStatus || 'Draft'} Itinerary
                          </span>
                          <ExternalLink size={9} aria-hidden="true" />
                        </Link>
                      </div>
                    )}
                  </td>

                  {/* Column 3: Next Follow-Up */}
                  <td className="px-3 py-3.5 border-b border-slate-100 dark:border-slate-800/80 align-middle max-w-[210px]">
                    {nextFu ? (
                      <div className="space-y-0.5">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-bold ${
                            isFuOverdue
                              ? 'text-rose-600 dark:text-rose-400'
                              : isFuToday
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <Clock size={12} aria-hidden="true" />
                          {isFuOverdue
                            ? `Overdue · ${fuDate?.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
                            : isFuToday
                              ? `Today, ${fuDate?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                              : fuDate?.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                        </span>
                        <p className="text-[11px] text-slate-400 truncate max-w-[190px]">
                          {nextFu.type}: {nextFu.description || 'Scheduled follow-up'}
                        </p>
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400 italic">No task scheduled</span>
                    )}
                  </td>

                  {/* Column 4: Value + Owner */}
                  <td className="px-3 py-3.5 border-b border-slate-100 dark:border-slate-800/80 align-middle">
                    <p className="text-sm font-black text-slate-900 dark:text-white whitespace-nowrap">
                      {formatPrice(lead.potentialValue || 0)}
                    </p>
                    {assignedIds.length > 0 ? (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 max-w-[150px]">
                        {primaryStaff?.name || `Staff #${assignedIds[0]}`}
                        {assignedIds.length > 1 ? ` +${assignedIds.length - 1}` : ''}
                      </p>
                    ) : (
                      <span className="inline-block text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded mt-0.5">
                        Unassigned
                      </span>
                    )}
                  </td>

                  {/* Column 5: Inline Stage Switcher + Always-Tappable Quick Actions */}
                  <td
                    className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800/80 align-middle text-right"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex flex-col items-end gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <TripFormShareButton
                          leadId={lead.id}
                          clientName={lead.name}
                          clientPhone={lead.whatsapp || lead.phone}
                          status={lead.tripFormStatus}
                          variant="icon"
                        />
                        {canManage ? (
                          <div className="inline-flex items-center gap-1">
                            {locked && <Lock size={11} className="text-amber-600 shrink-0" aria-label="Stage locked to booking" />}
                            <select
                              aria-label={`Change stage for ${lead.name}`}
                              value={lead.status}
                              disabled={locked}
                              onChange={(e) => onStageChange(lead, e.target.value as LeadStage)}
                              className={`text-xs font-bold px-2.5 py-1 rounded-full border outline-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-70 ${stageMeta.pillBg} ${stageMeta.pillText}`}
                            >
                              {LEAD_STAGES.map(st => (
                                <option key={st} value={st} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                                  {st}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <span className={`px-2.5 py-1 rounded-full border text-xs font-bold ${stageMeta.pillBg} ${stageMeta.pillText}`}>
                            {lead.status}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {lead.phone && (
                          <a
                            href={`tel:${lead.phone}`}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-primary hover:bg-primary/10 transition-colors"
                            title={`Call ${lead.phone}`}
                            aria-label={`Call ${lead.name}`}
                          >
                            <Phone size={13} aria-hidden="true" />
                          </a>
                        )}
                        {(lead.whatsapp || lead.phone) && (
                          <a
                            href={`https://wa.me/${(lead.whatsapp || lead.phone).replace(/\D/g, '')}`}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors"
                            title="WhatsApp Client"
                            aria-label={`WhatsApp ${lead.name}`}
                          >
                            <MessageCircle size={13} aria-hidden="true" />
                          </a>
                        )}
                        {lead.email && (
                          <a
                            href={`mailto:${lead.email}`}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 transition-colors"
                            title="Email Client"
                            aria-label={`Email ${lead.name}`}
                          >
                            <Mail size={13} aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Card List */}
      <div className="sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
        {paginatedLeads.map(lead => {
          const isSelected = selectedLeadIds.includes(lead.id);
          const stageMeta = STAGE_VISUAL_META[lead.status as LeadStage] || STAGE_VISUAL_META.New;
          const travelBadge = getTravelUrgencyBadge(lead.startDate);
          const nextFu = getNextFollowUp(lead.id);

          return (
            <div
              key={lead.id}
              onClick={() => onSelectLead(lead.id)}
              className={`p-3.5 border-l-4 transition-colors cursor-pointer ${
                isSelected ? 'border-l-primary bg-primary/5' : stageMeta.accentBorder
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {canManage && (
                    <input
                      type="checkbox"
                      aria-label={`Select ${lead.name}`}
                      checked={isSelected}
                      onChange={(e) => onToggleSelectRow(lead.id, e)}
                      onClick={(e) => e.stopPropagation()}
                      className="rounded border-slate-300 text-primary h-4 w-4 shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{lead.name}</h3>
                    <p className="text-xs text-slate-500 truncate">
                      {lead.destination || 'Destination TBD'}
                      {travelBadge ? ` · ${travelBadge.label}` : ''}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-xs font-black text-slate-900 dark:text-white">
                    {formatPriceCompact(lead.potentialValue || 0)}
                  </p>
                  <span className={`inline-block mt-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${stageMeta.pillBg} ${stageMeta.pillText}`}>
                    {lead.status}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800/70">
                <span className="text-[11px] text-slate-500 truncate">
                  {nextFu
                    ? `Next: ${new Date(nextFu.scheduledAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
                    : 'No follow-up'}
                </span>
                <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                  {lead.phone && (
                    <a
                      href={`tel:${lead.phone}`}
                      aria-label={`Call ${lead.name}`}
                      className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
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
                      className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                    >
                      <MessageCircle size={12} aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Pagination Footer */}
      <div className="px-4 sm:px-6 bg-slate-50/50 dark:bg-slate-900/40">
        <Pagination
          currentPage={paginationProps.currentPage}
          totalItems={paginationProps.totalItems}
          itemsPerPage={paginationProps.itemsPerPage}
          onPageChange={paginationProps.onPageChange}
          onItemsPerPageChange={paginationProps.onItemsPerPageChange}
          itemsPerPageOptions={[10, 25, 50, 100]}
        />
      </div>
    </div>
  );
};
