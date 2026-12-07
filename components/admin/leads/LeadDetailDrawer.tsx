import React, { useEffect, useId, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar, CheckCircle2, ChevronLeft, ChevronRight, Clock, Copy, Crown,
  Edit2, ExternalLink, FileText, Lock, Mail, MapPin, MessageCircle, Mic,
  Phone, Plus, Save, Ticket, Trash2, Users, X, Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { VoiceBeam } from 'voice-glow';
import {
  Booking, Customer, FollowUpType, Lead, Package, StaffMember, Task,
} from '../../../types';
import { formatPrice } from '../../../utils/packageUtils';
import BrandSelect from '../../ui/BrandSelect';
import BrandDatePicker from '../../ui/BrandDatePicker';
import { TripFormShareButton } from '../TripFormShareButton';
import { TripDetailsRequirementsCard } from '../TripDetailsRequirementsCard';
import { EntityAuditTimeline } from '../EntityAuditTimeline';
import { GuestPreferencesDisplay } from '../GuestPreferencesDisplay';
import { LeadWhatsAppPanel } from '../whatsapp/LeadWhatsAppPanel';
import {
  LEAD_STAGES,
  LeadStage,
  STAGE_VISUAL_META,
  findLinkedPackagesForLead,
  getLeadAssignedIds,
} from './leadsUiHelpers';

export interface LeadDetailDrawerProps {
  selectedLead: Lead | null;
  linkedBooking: Booking | null;
  isLeadLockedToBooking: boolean;
  packages: Package[];
  staff: StaffMember[];
  transfers: any[];
  currentUser: any;
  leadLoyalty: any;
  leadChecklist: Task[];
  completedLeadCount: number;
  leadChecklistProgress: number;
  playbookKeys: { leadStages: string[]; bookingTypes: string[] };
  canManage: boolean;
  canDeleteLead: boolean;
  canConvertLeadToBooking: boolean;
  isConverting: boolean;
  hasPrevLead: boolean;
  hasNextLead: boolean;
  currentPositionLabel: string;
  onSelectPrevLead: () => void;
  onSelectNextLead: () => void;
  onClose: () => void;
  onOpenEmailModal: (lead: Lead) => void;
  onOpenEditModal: () => void;
  onDeleteLead: () => void;
  onOpenTransferModal: () => void;
  onStageChange: (lead: Lead, newStage: string) => void;
  onConvertToBooking: () => void;
  onCreateQuotation: () => void;
  onBuildItinerary: (leadId: string) => void;
  // Activity log & voice dictation
  noteContent: string;
  setNoteContent: (val: string) => void;
  isDictating: boolean;
  micStream: MediaStream | null;
  onToggleVoiceDictation: () => void;
  isReminderSet: boolean;
  setIsReminderSet: (val: boolean) => void;
  followUpType: FollowUpType;
  setFollowUpType: (val: FollowUpType) => void;
  reminderDate: string;
  setReminderDate: (val: string) => void;
  followUpPriority: 'High' | 'Medium' | 'Low';
  setFollowUpPriority: (val: 'High' | 'Medium' | 'Low') => void;
  onSaveLog: () => void;
  editingLogId: string | null;
  setEditingLogId: (id: string | null) => void;
  editLogContent: string;
  setEditLogContent: (val: string) => void;
  onUpdateLog: (logId: string) => void;
  onDeleteLog: (logId: string) => void;
  // Tasks & Playbook controls
  leadModalTab: 'info' | 'tripForm' | 'tasks' | 'chat' | 'whatsapp';
  setLeadModalTab: (tab: 'info' | 'tripForm' | 'tasks' | 'chat' | 'whatsapp') => void;
  taskFilter: 'all' | 'pending' | 'inprogress' | 'completed' | 'overdue';
  setTaskFilter: (f: 'all' | 'pending' | 'inprogress' | 'completed' | 'overdue') => void;
  showOnlyMine: boolean;
  setShowOnlyMine: (v: boolean) => void;
  selectedPredefinedPlaybookStatus: string;
  setSelectedPredefinedPlaybookStatus: (s: string) => void;
  showPlaybookConfirm: boolean;
  setShowPlaybookConfirm: (v: boolean) => void;
  onGeneratePlaybook: () => void;
  onConfirmGeneratePlaybook: () => void;
  completionNoteTask: Task | null;
  setCompletionNoteTask: (t: Task | null) => void;
  completionNoteText: string;
  setCompletionNoteText: (v: string) => void;
  onConfirmCompletion: () => void;
  editingTaskId: string | null;
  setEditingTaskId: (id: string | null) => void;
  editingTaskTitle: string;
  setEditingTaskTitle: (v: string) => void;
  reassigningTaskId: string | null;
  setReassigningTaskId: (id: string | null) => void;
  onToggleTask: (task: Task) => void;
  onSaveTaskEdit: (task: Task) => void;
  onDeleteTask: (taskId: string) => void;
  onReassignTask: (taskId: string, staffId: string) => void;
  onMarkAllComplete: () => void;
  onClearCompleted: () => void;
  showManualTaskForm: boolean;
  setShowManualTaskForm: (v: boolean) => void;
  manualTaskTitle: string;
  setManualTaskTitle: (v: string) => void;
  manualTaskDueDate: string;
  setManualTaskDueDate: (v: string) => void;
  manualTaskPriority: 'Low' | 'Medium' | 'High' | 'Urgent';
  setManualTaskPriority: (v: 'Low' | 'Medium' | 'High' | 'Urgent') => void;
  manualTaskAssignee: string;
  setManualTaskAssignee: (v: string) => void;
  onAddManualTask: (e: React.FormEvent) => void;
  // Partner Chat
  chatInput: string;
  setChatInput: (v: string) => void;
  onSendStaffMessage: (e: React.FormEvent) => void;
  // Child modals layering inside active top-layer popup
  hasActiveChildModal?: boolean;
  overlayChildren?: React.ReactNode;
}

export const LeadDetailDrawer: React.FC<LeadDetailDrawerProps> = ({
  selectedLead,
  linkedBooking,
  isLeadLockedToBooking,
  packages,
  staff,
  transfers,
  currentUser,
  leadLoyalty,
  leadChecklist,
  completedLeadCount,
  leadChecklistProgress,
  playbookKeys,
  canManage,
  canDeleteLead,
  canConvertLeadToBooking,
  isConverting,
  hasPrevLead,
  hasNextLead,
  currentPositionLabel,
  onSelectPrevLead,
  onSelectNextLead,
  onClose,
  onOpenEmailModal,
  onOpenEditModal,
  onDeleteLead,
  onOpenTransferModal,
  onStageChange,
  onConvertToBooking,
  onCreateQuotation,
  onBuildItinerary,
  noteContent,
  setNoteContent,
  isDictating,
  micStream,
  onToggleVoiceDictation,
  isReminderSet,
  setIsReminderSet,
  followUpType,
  setFollowUpType,
  reminderDate,
  setReminderDate,
  followUpPriority,
  setFollowUpPriority,
  onSaveLog,
  editingLogId,
  setEditingLogId,
  editLogContent,
  setEditLogContent,
  onUpdateLog,
  onDeleteLog,
  leadModalTab,
  setLeadModalTab,
  taskFilter,
  setTaskFilter,
  showOnlyMine,
  setShowOnlyMine,
  selectedPredefinedPlaybookStatus,
  setSelectedPredefinedPlaybookStatus,
  showPlaybookConfirm,
  setShowPlaybookConfirm,
  onGeneratePlaybook,
  onConfirmGeneratePlaybook,
  completionNoteTask,
  setCompletionNoteTask,
  completionNoteText,
  setCompletionNoteText,
  onConfirmCompletion,
  editingTaskId,
  setEditingTaskId,
  editingTaskTitle,
  setEditingTaskTitle,
  reassigningTaskId,
  setReassigningTaskId,
  onToggleTask,
  onSaveTaskEdit,
  onDeleteTask,
  onReassignTask,
  onMarkAllComplete,
  onClearCompleted,
  showManualTaskForm,
  setShowManualTaskForm,
  manualTaskTitle,
  setManualTaskTitle,
  manualTaskDueDate,
  setManualTaskDueDate,
  manualTaskPriority,
  setManualTaskPriority,
  manualTaskAssignee,
  setManualTaskAssignee,
  onAddManualTask,
  chatInput,
  setChatInput,
  onSendStaffMessage,
  hasActiveChildModal = false,
  overlayChildren,
}) => {
  const uid = useId();
  const titleId = `${uid}-drawer-title`;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const pressedOutsideRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isOpen = Boolean(selectedLead);
  const hasSubOverlay = Boolean(showPlaybookConfirm || completionNoteTask || hasActiveChildModal);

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

  // Reset scroll to top when stepping between leads via Prev / Next
  useEffect(() => {
    if (selectedLead?.id && bodyScrollRef.current) {
      bodyScrollRef.current.scrollTop = 0;
    }
  }, [selectedLead?.id]);

  // Fallback for Esc closing internal sub-overlays vs closing outer dialog
  useEffect(() => {
    if (!selectedLead) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && hasSubOverlay) {
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [selectedLead, hasSubOverlay]);

  if (!selectedLead) return null;

  const linkedItins = findLinkedPackagesForLead(selectedLead, packages);
  const assignedIds = getLeadAssignedIds(selectedLead);
  const stageMeta = STAGE_VISUAL_META[selectedLead.status as LeadStage] || STAGE_VISUAL_META.New;

  const safeDateLabel = (ds?: string) => {
    if (!ds) return null;
    const d = new Date(ds);
    if (isNaN(d.getTime()) || d.getFullYear() <= 1900) return null;
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const formattedStart = safeDateLabel(selectedLead.startDate);
  const formattedEnd = safeDateLabel(selectedLead.endDate);
  const dateDisplay = !formattedStart
    ? 'Flexible / Not set'
    : formattedEnd && formattedEnd !== formattedStart
      ? `${formattedStart} – ${formattedEnd}`
      : formattedStart;

  const isInsideInteractivePopup = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return false;
    if (panelRef.current?.contains(target)) return true;
    return Boolean(target.closest('[data-portal-popup="true"], [role="listbox"], [data-child-modal-root="true"]'));
  };

  const isOutsidePopupPanel = (e: React.PointerEvent<HTMLDialogElement>) => {
    if (isInsideInteractivePopup(e.target)) return false;
    const rect = panelRef.current?.getBoundingClientRect();
    if (!rect) return e.target === dialogRef.current;
    return e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: hasSubOverlay ? 'none' : 'any' } as any)}
      onCancel={(e) => {
        if (hasSubOverlay) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = '';
        if (!hasSubOverlay) onCloseRef.current();
      }}
      onPointerDown={(e) => {
        if (hasSubOverlay) {
          pressedOutsideRef.current = false;
          return;
        }
        pressedOutsideRef.current = isOutsidePopupPanel(e);
      }}
      onPointerUp={(e) => {
        if (hasSubOverlay) {
          pressedOutsideRef.current = false;
          return;
        }
        // Only treat click-outside here when native closedby isn't supported or clicking outside dialog rect
        const supportsClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
        if (pressedOutsideRef.current && isOutsidePopupPanel(e) && (!supportsClosedBy || e.target === dialogRef.current)) {
          onClose();
        }
        pressedOutsideRef.current = false;
      }}
      className="portal-dialog w-[calc(100%-1rem)] sm:w-[calc(100%-2rem)] max-w-5xl mx-auto"
    >
      <div
        ref={panelRef}
        className="w-full max-h-[92dvh] sm:max-h-[90dvh] bg-white dark:bg-[#1A2633] rounded-3xl sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
      >
        {/* Sticky Popup Header */}
        <header className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`h-11 w-11 shrink-0 rounded-full flex items-center justify-center font-black text-base ${selectedLead.avatarColor || 'bg-blue-100 text-blue-700'}`}>
                {selectedLead.name?.charAt(0)?.toUpperCase() || '?'}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 id={titleId} className="text-lg sm:text-xl font-black text-slate-900 dark:text-white truncate max-w-[300px]">
                    {selectedLead.name}
                  </h1>
                  <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${stageMeta.pillBg} ${stageMeta.pillText}`}>
                    {selectedLead.status}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5 truncate">
                  {selectedLead.leadNumber && (
                    <span className="font-mono font-bold text-primary">
                      LD-{String(selectedLead.leadNumber).padStart(4, '0')}
                    </span>
                  )}
                  <MapPin size={12} aria-hidden="true" />
                  <span>{selectedLead.destination || 'Destination TBD'}</span>
                  {selectedLead.partnerId && (
                    <span className="ml-1 px-2 py-0.5 rounded bg-violet-100 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 text-[10px] font-bold">
                      Partner: {selectedLead.partnerName || selectedLead.partnerId}
                    </span>
                  )}
                </p>
              </div>
            </div>

            {/* Sequential Prev/Next + Actions */}
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="flex items-center bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-0.5 mr-1">
                <button
                  type="button"
                  onClick={onSelectPrevLead}
                  disabled={!hasPrevLead}
                  title="Previous Lead"
                  aria-label="Previous Lead"
                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ChevronLeft size={16} aria-hidden="true" />
                </button>
                <span className="px-2 text-[10px] font-bold text-slate-500 dark:text-slate-400 select-none">
                  {currentPositionLabel}
                </span>
                <button
                  type="button"
                  onClick={onSelectNextLead}
                  disabled={!hasNextLead}
                  title="Next Lead"
                  aria-label="Next Lead"
                  className="p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </div>

              <Link
                to={
                  selectedLead.customerId
                    ? `/admin/customers?id=${encodeURIComponent(selectedLead.customerId)}`
                    : `/admin/customers?search=${encodeURIComponent(selectedLead.email || selectedLead.phone || selectedLead.name)}`
                }
                onClick={onClose}
                title="Open in Customer 360° Hub"
                className="px-2.5 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-primary hover:text-primary rounded-xl inline-flex items-center gap-1 transition-colors"
              >
                <Users size={13} aria-hidden="true" />
                <span className="hidden sm:inline">Customer 360°</span>
              </Link>
              <button
                type="button"
                onClick={() => onOpenEmailModal(selectedLead)}
                title="Send Branded Email"
                aria-label="Send Email"
                className="p-2 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-xl cursor-pointer"
              >
                <Mail size={17} aria-hidden="true" />
              </button>
              {canManage && (
                <button
                  type="button"
                  onClick={onOpenEditModal}
                  title="Edit Lead"
                  aria-label="Edit Lead"
                  className="p-2 text-slate-500 hover:text-primary hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
                >
                  <Edit2 size={17} aria-hidden="true" />
                </button>
              )}
              {canManage && canDeleteLead && (
                <button
                  type="button"
                  onClick={onDeleteLead}
                  title="Delete Lead"
                  aria-label="Delete Lead"
                  className="p-2 text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 rounded-xl cursor-pointer"
                >
                  <Trash2 size={17} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                autoFocus
                onClick={onClose}
                title="Close Popup"
                aria-label="Close Lead Popup"
                className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
              >
                <X size={19} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Interactive Stage Stepper */}
          {canManage && (
            <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {LEAD_STAGES.map((stage, idx) => {
                  const isActive = selectedLead.status === stage;
                  const isLockedStage = isLeadLockedToBooking && stage !== 'Converted';
                  const stageColors: Record<LeadStage, string> = {
                    New: 'bg-blue-600 text-white',
                    Warm: 'bg-amber-600 text-white',
                    Hot: 'bg-rose-600 text-white',
                    'Offer Sent': 'bg-purple-600 text-white',
                    Converted: 'bg-emerald-600 text-white',
                    Cold: 'bg-slate-600 text-white',
                  };
                  return (
                    <button
                      key={stage}
                      type="button"
                      disabled={isLockedStage}
                      onClick={() => onStageChange(selectedLead, stage)}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all shrink-0 cursor-pointer ${
                        isActive
                          ? `${stageColors[stage]} shadow-sm`
                          : isLockedStage
                            ? 'bg-slate-100/70 dark:bg-slate-800/40 text-slate-300 dark:text-slate-600 cursor-not-allowed'
                            : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      <span className="opacity-75 font-mono">{idx + 1}.</span>
                      <span>{stage}</span>
                      {isActive && <CheckCircle2 size={11} aria-hidden="true" />}
                      {isLockedStage && <Lock size={10} aria-hidden="true" />}
                    </button>
                  );
                })}
                <div className="ml-auto shrink-0">
                  <TripFormShareButton
                    leadId={selectedLead.id}
                    clientName={selectedLead.name}
                    clientPhone={selectedLead.whatsapp || selectedLead.phone}
                    status={selectedLead.tripFormStatus}
                    variant="button"
                  />
                </div>
              </div>
              {isLeadLockedToBooking && linkedBooking && (
                <div className="mt-2 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-center justify-between text-xs text-amber-800 dark:text-amber-300">
                  <span className="flex items-center gap-1.5 truncate">
                    <Lock size={12} aria-hidden="true" className="shrink-0" />
                    Locked to Booking #{linkedBooking.bookingNumber || linkedBooking.id}
                  </span>
                  <Link
                    to={`/admin/bookings?search=${encodeURIComponent(linkedBooking.customer || '')}`}
                    onClick={onClose}
                    className="font-bold text-amber-700 dark:text-amber-300 hover:underline shrink-0 ml-2"
                  >
                    View Booking →
                  </Link>
                </div>
              )}
            </div>
          )}

          {/* Workspace Tabs */}
          <div role="tablist" aria-label="Lead workspace sections" className="flex gap-5 mt-3 -mb-4">
            <button
              type="button"
              role="tab"
              aria-selected={leadModalTab === 'info'}
              onClick={() => setLeadModalTab('info')}
              className={`text-xs font-bold pb-3 border-b-2 transition-colors cursor-pointer ${
                leadModalTab === 'info'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Details &amp; Activity ({selectedLead.logs?.length || 0})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={leadModalTab === 'tripForm'}
              onClick={() => setLeadModalTab('tripForm')}
              className={`text-xs font-bold pb-3 border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer ${
                leadModalTab === 'tripForm'
                  ? 'border-amber-500 text-amber-700 dark:text-amber-300'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span>Trip Form &amp; Specs</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black ${
                selectedLead.tripFormStatus === 'Submitted' ? 'bg-emerald-500 text-white' : 'bg-amber-100 text-amber-800'
              }`}>
                {selectedLead.tripFormStatus === 'Submitted' ? 'Filled' : 'Form'}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={leadModalTab === 'tasks'}
              onClick={() => setLeadModalTab('tasks')}
              className={`text-xs font-bold pb-3 border-b-2 flex items-center gap-1.5 transition-colors cursor-pointer ${
                leadModalTab === 'tasks'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span>Tasks &amp; Playbook</span>
              {leadChecklist.filter(t => t.status !== 'Completed').length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-rose-500 text-white">
                  {leadChecklist.filter(t => t.status !== 'Completed').length}
                </span>
              )}
            </button>
            {selectedLead.partnerId && (
              <button
                type="button"
                role="tab"
                aria-selected={leadModalTab === 'chat'}
                onClick={() => setLeadModalTab('chat')}
                className={`text-xs font-bold pb-3 border-b-2 transition-colors cursor-pointer ${
                  leadModalTab === 'chat'
                    ? 'border-primary text-primary'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Partner Chat
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={leadModalTab === 'whatsapp'}
              onClick={() => setLeadModalTab('whatsapp')}
              className={`text-xs font-bold pb-3 border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1 ${
                leadModalTab === 'whatsapp'
                  ? 'border-[#25D366] text-[#25D366]'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              WhatsApp
            </button>
          </div>
        </header>

        {/* Scrollable Body */}
        <div ref={bodyScrollRef} className="flex-1 overflow-y-auto p-5">
          {/* Returning Customer + Loyalty Banners */}
          {selectedLead.isReturningCustomer && selectedLead.customerId && (
            <div className="mb-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-black text-amber-900 dark:text-amber-300">
                  Returning Customer: {selectedLead.matchedCustomerName || selectedLead.name}
                  {selectedLead.matchedCustomerBookingsCount ? ` (${selectedLead.matchedCustomerBookingsCount} past trips)` : ''}
                </p>
              </div>
              <Link
                to={`/admin/customers?id=${encodeURIComponent(String(selectedLead.customerId))}`}
                onClick={onClose}
                className="text-xs font-black text-amber-700 dark:text-amber-300 hover:underline shrink-0"
              >
                View Profile →
              </Link>
            </div>
          )}

          {leadLoyalty && (
            <div className="mb-4 p-3 rounded-xl bg-purple-50/70 dark:bg-purple-950/25 border border-purple-200 dark:border-purple-800/40 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-purple-900 dark:text-purple-200">
                <Crown size={14} aria-hidden="true" className="text-purple-600 shrink-0" />
                <span>
                  {leadLoyalty.activeMembership
                    ? `${leadLoyalty.activeMembership.tier} Member (${leadLoyalty.activeMembership.planName})`
                    : 'Eligible Repeat-Guest Offers'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {leadLoyalty.eligibleCoupons?.slice(0, 2).map(({ coupon }: any) => (
                  <button
                    key={coupon.id}
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(coupon.code);
                      toast.success(`Coupon ${coupon.code} copied!`);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-purple-200 text-[10px] font-bold text-purple-800 cursor-pointer"
                  >
                    <Ticket size={10} aria-hidden="true" /> {coupon.code}
                  </button>
                ))}
                {leadLoyalty.whatsappOfferText && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(`Hi ${selectedLead.name}! ${leadLoyalty.whatsappOfferText}`);
                      toast.success('Loyalty offer copied!');
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-600 text-white text-[10px] font-bold cursor-pointer"
                  >
                    <Copy size={10} aria-hidden="true" /> Copy Offer
                  </button>
                )}
              </div>
            </div>
          )}

          {/* TAB 1: 2-Column Details & Timeline Workspace */}
          {leadModalTab === 'info' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* LEFT COLUMN: Contact + Workflow Actions + Saved Itineraries + Specs */}
              <div className="lg:col-span-5 space-y-4">
                {/* 1-Tap Communication */}
                <div className="grid grid-cols-3 gap-2">
                  <a
                    href={`tel:${selectedLead.phone}`}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-primary/50 hover:bg-primary/5 text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    <Phone size={14} className="text-blue-600" aria-hidden="true" />
                    Call
                  </a>
                  <a
                    href={`https://wa.me/${(selectedLead.whatsapp || selectedLead.phone)?.replace(/\D/g, '')}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-emerald-500/50 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    <MessageCircle size={14} className="text-emerald-600" aria-hidden="true" />
                    WhatsApp
                  </a>
                  <a
                    href={`mailto:${selectedLead.email}`}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-indigo-500/50 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    <Mail size={14} className="text-indigo-600" aria-hidden="true" />
                    Email
                  </a>
                </div>

                {/* Natural Workflow Actions: Itinerary -> Quotation -> Booking */}
                {(canManage || canConvertLeadToBooking) && (
                  <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 space-y-2">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                      Next Sales Step
                    </p>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => onBuildItinerary(selectedLead.id)}
                        className="w-full py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                      >
                        <Sparkles size={14} aria-hidden="true" /> Build Custom Itinerary
                      </button>
                    )}
                    {canManage && (
                      <button
                        type="button"
                        onClick={onCreateQuotation}
                        className="w-full py-2.5 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 text-slate-800 dark:text-slate-100 font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <FileText size={14} aria-hidden="true" /> Create Quotation / Invoice
                      </button>
                    )}
                    {canConvertLeadToBooking && (
                      selectedLead.status === 'Converted' && selectedLead.convertedBookingId ? (
                        <div className="w-full py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center justify-center gap-1.5">
                          <CheckCircle2 size={14} aria-hidden="true" /> Converted to Booking
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={onConvertToBooking}
                          disabled={isConverting}
                          className="w-full py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 text-white font-bold text-xs flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                        >
                          <CheckCircle2 size={14} aria-hidden="true" />
                          {isConverting ? 'Converting...' : 'Convert to Booking'}
                        </button>
                      )
                    )}
                  </div>
                )}

                {/* Linked Itineraries & Proposals Card */}
                <div className="p-3.5 rounded-2xl border border-indigo-200/80 dark:border-indigo-800/40 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[11px] font-black uppercase tracking-wider text-indigo-900 dark:text-indigo-200">
                      Saved Itineraries ({linkedItins.length})
                    </h3>
                  </div>
                  {linkedItins.length > 0 ? (
                    <div className="space-y-1.5">
                      {linkedItins.map(pkg => (
                        <Link
                          key={pkg.id}
                          to={`/admin/itinerary-builder?edit=${encodeURIComponent(String(pkg.id))}&leadId=${encodeURIComponent(String(selectedLead.id))}`}
                          className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white dark:bg-slate-800 border border-indigo-100 dark:border-indigo-800/50 hover:border-indigo-400 transition-colors text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 dark:text-white truncate">{pkg.title}</p>
                            <p className="text-[10px] text-slate-500">
                              {pkg.proposalStatus || 'Draft'}
                              {pkg.validity_date ? ` · Valid till ${String(pkg.validity_date).split('T')[0]}` : ''}
                            </p>
                          </div>
                          <ExternalLink size={13} className="text-indigo-600 shrink-0" aria-hidden="true" />
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      No custom itinerary built yet for this inquiry.
                    </p>
                  )}
                </div>

                {/* Contact & Trip Summary Grid */}
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141E28] space-y-3">
                  <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-400">
                    Trip &amp; Customer Snapshot
                  </h3>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Travel Dates</span>
                      <span className="font-bold text-slate-800 dark:text-white">{dateDisplay}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Travelers</span>
                      <span className="font-bold text-slate-800 dark:text-white">{selectedLead.travelers || 'Not set'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Est. Value</span>
                      <span className="font-black text-emerald-600">{formatPrice(selectedLead.potentialValue || 0)}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Source &amp; Type</span>
                      <span className="font-bold text-slate-800 dark:text-white">{selectedLead.source} · {selectedLead.type || 'Tour'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Phone</span>
                      <span className="font-bold text-slate-800 dark:text-white">{selectedLead.phone || '—'}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase block">Email</span>
                      <span className="font-bold text-slate-800 dark:text-white truncate block">{selectedLead.email || '—'}</span>
                    </div>
                  </div>

                  {/* Assigned Team */}
                  <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Assigned Team</span>
                      {canManage && selectedLead.assignedTo && (
                        <button
                          type="button"
                          onClick={onOpenTransferModal}
                          className="text-[10px] font-bold text-primary hover:underline cursor-pointer"
                        >
                          Transfer Ownership
                        </button>
                      )}
                    </div>
                    {assignedIds.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {assignedIds.map(sid => {
                          const sMember = staff.find(s => String(s.id) === sid);
                          return (
                            <span
                              key={sid}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                            >
                              {sMember?.name || `Staff #${sid}`}
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs italic text-amber-600">Unassigned — click Edit to assign staff</p>
                    )}
                    {transfers.some(tr => tr.item_type === 'Lead' && tr.item_id === selectedLead.id && tr.status === 'Pending') && (
                      <p className="mt-1.5 text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-1 rounded">
                        Pending transfer approval
                      </p>
                    )}
                  </div>
                </div>

                {/* Preferences & Collapsible Secondary Addresses */}
                {selectedLead.preferences && (
                  <GuestPreferencesDisplay value={selectedLead.preferences} />
                )}

                {(selectedLead.residentialAddress || selectedLead.officeAddress) && (
                  <details className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 text-xs">
                    <summary className="font-bold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                      Saved Addresses
                    </summary>
                    <div className="mt-2.5 space-y-2 text-slate-600 dark:text-slate-300">
                      {selectedLead.residentialAddress && (
                        <p><strong>Home:</strong> {selectedLead.residentialAddress}</p>
                      )}
                      {selectedLead.officeAddress && (
                        <p><strong>Office:</strong> {selectedLead.officeAddress}</p>
                      )}
                    </div>
                  </details>
                )}
              </div>

              {/* RIGHT COLUMN: Pinned Note & Follow-Up Composer + Activity Timeline + Audit Trail */}
              <div className="lg:col-span-7 space-y-4">
                {canManage && (
                  <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141E28] shadow-xs">
                    <div className="flex items-center justify-between mb-2">
                      <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                        Log Call / Follow-Up Note
                      </h3>
                      <button
                        type="button"
                        onClick={onToggleVoiceDictation}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                          isDictating
                            ? 'bg-rose-100 text-rose-700 animate-pulse'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                        }`}
                      >
                        <Mic size={12} aria-hidden="true" />
                        {isDictating ? 'Listening...' : 'Voice Dictate'}
                      </button>
                    </div>
                    <VoiceBeam stream={micStream} processing={isDictating}>
                      <textarea
                        rows={3}
                        aria-label="Activity note content"
                        value={noteContent}
                        onChange={(e) => setNoteContent(e.target.value)}
                        placeholder={isDictating ? 'Listening... speak call summary...' : 'Write call summary, client feedback, or price quote reaction...'}
                        className="w-full rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-2.5 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary/30"
                      />
                    </VoiceBeam>
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isReminderSet}
                          onChange={(e) => setIsReminderSet(e.target.checked)}
                          className="rounded border-slate-300 text-primary h-4 w-4"
                        />
                        <span>Schedule Next Follow-Up</span>
                      </label>
                      <button
                        type="button"
                        onClick={onSaveLog}
                        disabled={!noteContent.trim()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary hover:bg-primary-dark disabled:opacity-45 text-white text-xs font-bold shadow-xs cursor-pointer"
                      >
                        <Save size={13} aria-hidden="true" /> Save Note
                      </button>
                    </div>

                    {isReminderSet && (
                      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <BrandSelect
                          value={followUpType}
                          labelText="Follow-up channel"
                          onChange={(e) => setFollowUpType(e.target.value as FollowUpType)}
                          className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs font-bold"
                        >
                          {['Call', 'WhatsApp', 'Email', 'Meeting'].map(t => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </BrandSelect>
                        <BrandDatePicker
                          type="datetime-local"
                          value={reminderDate}
                          onChange={(e) => setReminderDate(e.target.value)}
                          className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs font-bold"
                        />
                        <BrandSelect
                          value={followUpPriority}
                          labelText="Priority"
                          onChange={(e) => setFollowUpPriority(e.target.value as any)}
                          className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-xs font-bold"
                        >
                          <option value="High">High Priority</option>
                          <option value="Medium">Med Priority</option>
                          <option value="Low">Low Priority</option>
                        </BrandSelect>
                      </div>
                    )}
                  </div>
                )}

                {/* Timeline */}
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141E28]">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 mb-3">
                    Activity Timeline
                  </h3>
                  <div className="space-y-4 pl-3 border-l-2 border-slate-100 dark:border-slate-800">
                    {selectedLead.logs && selectedLead.logs.length > 0 ? (
                      [...selectedLead.logs].reverse().map(log => (
                        <div key={log.id} className="relative pl-4 group">
                          <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary ring-4 ring-white dark:ring-[#141E28]" />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-800 dark:text-white capitalize">
                              {log.type}
                              <span className="ml-2 text-[10px] font-normal text-slate-400">
                                {new Date(log.timestamp).toLocaleDateString('en-IN')} · {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </span>
                            </span>
                            {log.type === 'Note' && canManage && (
                              <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100">
                                <button
                                  type="button"
                                  aria-label="Edit log"
                                  onClick={() => {
                                    setEditingLogId(log.id);
                                    setEditLogContent(log.content);
                                  }}
                                  className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-primary cursor-pointer"
                                >
                                  <Edit2 size={12} />
                                </button>
                                <button
                                  type="button"
                                  aria-label="Delete log"
                                  onClick={() => onDeleteLog(log.id)}
                                  className="p-1 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer"
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            )}
                          </div>
                          {editingLogId === log.id ? (
                            <div className="mt-1.5 space-y-2">
                              <textarea
                                rows={2}
                                value={editLogContent}
                                onChange={(e) => setEditLogContent(e.target.value)}
                                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-xs bg-white dark:bg-slate-900"
                              />
                              <div className="flex justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingLogId(null)}
                                  className="px-2.5 py-1 text-xs font-bold text-slate-500 cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onUpdateLog(log.id)}
                                  className="px-2.5 py-1 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer"
                                >
                                  Save
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 whitespace-pre-wrap leading-relaxed">
                              {log.content}
                            </p>
                          )}
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-slate-400 italic pl-2">No activity logged yet. Add a quick note above.</p>
                    )}
                  </div>
                </div>

                {/* Collapsible Staff Accountability Audit Trail */}
                <details className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40">
                  <summary className="text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                    Staff Accountability &amp; System Audit Trail
                  </summary>
                  <div className="mt-3">
                    <EntityAuditTimeline entityType="lead" entityId={selectedLead.id} />
                  </div>
                </details>
              </div>
            </div>
          )}

          {/* TAB 2: Trip Form & Specs */}
          {leadModalTab === 'tripForm' && (
            <TripDetailsRequirementsCard
              entityType="lead"
              entityId={selectedLead.id}
              clientName={selectedLead.name}
              clientPhone={selectedLead.whatsapp || selectedLead.phone}
            />
          )}

          {/* TAB 3: Tasks & Playbook */}
          {leadModalTab === 'tasks' && (() => {
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const isOverdue = (t: Task) => t.status !== 'Completed' && t.dueDate && new Date(t.dueDate) < today;
            const filteredTasks = leadChecklist.filter(t => {
              if (showOnlyMine && String(t.assignedTo) !== String(currentUser?.id) && String(t.assignedTo) !== String((currentUser as any)?.staffId)) return false;
              if (taskFilter === 'pending') return t.status === 'Pending';
              if (taskFilter === 'inprogress') return t.status === 'In Progress';
              if (taskFilter === 'completed') return t.status === 'Completed';
              if (taskFilter === 'overdue') return isOverdue(t);
              return true;
            });

            return (
              <div className="space-y-4">
                {showPlaybookConfirm && (
                  <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 backdrop-blur-sm">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 shadow-2xl max-w-sm w-full mx-4 space-y-3">
                      <h3 className="text-sm font-black text-slate-900 dark:text-white">Replace Playbook?</h3>
                      <p className="text-xs text-slate-500">
                        Loading <strong>{selectedPredefinedPlaybookStatus}</strong> replaces pending template tasks while keeping custom tasks intact.
                      </p>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setShowPlaybookConfirm(false)} className="flex-1 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 cursor-pointer">
                          Cancel
                        </button>
                        <button type="button" onClick={onConfirmGeneratePlaybook} className="flex-1 py-2 rounded-xl text-xs font-bold bg-primary text-white cursor-pointer">
                          Load Playbook
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {completionNoteTask && (
                  <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 backdrop-blur-sm">
                    <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 shadow-2xl max-w-sm w-full mx-4 space-y-3">
                      <h3 className="text-sm font-black text-slate-900 dark:text-white">Complete Task</h3>
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{completionNoteTask.title}</p>
                      <textarea
                        rows={3}
                        value={completionNoteText}
                        onChange={(e) => setCompletionNoteText(e.target.value)}
                        placeholder="Optional completion note..."
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-2.5 text-xs"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCompletionNoteTask(null);
                            setCompletionNoteText('');
                          }}
                          className="flex-1 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button type="button" onClick={onConfirmCompletion} className="flex-1 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white cursor-pointer">
                          Mark Done
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Progress + Playbook Picker */}
                <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-black text-slate-800 dark:text-white">
                      {selectedLead.status} Stage Checklist ({completedLeadCount}/{leadChecklist.length} · {leadChecklistProgress}%)
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <BrandSelect
                      value={selectedPredefinedPlaybookStatus}
                      labelText="Select playbook template"
                      onChange={(e) => setSelectedPredefinedPlaybookStatus(e.target.value)}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1.5 text-xs font-bold"
                    >
                      <optgroup label="Lead Stages">
                        {playbookKeys.leadStages.map(s => <option key={s} value={s}>{s} Playbook</option>)}
                      </optgroup>
                      <optgroup label="Service Types">
                        {playbookKeys.bookingTypes.map(t => <option key={t} value={t}>{t} Playbook</option>)}
                      </optgroup>
                    </BrandSelect>
                    <button
                      type="button"
                      onClick={onGeneratePlaybook}
                      className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer"
                    >
                      Load
                    </button>
                  </div>
                </div>

                {/* Filters */}
                <div className="flex flex-wrap items-center gap-2">
                  {(['all', 'pending', 'inprogress', 'completed', 'overdue'] as const).map(f => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setTaskFilter(f)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                        taskFilter === f ? 'bg-primary text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {f === 'inprogress' ? 'In Progress' : f.charAt(0).toUpperCase() + f.slice(1)}
                    </button>
                  ))}
                  <label className="ml-auto flex items-center gap-1.5 text-xs font-bold text-slate-500 cursor-pointer">
                    <input type="checkbox" checked={showOnlyMine} onChange={(e) => setShowOnlyMine(e.target.checked)} className="rounded accent-primary" />
                    My Tasks
                  </label>
                  {leadChecklist.some(t => t.status !== 'Completed') && (
                    <button type="button" onClick={onMarkAllComplete} className="text-[11px] font-bold text-emerald-600 hover:underline cursor-pointer">
                      Mark All Done
                    </button>
                  )}
                  {leadChecklist.some(t => t.status === 'Completed') && (
                    <button type="button" onClick={onClearCompleted} className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer">
                      Clear Done
                    </button>
                  )}
                </div>

                {/* Task Rows */}
                <div className="space-y-2">
                  {filteredTasks.length > 0 ? (
                    filteredTasks.map(task => {
                      const isCompleted = task.status === 'Completed';
                      const taskOverdue = isOverdue(task);
                      const ownerName = staff.find(s => String(s.id) === String(task.assignedTo))?.name || 'System';
                      return (
                        <div key={task.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141E28] flex items-start gap-3">
                          <button
                            type="button"
                            aria-label={`Toggle status for ${task.title}`}
                            onClick={() => onToggleTask(task)}
                            className={`mt-0.5 size-5 rounded-md border flex items-center justify-center shrink-0 cursor-pointer ${
                              isCompleted
                                ? 'bg-emerald-500 border-emerald-500 text-white'
                                : task.status === 'In Progress'
                                  ? 'bg-amber-400 border-amber-400 text-white'
                                  : 'border-slate-300'
                            }`}
                          >
                            {isCompleted ? '✓' : ''}
                          </button>
                          <div className="flex-1 min-w-0">
                            {editingTaskId === task.id ? (
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  value={editingTaskTitle}
                                  onChange={(e) => setEditingTaskTitle(e.target.value)}
                                  className="flex-1 text-xs border rounded px-2 py-1"
                                />
                                <button type="button" onClick={() => onSaveTaskEdit(task)} className="text-xs font-bold text-emerald-600 cursor-pointer">
                                  Save
                                </button>
                                <button type="button" onClick={() => setEditingTaskId(null)} className="text-xs text-slate-400 cursor-pointer">
                                  ✕
                                </button>
                              </div>
                            ) : (
                              <p className={`text-xs font-bold ${isCompleted ? 'line-through text-slate-400' : 'text-slate-900 dark:text-white'}`}>
                                {task.title}
                              </p>
                            )}
                            <p className="text-[10px] text-slate-400 mt-0.5">
                              {task.priority} · {ownerName}
                              {task.dueDate ? ` · Due ${new Date(task.dueDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}
                              {taskOverdue ? ' (Overdue)' : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            {reassigningTaskId === task.id ? (
                              <BrandSelect
                                defaultValue={String(task.assignedTo)}
                                labelText="Reassign task"
                                onChange={(e) => onReassignTask(task.id, e.target.value)}
                                className="text-[10px] border rounded px-1.5 py-0.5"
                              >
                                {staff.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
                              </BrandSelect>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setReassigningTaskId(task.id)}
                                className="text-[10px] font-bold text-slate-500 hover:text-primary px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 cursor-pointer"
                              >
                                Reassign
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label="Edit task"
                              onClick={() => {
                                setEditingTaskId(task.id);
                                setEditingTaskTitle(task.title);
                              }}
                              className="p-1 text-slate-400 hover:text-primary cursor-pointer"
                            >
                              <Edit2 size={12} />
                            </button>
                            <button
                              type="button"
                              aria-label="Delete task"
                              onClick={() => onDeleteTask(task.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-6 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-400">
                      No tasks match this filter.
                    </div>
                  )}
                </div>

                {/* Add Manual Task */}
                <div>
                  {!showManualTaskForm ? (
                    <button
                      type="button"
                      onClick={() => setShowManualTaskForm(true)}
                      className="w-full py-2.5 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-500 hover:text-primary flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus size={14} aria-hidden="true" /> Add Custom Task
                    </button>
                  ) : (
                    <form onSubmit={onAddManualTask} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold">New Custom Task</span>
                        <button type="button" onClick={() => setShowManualTaskForm(false)} className="text-slate-400 cursor-pointer">
                          <X size={14} />
                        </button>
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          required
                          placeholder="Task title..."
                          value={manualTaskTitle}
                          onChange={(e) => setManualTaskTitle(e.target.value)}
                          className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs bg-white dark:bg-slate-900"
                        />
                        <BrandDatePicker
                          type="date"
                          value={manualTaskDueDate}
                          onChange={(e) => setManualTaskDueDate(e.target.value)}
                          className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs bg-white dark:bg-slate-900"
                        />
                      </div>
                      <div className="flex gap-2">
                        <BrandSelect
                          value={manualTaskPriority}
                          labelText="Task priority"
                          onChange={(e) => setManualTaskPriority(e.target.value as any)}
                          className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900"
                        >
                          {['Low', 'Medium', 'High', 'Urgent'].map(p => <option key={p} value={p}>{p}</option>)}
                        </BrandSelect>
                        <BrandSelect
                          value={manualTaskAssignee}
                          labelText="Task assignee"
                          onChange={(e) => setManualTaskAssignee(e.target.value)}
                          className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900"
                        >
                          <option value="">Assign to...</option>
                          {staff.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
                        </BrandSelect>
                      </div>
                      <button type="submit" className="w-full py-2 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer">
                        Add Task
                      </button>
                    </form>
                  )}
                </div>
              </div>
            );
          })()}

          {/* TAB 4: Partner Chat */}
          {leadModalTab === 'chat' && (
            <div className="flex flex-col h-[55vh] justify-between gap-3">
              <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-200 dark:border-slate-800">
                {selectedLead.logs?.some(l => l.type === 'Chat') ? (
                  [...selectedLead.logs]
                    .filter(l => l.type === 'Chat')
                    .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
                    .map(log => {
                      const isStaffMsg = log.sender === 'Admin' || staff.some(s => s.name === log.sender) || log.sender === currentUser?.email;
                      return (
                        <div key={log.id} className={`flex flex-col ${isStaffMsg ? 'items-end' : 'items-start'}`}>
                          <span className="text-[10px] text-slate-400 mb-0.5">
                            {log.sender || 'System'} · {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                          <div className={`max-w-[78%] px-3.5 py-2 rounded-2xl text-xs ${
                            isStaffMsg ? 'bg-primary text-white rounded-tr-none' : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-tl-none'
                          }`}>
                            {log.content}
                          </div>
                        </div>
                      );
                    })
                ) : (
                  <p className="text-xs text-slate-400 italic text-center py-8">No partner messages yet.</p>
                )}
              </div>
              <form onSubmit={onSendStaffMessage} className="flex gap-2">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Type a message to the partner..."
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs bg-white dark:bg-slate-900"
                />
                <button type="submit" className="px-4 py-2.5 rounded-xl bg-primary text-white text-xs font-bold cursor-pointer">
                  Send
                </button>
              </form>
            </div>
          )}

          {/* TAB 5: WhatsApp CRM Thread */}
          {leadModalTab === 'whatsapp' && (
            <LeadWhatsAppPanel lead={selectedLead} />
          )}
        </div>
      </div>
      {overlayChildren ? <div data-child-modal-root="true">{overlayChildren}</div> : null}
    </dialog>
  );
};
