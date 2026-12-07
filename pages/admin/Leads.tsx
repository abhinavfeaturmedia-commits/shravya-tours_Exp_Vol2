
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useData } from '../../context/DataContext';
import { useLeads } from '../../src/hooks/useLeads';
import { useBookings } from '../../src/hooks/useBookings';
import { useAuth } from '../../context/AuthContext';
import { useTransfers } from '../../src/hooks/useTransfers';
import { TransferRequestModal } from '../../components/ui/TransferRequestModal';
import { Lead, BookingStatus, FollowUpType, Customer, BookingType, Task } from '../../types'; // Removed unused imports
import { api, LeadLookupCustomer, LeadLookupMatchLead, mapCustomerToLookup, mapLeadToLookupMatch } from '../../src/lib/api';
import { toast } from 'sonner'; // Use sonner for consistency if available, or keep existing toast
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
    Phone, Mail, MapPin, Calendar, Users, Clock, X, Plus, Search,
    ChevronRight, Sparkles, Edit2, Trash2, ArrowRight, MessageCircle,
    FileText, Bell, CheckCircle2, MoreHorizontal, Filter, Save, CalendarDays,
    ChevronDown, ChevronUp, Lock, AlertCircle, Mic, UserCheck, Copy, Crown, Ticket, ClipboardPaste,
    LayoutList, Columns, RotateCcw, Loader2
} from 'lucide-react';
import { TravelerSelector } from '../../components/ui/TravelerSelector';
import { StaffMultiSelect } from '../../components/admin/StaffMultiSelect';
import { formatPrice, formatPriceCompact } from '../../utils/packageUtils';
import { exportToExcel, ExportColumn } from '../../src/lib/exportUtils';
import { DataImportModal, ColumnMapping } from '../../src/components/admin/DataImportModal';
import { SendEmailModal } from '../../components/admin/SendEmailModal';
import BrandSelect from '../../components/ui/BrandSelect';
import BrandDatePicker from '../../components/ui/BrandDatePicker';
import { normalisePhone, normalisePhoneLast10, phonesMatch } from '../../utils/phoneUtils';
import { parsePaxString, formatPaxString } from '../../utils/paxUtils';
import { parseWhatsAppInquiry, parseWhatsAppInquiryWithAI, ParsedWhatsAppLead } from '../../utils/whatsappLeadParser';
import { getCustomerLoyaltySummary, matchCustomerForLead } from '../../utils/customerHistoryUtils';
import { todayDateStr } from '../../utils/tourReadiness';
import {
    extractEditablePreferenceNote,
    getStructuredPreferenceChips,
    mergePreferenceNote,
} from '../../utils/preferencesFormatter';
import { useMicrophone } from 'voice-glow';
import { confirmAction } from '../../components/ui/ConfirmDialog';
import { AddLeadTypeDialog } from '../../components/admin/AddLeadTypeDialog';
import { StageFollowUpDialog } from '../../components/admin/StageFollowUpDialog';
import { usePagination } from '../../components/ui/Pagination';
import { LeadsTable } from '../../components/admin/leads/LeadsTable';
import { LeadsKanbanBoard } from '../../components/admin/leads/LeadsKanbanBoard';
import { LeadDetailDrawer } from '../../components/admin/leads/LeadDetailDrawer';
import {
    LEAD_STAGES,
    LeadOwnerFilter,
    LeadSortField,
    LeadStage,
    LeadUrgencyFilter,
    LeadsViewMode,
    STAGE_VISUAL_META,
    getAdjacentLeadId,
    matchesLeadMultiFilters,
} from '../../components/admin/leads/leadsUiHelpers';
// import { BulkImportLeadsModal } from '../../components/admin/BulkImportLeadsModal'; // Commented out unused

export const Leads: React.FC = () => {
    const {
        addFollowUp, followUps, customers, tasks, updateTask, addTask, deleteTask, updateFollowUp,
        customerMemberships, coupons, membershipPlans, masterLocations, packages, masterLeadSources
    } = useData();
    const { leads, addLead, updateLead, deleteLead, addLeadLog, updateLeadLog, deleteLeadLog, convertLeadToBooking, isLoading, refetchLeads } = useLeads();
    const { bookings } = useBookings();
    const { currentUser, staff, hasPermission, canAccess, getModuleScope } = useAuth();
    const canConvertLeadToBooking =
        (hasPermission('leads', 'manage') && canAccess('leads', 'convert_to_booking')) ||
        hasPermission('bookings', 'manage') ||
        canAccess('bookings', 'create_booking') ||
        hasPermission('operations', 'manage');
    const { transfers, refetchTransfers } = useTransfers();
    const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
    const navigate = useNavigate();

    // Helper to find the active booking linked to a lead
    const getLinkedBooking = useCallback((lead: Lead | null | undefined) => {
        if (!lead) return null;
    return (bookings || []).find(b => 
            (lead.convertedBookingId && String(b.id) === String(lead.convertedBookingId)) ||
            (b.leadId && String(b.leadId) === String(lead.id))
        );
    }, [bookings]);

    // UI State
    const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [modalMode, setModalMode] = useState<'add' | 'edit'>('add');
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isAddTypeDialogOpen, setIsAddTypeDialogOpen] = useState(false);
    const [addTypeInitialStep, setAddTypeInitialStep] = useState<'choose' | 'returning'>('choose');
    const [isPhoneFieldTouched, setIsPhoneFieldTouched] = useState(false);
    const [liveLookup, setLiveLookup] = useState<{
        phoneMatches: LeadLookupCustomer[];
        nameMatches: LeadLookupCustomer[];
        leadMatches: LeadLookupMatchLead[];
        isChecking: boolean;
        dismissedCustomerKey: string | null;
        dismissedLeadKey: string | null;
    }>({
        phoneMatches: [],
        nameMatches: [],
        leadMatches: [],
        isChecking: false,
        dismissedCustomerKey: null,
        dismissedLeadKey: null,
    });
    const [activeTab, setActiveTab] = useState<'All' | LeadStage>('All');
    const [viewMode, setViewMode] = useState<LeadsViewMode>('list');
    const [ownerFilter, setOwnerFilter] = useState<LeadOwnerFilter>('all');
    const [sourceFilter, setSourceFilter] = useState<string>('all');
    const [urgencyFilter, setUrgencyFilter] = useState<LeadUrgencyFilter>('all');
    const [moreMenuOpen, setMoreMenuOpen] = useState(false);
    const [isImportModalOpen, setIsImportModalOpen] = useState(false);
    const [isAgendaExpanded, setIsAgendaExpanded] = useState(false);
    const [emailModalLead, setEmailModalLead] = useState<Lead | null>(null);
    const [isConverting, setIsConverting] = useState(false);

    // WhatsApp Paste Auto-Fill & Stage Follow-Up Prompt State
    const [isPasteBoxOpen, setIsPasteBoxOpen] = useState(false);
    const [pasteInquiryText, setPasteInquiryText] = useState('');
    const [autoFilledFields, setAutoFilledFields] = useState<string[]>([]);
    const [useAiPasteExtract, setUseAiPasteExtract] = useState(true);
    const [isAiParsingPaste, setIsAiParsingPaste] = useState(false);
    const [pasteParseEngine, setPasteParseEngine] = useState<'ai' | 'heuristic' | null>(null);
    const [pasteStatusNote, setPasteStatusNote] = useState<string | null>(null);
    const pasteAiAbortRef = useRef<AbortController | null>(null);
    const manuallyEditedFieldsRef = useRef<Set<string>>(new Set());
    const [stagePromptState, setStagePromptState] = useState<{ lead: Lead; newStatus: string } | null>(null);

    const markLeadFieldEdited = useCallback((...fields: string[]) => {
        fields.forEach((f) => manuallyEditedFieldsRef.current.add(f));
    }, []);

    useEffect(() => {
        if (!isModalOpen) {
            pasteAiAbortRef.current?.abort();
            pasteAiAbortRef.current = null;
            setIsAiParsingPaste(false);
        }
    }, [isModalOpen]);

    useEffect(() => {
        return () => {
            pasteAiAbortRef.current?.abort();
        };
    }, []);

    const location = useLocation();
    useEffect(() => {
        const searchParams = new URLSearchParams(location.search);
        const filterParam = searchParams.get('filter');
        if (filterParam === 'overdue') {
            setUrgencyFilter('overdue');
            setIsAgendaExpanded(true);
        }
        const searchParam = searchParams.get('search');
        if (searchParam) {
            setSearch(searchParam);
        }
        const assignedToParam = searchParams.get('assignedTo');
        if (assignedToParam) {
            setOwnerFilter(assignedToParam as any);
        }
        const sourceParam = searchParams.get('source');
        if (sourceParam) {
            setSourceFilter(sourceParam);
        }

        // Handle navigation from Customer Details Drawer -> New Inquiry
        if (location.state?.fromCustomer) {
            const customer = location.state.fromCustomer;
            const myStaffId = currentUser?.id ||
                staff.find((s: any) => s.email === currentUser?.email)?.id ||
                undefined;
            const isSameWa = customer.isWhatsappSame !== undefined ? customer.isWhatsappSame : true;
            setLeadForm({
                status: 'New',
                travelers: '2 Adults',
                paxAdult: 2,
                paxChild: 0,
                paxInfant: 0,
                // Contact info — all fields from customer profile
                customerId:                   customer.id || undefined,
                isReturningCustomer:          customer.isReturningCustomer !== undefined ? customer.isReturningCustomer : Boolean(customer.id),
                matchedCustomerName:          customer.name,
                matchedCustomerType:          customer.type,
                matchedCustomerBookingsCount: customer.bookingsCount,
                name:                         customer.name,
                email:                        customer.email || '',
                phone:                        customer.phone || '',
                altPhone:                     customer.altPhone || '',
                whatsapp:                     isSameWa ? (customer.phone || '') : (customer.whatsapp || ''),
                isWhatsappSame:               isSameWa,
                // Addresses
                location:                     customer.location || '',
                residentialAddress:           customer.address || '',
                officeAddress:                customer.officeAddress || '',
                // Optional prefilled trip clues (e.g. from Website Wishlist / Portal Enquiry)
                destination:                  customer.destination || '',
                packageId:                    customer.packageId || undefined,
                preferences:                  customer.preferences || '',
                // Meta
                source:                       customer.source || 'Existing Customer',
                // Auto-assign to the staff member creating this lead
                assignedTo:                   myStaffId,
                assignedStaffIds:             myStaffId ? [myStaffId] : [],
            });
            setModalMode('add');
            setIsModalOpen(true);

            // Clear the state so refresh doesn't reopen modal
            window.history.replaceState({}, document.title);
        }
    }, [location.search, location.state]);

    // Handle deep linking for specific lead detail drawer
    useEffect(() => {
        const searchParams = new URLSearchParams(location.search);
        const idParam = searchParams.get('id');
        if (idParam && leads.length > 0) {
            const foundLead = leads.find(l => String(l.id) === String(idParam) || String(l.leadNumber) === String(idParam));
            if (foundLead) {
                setSelectedLeadId(foundLead.id);
            }
        }
    }, [location.search, leads]);

    useEffect(() => {
        const handleSync = () => refetchLeads();
        window.addEventListener('leads-bookings-synced', handleSync);
    return () => window.removeEventListener('leads-bookings-synced', handleSync);
    }, [refetchLeads]);

    // Forms
    const [noteContent, setNoteContent] = useState('');
    const [editingLogId, setEditingLogId] = useState<string | null>(null);
    const [editLogContent, setEditLogContent] = useState('');
    const [isReminderSet, setIsReminderSet] = useState(false);
    const [reminderDate, setReminderDate] = useState('');
    const [leadForm, setLeadForm] = useState<Partial<Lead>>({
        status: 'New', travelers: '2 Adults', source: 'Manual Entry'
    });
    const [followUpType, setFollowUpType] = useState<FollowUpType>('Call');
    const [followUpPriority, setFollowUpPriority] = useState<'High' | 'Medium' | 'Low'>('Medium');

    // Voice Dictation for Lead Notes using voice-glow
    const leadMic = useMicrophone();
    const [isDictating, setIsDictating] = useState(false);
    const leadRecognitionRef = useRef<any>(null);
    const baseNoteRef = useRef('');

    const toggleVoiceDictation = () => {
        const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SpeechRecognition) {
            toast.error("Voice dictation is not supported in this browser. Please use Google Chrome, Microsoft Edge, or Safari.");
            return;
        }

        if (isDictating) {
            try {
                leadRecognitionRef.current?.stop();
            } catch (e) {}
            leadMic.stop();
            setIsDictating(false);
            return;
        }

        try {
            baseNoteRef.current = noteContent;
            leadMic.start().catch((err: any) => console.warn("Mic start err:", err));
            const recognition = new SpeechRecognition();
            recognition.lang = 'en-IN';
            recognition.continuous = true;
            recognition.interimResults = true;

            recognition.onstart = () => {
                setIsDictating(true);
            };

            recognition.onresult = (event: any) => {
                const transcript = Array.from(event.results)
                    .map((r: any) => r[0].transcript)
                    .join(' ');
                if (transcript) {
                    setNoteContent(baseNoteRef.current ? `${baseNoteRef.current} ${transcript}` : transcript);
                }
            };

            recognition.onerror = () => {
                setIsDictating(false);
                leadMic.stop();
            };

            recognition.onend = () => {
                setIsDictating(false);
                leadMic.stop();
            };

            leadRecognitionRef.current = recognition;
            recognition.start();
        } catch (err) {
            console.warn("Speech recognition error:", err);
            setIsDictating(false);
            leadMic.stop();
        }
    };

    useEffect(() => {
    return () => {
            try {
                leadRecognitionRef.current?.stop();
            } catch (e) {}
            leadMic.stop();
        };
    }, []);

    const selectedLead = leads.find(l => l.id === selectedLeadId);
    const selectedLeadCustomer = useMemo(
        () => matchCustomerForLead(selectedLead, customers),
        [selectedLead, customers]
    );
    const selectedLeadLoyalty = useMemo(() => {
        if (!selectedLead) return null;
        const cid = selectedLead.customerId || selectedLeadCustomer?.id;
        if (!cid && !selectedLead.isReturningCustomer) return null;
        return getCustomerLoyaltySummary(
            cid,
            customerMemberships,
            coupons,
            membershipPlans,
            selectedLead.potentialValue || 0
        );
    }, [selectedLead, selectedLeadCustomer, customerMemberships, coupons, membershipPlans]);

    const knownDestinations = useMemo(() => {
        const locs = (masterLocations || []).map((loc: any) => loc.name).filter(Boolean);
        const pkgs = (packages || []).map((pkg: any) => pkg.location).filter(Boolean);
        return Array.from(new Set([...locs, ...pkgs]));
    }, [masterLocations, packages]);

    const knownSources = useMemo(() => {
        const master = (masterLeadSources || []).map((s: any) => s.name).filter(Boolean);
        return Array.from(new Set([
            ...master,
            'Manual Entry', 'WhatsApp', 'Website', 'Portal', 'TravelTriangle', 'JustDial',
            'Sulekha', 'TripCrafters', 'MakeMyTrip', 'Instagram', 'Facebook', 'Google Ads',
            'Email', 'Referral', 'Walk-in', 'Existing Customer',
        ]));
    }, [masterLeadSources]);

    const maybePromptStageFollowUp = useCallback((lead: Lead, newStatus: string) => {
        if (!['Warm', 'Hot', 'Offer Sent'].includes(newStatus)) return;
        if (lead.status === newStatus) return;
        const todayStart = todayDateStr();
        const hasUpcomingPending = (followUps || []).some(f => {
            if (String(f.leadId) !== String(lead.id)) return false;
            if (f.status !== 'Pending' && f.status !== 'Scheduled') return false;
            const fDay = f.scheduledAt ? String(f.scheduledAt).split('T')[0] : '';
            return fDay >= todayStart;
        });
        if (!hasUpcomingPending) {
            setStagePromptState({ lead: { ...lead, status: newStatus as any }, newStatus });
        }
    }, [followUps]);

    const handleScheduleStageFollowUp = useCallback(async (payload: {
        lead: Lead;
        scheduledAt: string;
        type: FollowUpType;
        description: string;
    }) => {
        await addFollowUp({
            id: `FU-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            leadId: payload.lead.id,
            leadName: payload.lead.name,
            type: payload.type,
            status: 'Pending',
            scheduledAt: payload.scheduledAt,
            reminderEnabled: true,
            description: payload.description,
            priority: payload.lead.status === 'Hot' ? 'High' : 'Medium',
            createdAt: new Date().toISOString(),
            assignedTo: payload.lead.assignedTo || currentUser?.id,
        } as any);
        toast.success(`Follow-up reminder set for ${payload.lead.name}!`);
    }, [addFollowUp, currentUser]);

    const applyParsedToLeadForm = useCallback((parsed: ParsedWhatsAppLead) => {
        const edited = manuallyEditedFieldsRef.current;
        setLeadForm(prev => {
            const isLinkedCustomer = Boolean(prev.customerId);
            const allow = (key: string, contactField = false) =>
                !edited.has(key) && (!contactField || !isLinkedCustomer);

            const nextPhone = allow('phone', true) && parsed.phone ? parsed.phone : prev.phone;
            const nextAltPhone = allow('altPhone', true) && parsed.altPhone ? parsed.altPhone : prev.altPhone;

            let nextIsWhatsappSame = prev.isWhatsappSame ?? true;
            let nextWhatsapp = prev.whatsapp;
            if (!isLinkedCustomer && !edited.has('whatsapp') && !edited.has('isWhatsappSame')) {
                if (parsed.whatsapp && parsed.isWhatsappSame === false) {
                    nextIsWhatsappSame = false;
                    nextWhatsapp = parsed.whatsapp;
                } else if (nextPhone && (parsed.isWhatsappSame ?? true)) {
                    nextIsWhatsappSame = true;
                    nextWhatsapp = nextPhone;
                }
            }

            return {
                ...prev,
                ...(allow('name', true) && parsed.name ? { name: parsed.name } : {}),
                ...(allow('email', true) && parsed.email ? { email: parsed.email } : {}),
                ...(nextPhone !== prev.phone ? { phone: nextPhone } : {}),
                ...(nextAltPhone !== prev.altPhone ? { altPhone: nextAltPhone } : {}),
                isWhatsappSame: nextIsWhatsappSame,
                whatsapp: nextWhatsapp,
                ...(allow('residentialAddress', true) && parsed.residentialAddress ? { residentialAddress: parsed.residentialAddress } : {}),
                ...(allow('officeAddress', true) && parsed.officeAddress ? { officeAddress: parsed.officeAddress } : {}),
                ...(allow('destination') && parsed.destination ? { destination: parsed.destination } : {}),
                ...(allow('location', true) && parsed.location ? { location: parsed.location } : {}),
                ...(allow('travelers') && parsed.travelers ? {
                    travelers: parsed.travelers,
                    paxAdult: parsed.paxAdult ?? prev.paxAdult,
                    paxChild: parsed.paxChild ?? prev.paxChild,
                    paxInfant: parsed.paxInfant ?? prev.paxInfant,
                } : {}),
                ...(allow('startDate') && parsed.startDate ? { startDate: parsed.startDate } : {}),
                ...(allow('endDate') && parsed.endDate ? { endDate: parsed.endDate } : {}),
                ...(allow('budget') && parsed.budget ? { budget: parsed.budget } : {}),
                ...(allow('potentialValue') && parsed.potentialValue ? { potentialValue: parsed.potentialValue } : {}),
                ...(allow('type') && parsed.type ? { type: parsed.type } : {}),
                ...(allow('priority') && parsed.priority ? { priority: parsed.priority } : {}),
                ...(allow('preferences') && parsed.preferences ? { preferences: mergePreferenceNote(prev.preferences, parsed.preferences) } : {}),
                ...(!isLinkedCustomer && !edited.has('source') && parsed.source
                    ? { source: parsed.source }
                    : (!prev.source || prev.source === 'Manual Entry') && !isLinkedCustomer
                        ? { source: 'WhatsApp' }
                        : {}),
            };
        });

        if (parsed.phone || parsed.altPhone || parsed.whatsapp || parsed.email) {
            setIsPhoneFieldTouched(true);
            setLiveLookup(prev => ({ ...prev, dismissedCustomerKey: null }));
        }
    }, []);

    const handleApplyWhatsAppPaste = useCallback(async (textToParse?: string) => {
        const raw = textToParse !== undefined ? textToParse : pasteInquiryText;
        if (!raw.trim()) {
            toast.error('Paste a WhatsApp or inquiry message first.');
            return;
        }

        pasteAiAbortRef.current?.abort();
        const controller = new AbortController();
        pasteAiAbortRef.current = controller;

        // Stage 1: Instant deterministic extraction (0 ms)
        const instantParsed = parseWhatsAppInquiry(raw, knownDestinations);
        if (instantParsed.filledFields.length > 0) {
            applyParsedToLeadForm(instantParsed);
            setAutoFilledFields(instantParsed.filledFields);
            setPasteParseEngine('heuristic');
            setPasteStatusNote(
                useAiPasteExtract
                    ? 'Instant match applied — AI is checking remaining details...'
                    : `Auto-filled ${instantParsed.filledFields.join(', ')}.`
            );
        } else {
            setAutoFilledFields([]);
            setPasteParseEngine(null);
            setPasteStatusNote(
                useAiPasteExtract
                    ? 'Reading inquiry with AI...'
                    : 'Could not recognize standard phone, dates, or destination patterns. Try enabling AI Smart Parse or type below.'
            );
        }

        if (!useAiPasteExtract) {
            setIsAiParsingPaste(false);
            if (instantParsed.filledFields.length > 0) {
                toast.success(`Auto-filled ${instantParsed.filledFields.join(', ')}!`);
            } else {
                toast.info('Could not recognize standard phone, dates, or destination patterns. You can enable AI Smart Parse or type below.');
            }
            return;
        }

        // Stage 2: Backend AI Smart Extraction with strict validation & offline fallback
        setIsAiParsingPaste(true);
        try {
            const aiParsed = await parseWhatsAppInquiryWithAI(raw, {
                knownDestinations,
                knownSources,
                signal: controller.signal,
            });

            if (controller.signal.aborted) return;

            if (aiParsed.filledFields.length > 0) {
                applyParsedToLeadForm(aiParsed);
                setAutoFilledFields(aiParsed.filledFields);
                setPasteParseEngine(aiParsed.engine || 'ai');
                if (aiParsed.engine === 'ai') {
                    setPasteStatusNote(`AI extracted ${aiParsed.filledFields.length} fields.`);
                    toast.success(`AI auto-filled ${aiParsed.filledFields.join(', ')}!`);
                } else {
                    setPasteStatusNote('AI unavailable — applied smart offline extraction.');
                    if (instantParsed.filledFields.length === 0) {
                        toast.success(`Auto-filled ${aiParsed.filledFields.join(', ')}!`);
                    } else {
                        toast.info('AI service busy — kept smart offline extraction.');
                    }
                }
            } else {
                setPasteParseEngine(aiParsed.engine || 'heuristic');
                setPasteStatusNote('No structured inquiry details detected. You can fill fields manually below.');
                toast.info('Could not recognize lead details from that text. You can still type them below.');
            }
        } catch (err: any) {
            if (err?.name === 'AbortError' || controller.signal.aborted) return;
            if (instantParsed.filledFields.length > 0) {
                setPasteParseEngine('heuristic');
                setPasteStatusNote('AI unavailable — kept instant smart extraction.');
                toast.info('AI unavailable — kept instant smart extraction.');
            } else {
                setPasteStatusNote('AI unavailable right now. Please enter fields below.');
                toast.error('AI extraction failed. Please fill fields manually.');
            }
        } finally {
            if (pasteAiAbortRef.current === controller) {
                pasteAiAbortRef.current = null;
                setIsAiParsingPaste(false);
            }
        }
    }, [pasteInquiryText, knownDestinations, knownSources, useAiPasteExtract, applyParsedToLeadForm]);
    const linkedBooking = useMemo(() => getLinkedBooking(selectedLead), [getLinkedBooking, selectedLead]);
    const isLeadLockedToBooking = Boolean(
        (selectedLead?.status === 'Converted' || Boolean(selectedLead?.convertedBookingId)) &&
        linkedBooking &&
        linkedBooking.status !== BookingStatus.CANCELLED
    );

    const formLinkedBooking = useMemo(() => {
        if (modalMode !== 'edit' || !leadForm.id) return null;
        return getLinkedBooking(leads.find(l => l.id === leadForm.id) || (leadForm as Lead));
    }, [modalMode, leadForm, getLinkedBooking, leads]);

    const isFormLeadLocked = Boolean(
        formLinkedBooking &&
        formLinkedBooking.status !== BookingStatus.CANCELLED &&
        (leadForm.status === 'Converted' || Boolean((leadForm as any).convertedBookingId))
    );

    const [leadModalTab, setLeadModalTab] = useState<'info' | 'tripForm' | 'tasks' | 'chat' | 'whatsapp'>('info');
    const [chatInput, setChatInput] = useState('');

    const [manualTaskTitle, setManualTaskTitle] = useState('');
    const [manualTaskDueDate, setManualTaskDueDate] = useState('');
    const [manualTaskPriority, setManualTaskPriority] = useState<'Low'|'Medium'|'High'|'Urgent'>('Medium'); // Fix #13
    const [manualTaskAssignee, setManualTaskAssignee] = useState<string>('');                               // Fix #13
    const [showManualTaskForm, setShowManualTaskForm] = useState(false);                                    // Fix #29
    const [selectedPredefinedPlaybookStatus, setSelectedPredefinedPlaybookStatus] = useState<string>('');
    const [taskFilter, setTaskFilter] = useState<'all'|'pending'|'inprogress'|'completed'|'overdue'>('all'); // Fix #15
    const [showOnlyMine, setShowOnlyMine] = useState(false);                                               // Fix #18
    const [completionNoteTask, setCompletionNoteTask] = useState<Task|null>(null);                          // Fix #14
    const [completionNoteText, setCompletionNoteText] = useState('');                                       // Fix #14
    const [showPlaybookConfirm, setShowPlaybookConfirm] = useState(false);                                  // Fix #4
    const [reassigningTaskId, setReassigningTaskId] = useState<string|null>(null);                          // Fix #12
    const [editingTaskId, setEditingTaskId] = useState<string|null>(null);                                  // Fix #8
    const [editingTaskTitle, setEditingTaskTitle] = useState('');                                           // Fix #8
    const [playbookKeys, setPlaybookKeys] = useState<{leadStages:string[], bookingTypes:string[]}>({       // Fix #24
        leadStages: ['New','Warm','Hot','Offer Sent','Converted','Cold'],
        bookingTypes: ['Tour','Hotel','Car','Bus','Train','Flight']
    });

    // Sorting, Pagination & Multi-select UI State
    const [sortField, setSortField] = useState<LeadSortField>('addedOn');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
    const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);

    useEffect(() => {
        setLeadModalTab('info');
        setTaskFilter('all');
        setShowOnlyMine(false);
        setShowManualTaskForm(false);
        if (selectedLead) {
            setSelectedPredefinedPlaybookStatus(selectedLead.status);
            setManualTaskAssignee(String(selectedLead.assignedTo || currentUser?.id || ''));
        }
    }, [selectedLeadId, selectedLead]);

    // Fix #24: Load dynamic playbook keys from backend on mount
    useEffect(() => {
        api.getPlaybookKeys().then(keys => setPlaybookKeys(keys)).catch(() => {});
    }, []);

    const handleAddManualTask = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedLead || !manualTaskTitle.trim()) return;

        // Fix #2: No hardcoded id — let backend generate UUID
        // Fix #13: Include priority and assignee from form
        const newTask: Partial<Task> = {
            title: manualTaskTitle.trim(),
            description: '',
            status: 'Pending',
            priority: manualTaskPriority,
            dueDate: manualTaskDueDate || new Date().toISOString().split('T')[0],
            category: 'checklist',
            source: 'manual',   // Fix #1: tag as manual so playbook reload won't delete it
            relatedLeadId: selectedLead.id,
            assignedTo: manualTaskAssignee || selectedLead.assignedTo || currentUser?.id || staff?.[0]?.id || 'System',
            assignedBy: currentUser?.id || staff?.[0]?.id || 'System',
            createdAt: new Date().toISOString()
        };

        try {
            await addTask(newTask as Task);
            setManualTaskTitle('');
            setManualTaskDueDate('');
            setManualTaskPriority('Medium');
            setShowManualTaskForm(false); // Fix #29: collapse form after submit
            window.dispatchEvent(new CustomEvent('tasks-changed'));
            toast.success('Custom task added');
        } catch (err) {
            console.error('Failed to add manual task:', err);
            toast.error('Failed to add task');
        }
    };

    // Fix #4: Guard generate playbook with confirm modal
    const handleGeneratePlaybook = async () => {
        if (!selectedLead) return;
        setShowPlaybookConfirm(true);
    };
    const confirmGeneratePlaybook = async () => {
        if (!selectedLead) return;
        setShowPlaybookConfirm(false);
        const statusToUse = selectedPredefinedPlaybookStatus || selectedLead.status;
        try {
            await api.generateLeadPlaybook(selectedLead.id, statusToUse);
            window.dispatchEvent(new CustomEvent('tasks-changed'));
            toast.success(`${statusToUse} playbook loaded`);
        } catch (err) {
            console.error('Failed to generate playbook:', err);
            toast.error('Failed to load playbook checklist');
        }
    };

    const handleSendStaffMessage = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!selectedLead || !chatInput.trim()) return;
        
        const messageText = chatInput.trim();
        setChatInput('');
        
        try {
            await api.sendStaffLeadMessage(selectedLead.id, messageText);
            refetchLeads();
            toast.success('Message sent to partner');
        } catch (err: any) {
            toast.error(err.message || 'Failed to send message');
        }
    };

    // Helper: Find next pending follow-up task for a lead
    const getNextFollowUp = (leadId: string) => {
        const leadFollowUps = followUps
            .filter(f => f.leadId === leadId && f.status === 'Pending' && f.scheduledAt)
            .sort((a, b) => new Date(a.scheduledAt!).getTime() - new Date(b.scheduledAt!).getTime());
        return leadFollowUps[0] || null;
    };

    // Permission & Scope Filter
    const effectiveScope = (!currentUser || currentUser.userType === 'Admin') ? 'all' : (
        getModuleScope ? getModuleScope('leads') : (
            currentUser.queryScope === 'Show All Queries' ? 'all' :
            currentUser.queryScope === 'Show Department Queries' ? 'department' : 'assigned'
        )
    );
    const myId = String(currentUser?.id || (currentUser as any)?.staffId || '');

    // Helper: Check whether a lead's stage is locked to an active converted booking
    const isLeadLockedFn = useCallback((lead: Lead) => {
        const linked = getLinkedBooking(lead);
        return Boolean(
            (lead.status === 'Converted' || Boolean(lead.convertedBookingId)) &&
            linked &&
            linked.status !== BookingStatus.CANCELLED
        );
    }, [getLinkedBooking]);

    // Permission-scoped base leads (used for KPI summaries & filter dropdowns)
    const scopedLeads = useMemo(() => {
        return leads.filter(l => {
            if (effectiveScope === 'all') return true;
            const linkedBooking = getLinkedBooking(l);
            const bookingAssigned = linkedBooking?.assignedTo ? String(linkedBooking.assignedTo) : null;
            const bookingStaffList = (linkedBooking?.assignedStaffIds || []).map(String);

            if (effectiveScope === 'department') {
                const deptStaffIds = staff?.filter(s => s.department === currentUser?.department).map(s => String(s.id)) || [myId];
                const leadAssigned = l.assignedTo ? String(l.assignedTo) : null;
                const leadStaffList = (l.assignedStaffIds || []).map(String);
                const leadMatch = (leadAssigned ? deptStaffIds.includes(leadAssigned) : false) || leadStaffList.some(id => deptStaffIds.includes(id)) || (leadAssigned === myId);
                const bookingMatch = (bookingAssigned ? deptStaffIds.includes(bookingAssigned) : false) || bookingStaffList.some(id => deptStaffIds.includes(id)) || (bookingAssigned === myId);
                return leadMatch || bookingMatch;
            }
            if (effectiveScope === 'assigned') {
                const isLeadAssigned = String(l.assignedTo || '') === myId || (l.assignedStaffIds && l.assignedStaffIds.map(String).includes(myId));
                const isBookingAssigned = String(bookingAssigned || '') === myId || bookingStaffList.includes(myId);
                return isLeadAssigned || isBookingAssigned;
            }
            return true;
        });
    }, [leads, effectiveScope, myId, staff, currentUser, getLinkedBooking]);

    const availableSources = useMemo(() => {
        const set = new Set<string>();
        scopedLeads.forEach(l => {
            if (l.partnerId) set.add('Partner Referral');
            else if (l.source && l.source.trim()) set.add(l.source.trim());
        });
        return Array.from(set).sort();
    }, [scopedLeads]);

    // Advanced Multi-Facet Filter & Sort Leads
    const sortedLeads = useMemo(() => {
        const result = scopedLeads.filter(l =>
            matchesLeadMultiFilters(l, {
                search,
                activeTab,
                ownerFilter,
                sourceFilter,
                urgencyFilter,
                myStaffId: myId,
                staff,
                nextFollowUp: getNextFollowUp(l.id),
            })
        );

        result.sort((a, b) => {
            let valA: any = a[sortField as keyof Lead] ?? '';
            let valB: any = b[sortField as keyof Lead] ?? '';

            if (sortField === 'nextFollowUp') {
                const fuA = getNextFollowUp(a.id);
                const fuB = getNextFollowUp(b.id);
                valA = fuA ? new Date(fuA.scheduledAt!).getTime() : 9999999999999;
                valB = fuB ? new Date(fuB.scheduledAt!).getTime() : 9999999999999;
            } else if (sortField === 'potentialValue') {
                valA = Number(a.potentialValue) || 0;
                valB = Number(b.potentialValue) || 0;
            } else if (sortField === 'startDate') {
                valA = a.startDate ? new Date(a.startDate).getTime() : 9999999999999;
                valB = b.startDate ? new Date(b.startDate).getTime() : 9999999999999;
            } else if (sortField === 'addedOn') {
                valA = new Date(a.addedOn || 0).getTime();
                valB = new Date(b.addedOn || 0).getTime();
            } else if (typeof valA === 'string') {
                valA = valA.toLowerCase();
                valB = (valB as string).toLowerCase();
            }

            if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
            if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
            return 0;
        });

        return result;
    }, [scopedLeads, search, activeTab, ownerFilter, sourceFilter, urgencyFilter, sortField, sortOrder, followUps, myId, staff]);

    const { currentPage, setCurrentPage, paginateData, paginationProps } = usePagination(sortedLeads.length, 25);
    const paginatedLeads = useMemo(() => paginateData<Lead>(sortedLeads), [sortedLeads, currentPage, paginationProps.itemsPerPage]);

    // Reset to page 1 cleanly whenever active search or filter changes
    useEffect(() => {
        setCurrentPage(1);
    }, [search, activeTab, ownerFilter, sourceFilter, urgencyFilter, sortField, sortOrder, setCurrentPage]);

    const handleSort = (field: LeadSortField) => {
        if (sortField === field) {
            setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
        } else {
            setSortField(field);
            setSortOrder('asc');
        }
    };

    // Page-aware multi-select handlers
    const handleToggleSelectPage = () => {
        const pageIds = paginatedLeads.map(l => l.id);
        const allPageSelected = pageIds.length > 0 && pageIds.every(id => selectedLeadIds.includes(id));
        if (allPageSelected) {
            setSelectedLeadIds(prev => prev.filter(id => !pageIds.includes(id)));
        } else {
            setSelectedLeadIds(prev => Array.from(new Set([...prev, ...pageIds])));
        }
    };

    const handleSelectAllFiltered = () => {
        setSelectedLeadIds(sortedLeads.map(l => l.id));
    };

    const handleToggleSelectRow = (leadId: string, e: React.SyntheticEvent) => {
        e.stopPropagation();
        setSelectedLeadIds(prev =>
            prev.includes(leadId) ? prev.filter(id => id !== leadId) : [...prev, leadId]
        );
    };

    const handleBulkAssign = async (staffId: string) => {
        if (!selectedLeadIds.length || !staffId) return;
        const targetStaff = staff.find(s => String(s.id) === String(staffId));
        try {
            for (const id of selectedLeadIds) {
                await updateLead(id, { assignedTo: Number(staffId) || (staffId as any) });
            }
            toast.success(`Assigned ${selectedLeadIds.length} lead(s) to ${targetStaff?.name || 'Staff'}`);
            setSelectedLeadIds([]);
        } catch (err) {
            toast.error('Failed to bulk assign leads');
        }
    };

    const handleBulkStatusChange = async (newStatus: string) => {
        if (!selectedLeadIds.length || !newStatus) return;
        const lockedLeads = selectedLeadIds.map(id => leads.find(l => l.id === id)).filter(l => {
            const b = getLinkedBooking(l);
            return b && b.status !== BookingStatus.CANCELLED;
        });
        const eligibleLeadIds = selectedLeadIds.filter(id => {
            const l = leads.find(lead => lead.id === id);
            const b = getLinkedBooking(l);
            return !b || b.status === BookingStatus.CANCELLED;
        });

        if (lockedLeads.length > 0) {
            toast.info(`${lockedLeads.length} lead(s) skipped: Converted into active bookings.`);
        }
        if (!eligibleLeadIds.length) {
            toast.error('All selected leads have active bookings and cannot be updated.');
            return;
        }

        try {
            for (const id of eligibleLeadIds) {
                await updateLead(id, { status: newStatus as any });
            }
            toast.success(`Updated ${eligibleLeadIds.length} lead(s) to ${newStatus}`);
            setSelectedLeadIds([]);
        } catch (err) {
            toast.error('Failed to bulk update lead stage');
        }
    };

    const handleBulkDelete = async () => {
        if (!canAccess('leads', 'delete_lead')) {
            toast.error('Permission Denied: You do not have permission to delete leads.');
            return;
        }
        if (!selectedLeadIds.length) return;

        const eligibleIds = selectedLeadIds.filter(id => {
            const lead = leads.find(l => l.id === id);
            return lead && !isLeadLockedFn(lead);
        });
        const skippedLockedCount = selectedLeadIds.length - eligibleIds.length;

        if (!eligibleIds.length) {
            toast.error('Selected leads are linked to active bookings and cannot be deleted.');
            return;
        }

        const ok = await confirmAction({
            title: 'Delete Selected Leads',
            message: `Delete ${eligibleIds.length} selected lead(s)?${skippedLockedCount > 0 ? ` (${skippedLockedCount} converted lead(s) will be preserved.)` : ''} This cannot be undone.`,
            confirmLabel: `Delete ${eligibleIds.length} Lead(s)`,
            tone: 'danger',
        });
        if (!ok) return;

        for (const id of eligibleIds) {
            deleteLead(id);
        }
        if (selectedLeadId && eligibleIds.includes(selectedLeadId)) {
            setSelectedLeadId(null);
        }
        setSelectedLeadIds([]);
        toast.success(`Deleted ${eligibleIds.length} lead(s).`);
    };

    const prevLeadId = useMemo(
        () => getAdjacentLeadId(sortedLeads, selectedLeadId, 'prev'),
        [sortedLeads, selectedLeadId]
    );
    const nextLeadId = useMemo(
        () => getAdjacentLeadId(sortedLeads, selectedLeadId, 'next'),
        [sortedLeads, selectedLeadId]
    );
    const selectedLeadIndex = useMemo(
        () => (selectedLeadId ? sortedLeads.findIndex(l => l.id === selectedLeadId) : -1),
        [sortedLeads, selectedLeadId]
    );
    const currentPositionLabel = selectedLeadIndex >= 0 ? `${selectedLeadIndex + 1} / ${sortedLeads.length}` : '—';

    const handleBulkExport = () => {
        const targetLeads = leads.filter(l => selectedLeadIds.includes(l.id));
        if (!targetLeads.length) return;
        const columns: ExportColumn<Lead>[] = [
            { header: 'ID', key: 'id', width: 25 },
            { header: 'Name', key: 'name', width: 30 },
            { header: 'Email', key: 'email', width: 35 },
            { header: 'Phone', key: 'phone', width: 20 },
            { header: 'Destination', key: 'destination', width: 25 },
            { header: 'Travelers', key: 'travelers', width: 15 },
            { header: 'Type', key: 'type', width: 20 },
            { header: 'Budget (INR)', key: 'potentialValue', width: 20 },
            { header: 'Status', key: 'status', width: 15 },
            { header: 'Source', key: 'source', width: 20 },
            { header: 'Added On', key: l => new Date(l.addedOn).toLocaleDateString(), width: 15 }
        ];

        exportToExcel(targetLeads, columns, {
            filename: `Selected_Leads_${new Date().toISOString().split('T')[0]}`,
            sheetName: 'Selected Leads',
            title: 'SHRAWELLO Travel Hub - Selected Leads Report',
            subtitle: `Generated on: ${new Date().toLocaleDateString('en-IN')}`
        });
        toast.success(`Exported ${targetLeads.length} selected lead(s)!`);
    };

    const handleStageChange = async (lead: Lead, newStatus: string) => {
        if (lead.status === newStatus) return;
        const linked = getLinkedBooking(lead);
        if (linked && linked.status !== BookingStatus.CANCELLED && newStatus !== 'Converted') {
            toast.error(`Stage is locked: This lead has an active booking (#${linked.bookingNumber || linked.id}). Delete the booking first to change stage.`);
            return;
        }

        if (newStatus === 'Converted') {
            handleConvertToBooking(lead);
            return;
        }

        try {
            await updateLead(lead.id, { status: newStatus as any });
            if (addLeadLog) {
                await addLeadLog(lead.id, {
                    id: `lg-stage-${Date.now()}`,
                    type: 'System',
                    content: `Lead stage updated from "${lead.status}" to "${newStatus}" by ${currentUser?.name || 'Staff'}.`,
                    timestamp: new Date().toISOString()
                });
            }
            toast.success(`Stage updated to ${newStatus}`);
            maybePromptStageFollowUp(lead, newStatus);
        } catch (err: any) {
            toast.error(err.message || 'Failed to update stage');
        }
    };

    // Enhanced Stats & Pipeline Calculations (scoped to current user visibility)
    const nowTime = new Date();
    const startOfTodayTime = new Date(nowTime.getFullYear(), nowTime.getMonth(), nowTime.getDate()).getTime();
    const scopedLeadIds = useMemo(() => new Set(scopedLeads.map(l => String(l.id))), [scopedLeads]);

    const tasksDueTodayCount = followUps.filter(f => {
        if (f.status !== 'Pending' || !f.scheduledAt) return false;
        if (!scopedLeadIds.has(String(f.leadId))) return false;
        return new Date(f.scheduledAt).getTime() <= nowTime.getTime();
    }).length;

    const overdueTasksCount = followUps.filter(f => {
        if (f.status !== 'Pending' || !f.scheduledAt) return false;
        if (!scopedLeadIds.has(String(f.leadId))) return false;
        return new Date(f.scheduledAt).getTime() < startOfTodayTime;
    }).length;

    const activeLeads = scopedLeads.filter(l => l.status !== 'Converted' && l.status !== 'Cold');
    const activePipelineValue = activeLeads.reduce((acc, l) => acc + (l.potentialValue || 0), 0);
    const highValueActiveCount = activeLeads.filter(l => (l.potentialValue || 0) >= 50000).length;

    const convertedLeadsCount = scopedLeads.filter(l => l.status === 'Converted').length;
    const conversionRate = scopedLeads.length > 0 ? Math.round((convertedLeadsCount / scopedLeads.length) * 100) : 0;

    const unassignedCount = activeLeads.filter(l => !l.assignedTo && (!l.assignedStaffIds || l.assignedStaffIds.length === 0)).length;
    const coldLeadsCount = scopedLeads.filter(l => l.status === 'Cold').length;

    // Stage Funnel Summary
    const stageSummary = useMemo(() => {
        return LEAD_STAGES.map(s => {
            const stageLeads = scopedLeads.filter(l => l.status === s);
            const stageVal = stageLeads.reduce((acc, l) => acc + (l.potentialValue || 0), 0);
            const pct = scopedLeads.length > 0 ? Math.round((stageLeads.length / scopedLeads.length) * 100) : 0;
            return { stage: s, count: stageLeads.length, value: stageVal, percent: pct };
        });
    }, [scopedLeads]);

    const filteredLeads = sortedLeads;

    const handleSaveLog = () => {
        if (!selectedLeadId || !noteContent.trim()) return;

        const logId = `lg-${Date.now()}`;
        addLeadLog(selectedLeadId, {
            id: logId,
            type: 'Note',
            content: noteContent,
            timestamp: new Date().toISOString()
        });

        if (isReminderSet && reminderDate) {
            addFollowUp({
                id: `FU-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
                leadId: selectedLeadId,
                leadName: selectedLead?.name || 'Unknown',
                scheduledAt: reminderDate,
                type: followUpType, // Use the selected type
                status: 'Pending',
                description: `Reminder: ${noteContent}`,
                reminderEnabled: true,
                createdAt: new Date().toISOString(),
                priority: followUpPriority
            });
            toast.success('Log saved & Follow-up scheduled');
        } else {
            toast.success('Log saved');
        }

        setNoteContent('');
        setIsReminderSet(false);
        setReminderDate('');
        setFollowUpPriority('Medium');
    };

    const handleUpdateLog = (logId: string) => {
        if (!selectedLeadId || !editLogContent.trim()) return;
        updateLeadLog(logId, editLogContent);
        setEditingLogId(null);
        setEditLogContent('');
        toast.success('Log updated successfully');
    };

    const handleDeleteLog = async (logId: string) => {
        if (!selectedLeadId) return;
        const ok = await confirmAction({ title: 'Delete Log', message: 'Are you sure you want to delete this log?', confirmLabel: 'Delete', tone: 'danger' });
        if (ok) {
            deleteLeadLog(logId);
            toast.success('Log deleted');
        }
    };

    const [isSubmittingLead, setIsSubmittingLead] = useState(false);

    const resolveDefaultStaffId = useCallback(() => {
        return currentUser?.id ||
            staff.find((s: any) => s.email === currentUser?.email)?.id ||
            undefined;
    }, [currentUser, staff]);

    const applyCustomerToLeadForm = useCallback((
        customer: LeadLookupCustomer | Customer,
        options?: { preserveTripFields?: boolean }
    ) => {
        const myStaffId = resolveDefaultStaffId();
        const isSameWa = customer.isWhatsappSame !== undefined ? customer.isWhatsappSame : true;
        const contactFields: Partial<Lead> = {
            customerId: customer.id,
            isReturningCustomer: true,
            matchedCustomerName: customer.name,
            matchedCustomerType: customer.type,
            matchedCustomerBookingsCount: Number((customer as any).bookingsCount ?? 0),
            name: customer.name || '',
            email: customer.email || '',
            phone: customer.phone || '',
            altPhone: customer.altPhone || '',
            whatsapp: isSameWa ? (customer.phone || '') : (customer.whatsapp || ''),
            isWhatsappSame: isSameWa,
            location: customer.location || '',
            residentialAddress: customer.address || '',
            officeAddress: customer.officeAddress || '',
            source: 'Existing Customer',
        };

        setIsPhoneFieldTouched(false);
        setLiveLookup(prev => ({
            ...prev,
            phoneMatches: [],
            nameMatches: [],
            dismissedCustomerKey: null,
        }));

        if (options?.preserveTripFields) {
            setLeadForm(prev => ({
                ...prev,
                ...contactFields,
            }));
        } else {
            setLeadForm({
                status: 'New',
                travelers: '2 Adults',
                paxAdult: 2,
                paxChild: 0,
                paxInfant: 0,
                assignedTo: myStaffId,
                assignedStaffIds: myStaffId ? [myStaffId] : [],
                ...contactFields,
            });
        }
    }, [resolveDefaultStaffId]);

    const contactMatchKey = useMemo(() => {
        const p1 = normalisePhoneLast10(leadForm.phone);
        const p2 = normalisePhoneLast10(leadForm.altPhone);
        const p3 = leadForm.isWhatsappSame ? '' : normalisePhoneLast10(leadForm.whatsapp);
        const em = (leadForm.email || '').trim().toLowerCase();
        return `${p1}|${p2}|${p3}|${em}`;
    }, [leadForm.phone, leadForm.altPhone, leadForm.whatsapp, leadForm.isWhatsappSame, leadForm.email]);

    const activePhoneMatch = liveLookup.dismissedCustomerKey === contactMatchKey
        ? null
        : (liveLookup.phoneMatches[0] || null);
    const activeLeadMatch = liveLookup.dismissedLeadKey === contactMatchKey
        ? null
        : (liveLookup.leadMatches[0] || null);
    const hasTypedEnoughPhoneForCheck = useMemo(() => {
        const nums = [leadForm.phone, leadForm.altPhone, leadForm.isWhatsappSame ? '' : leadForm.whatsapp]
            .map(normalisePhoneLast10);
        return nums.some(n => n.length >= 10 || (isPhoneFieldTouched && n.length >= 8));
    }, [leadForm.phone, leadForm.altPhone, leadForm.whatsapp, leadForm.isWhatsappSame, isPhoneFieldTouched]);

    // Live phone / name / duplicate-lead detection inside Add Lead modal
    useEffect(() => {
        if (!isModalOpen || modalMode !== 'add') return;

        const phone10 = normalisePhoneLast10(leadForm.phone);
        const alt10 = normalisePhoneLast10(leadForm.altPhone);
        const wa10 = leadForm.isWhatsappSame ? '' : normalisePhoneLast10(leadForm.whatsapp);
        const validPhones = [phone10, alt10, wa10].filter((p, idx, arr) =>
            Boolean(p) && (p.length >= 10 || (isPhoneFieldTouched && p.length >= 8)) && arr.indexOf(p) === idx
        );
        const cleanEmail = (leadForm.email || '').trim().toLowerCase();
        const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail);
        const cleanName = (leadForm.name || '').trim();
        const shouldCheckName = !leadForm.customerId && cleanName.length >= 3;

        const localCustomerMatches: LeadLookupCustomer[] = [];
        const localNameMatches: LeadLookupCustomer[] = [];
        if (!leadForm.customerId && customers?.length) {
            for (const c of customers) {
                const cPhones = [c.phone, c.altPhone, c.whatsapp];
                const matchedByPhone = validPhones.some(vp => cPhones.some(cp => phonesMatch(vp, cp)));
                const matchedByEmail = !matchedByPhone && hasValidEmail && (c.email || '').trim().toLowerCase() === cleanEmail;
                if (matchedByPhone || matchedByEmail) {
                    localCustomerMatches.push(mapCustomerToLookup(c, matchedByPhone ? 'phone' : 'email'));
                } else if (shouldCheckName && (c.name || '').toLowerCase().includes(cleanName.toLowerCase())) {
                    localNameMatches.push(mapCustomerToLookup(c, 'name'));
                }
            }
        }

        const localLeadMatches: LeadLookupMatchLead[] = [];
        if (validPhones.length > 0 || hasValidEmail) {
            for (const l of leads) {
                const lPhones = [l.phone, l.altPhone, l.whatsapp];
                const pMatch = validPhones.some(vp => lPhones.some(lp => phonesMatch(vp, lp)));
                const eMatch = hasValidEmail && (l.email || '').trim().toLowerCase() === cleanEmail;
                if (pMatch || eMatch) {
                    localLeadMatches.push(mapLeadToLookupMatch(l));
                }
            }
        }

        if (validPhones.length === 0 && !hasValidEmail && !shouldCheckName) {
            setLiveLookup(prev => ({
                ...prev,
                phoneMatches: [],
                nameMatches: [],
                leadMatches: [],
                isChecking: false,
            }));
            return;
        }

        setLiveLookup(prev => ({
            ...prev,
            phoneMatches: localCustomerMatches.slice(0, 5),
            nameMatches: localCustomerMatches.length === 0 ? localNameMatches.slice(0, 5) : [],
            leadMatches: localLeadMatches.slice(0, 5),
            isChecking: true,
        }));

        let cancelled = false;
        const timer = setTimeout(async () => {
            try {
                const res = await api.lookupCustomerForLead({
                    phone: validPhones.includes(phone10) ? leadForm.phone : undefined,
                    altPhone: validPhones.includes(alt10) ? leadForm.altPhone : undefined,
                    whatsapp: validPhones.includes(wa10) ? leadForm.whatsapp : undefined,
                    email: hasValidEmail ? cleanEmail : undefined,
                    name: shouldCheckName ? cleanName : undefined,
                });
                if (cancelled) return;

                const mergeCustomers = (srv: LeadLookupCustomer[], loc: LeadLookupCustomer[]) => {
                    const map = new Map<string, LeadLookupCustomer>();
                    srv.forEach(item => map.set(item.id, item));
                    loc.forEach(item => { if (!map.has(item.id)) map.set(item.id, item); });
                    return Array.from(map.values()).slice(0, 5);
                };
                const mergeLeads = (srv: LeadLookupMatchLead[], loc: LeadLookupMatchLead[]) => {
                    const map = new Map<string, LeadLookupMatchLead>();
                    srv.forEach(item => map.set(item.id, item));
                    loc.forEach(item => { if (!map.has(item.id)) map.set(item.id, item); });
                    return Array.from(map.values()).slice(0, 5);
                };

                const mergedPhoneMatches = !leadForm.customerId
                    ? mergeCustomers(res.phoneMatches || [], localCustomerMatches)
                    : [];
                const mergedNameMatches = !leadForm.customerId && mergedPhoneMatches.length === 0
                    ? mergeCustomers(res.nameMatches || [], localNameMatches)
                    : [];

                setLiveLookup(prev => ({
                    ...prev,
                    phoneMatches: mergedPhoneMatches,
                    nameMatches: mergedNameMatches,
                    leadMatches: mergeLeads(res.leadMatches || [], localLeadMatches),
                    isChecking: false,
                }));
            } catch {
                if (!cancelled) {
                    setLiveLookup(prev => ({ ...prev, isChecking: false }));
                }
            }
        }, 240);

    return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [
        isModalOpen,
        modalMode,
        leadForm.customerId,
        leadForm.phone,
        leadForm.altPhone,
        leadForm.whatsapp,
        leadForm.isWhatsappSame,
        leadForm.email,
        leadForm.name,
        isPhoneFieldTouched,
        customers,
        leads,
    ]);

    const handleFormSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmittingLead) return;

        // 1. Date Validation
        if (leadForm.startDate && leadForm.endDate) {
            if (new Date(leadForm.endDate) < new Date(leadForm.startDate)) {
                toast.error('End date cannot be before start date');
                return;
            }
        }

        // 2. Returning Customer & Duplicate Lead Detection (Only for new unlinked leads)
        let linkedCustomerOverride: Partial<Lead> = {};
        if (modalMode === 'add' && !leadForm.customerId) {
            const cleanEmail = (leadForm.email || '').trim().toLowerCase();
            const formPhones = [leadForm.phone, leadForm.altPhone, leadForm.isWhatsappSame ? '' : leadForm.whatsapp];

            let matchedCustomer: LeadLookupCustomer | null = liveLookup.phoneMatches[0] || null;
            let duplicateLead: LeadLookupMatchLead | null = liveLookup.leadMatches[0] || null;

            // Fallback live check in case user submitted immediately before debounce finished
            if (!matchedCustomer && (formPhones.some(p => normalisePhoneLast10(p).length >= 8) || cleanEmail.includes('@'))) {
                const liveRes = await api.lookupCustomerForLead({
                    phone: leadForm.phone,
                    altPhone: leadForm.altPhone,
                    whatsapp: leadForm.isWhatsappSame ? '' : leadForm.whatsapp,
                    email: cleanEmail || undefined,
                }).catch(() => null);
                if (liveRes) {
                    matchedCustomer = liveRes.phoneMatches?.[0] || null;
                    if (!duplicateLead) duplicateLead = liveRes.leadMatches?.[0] || null;
                }
            }

            if (!matchedCustomer && customers?.length) {
                const localCust = customers.find((c: Customer) => {
                    const eMatch = Boolean(cleanEmail && (c.email || '').trim().toLowerCase() === cleanEmail);
                    const cPhones = [c.phone, c.altPhone, c.whatsapp];
                    const pMatch = formPhones.some(fp => cPhones.some(cp => phonesMatch(fp, cp)));
                    return eMatch || pMatch;
                });
                if (localCust) {
                    matchedCustomer = mapCustomerToLookup(localCust);
                }
            }

            if (!duplicateLead) {
                const localLead = leads.find(l => {
                    const eMatch = Boolean(cleanEmail && l.email?.toLowerCase() === cleanEmail);
                    const lPhones = [l.phone, l.altPhone, l.whatsapp];
                    const pMatch = formPhones.some(fp => lPhones.some(lp => phonesMatch(fp, lp)));
                    return eMatch || pMatch;
                });
                if (localLead) {
                    duplicateLead = mapLeadToLookupMatch(localLead);
                }
            }

            if (matchedCustomer) {
                const tripSuffix = matchedCustomer.bookingsCount > 0
                    ? ` · ${matchedCustomer.bookingsCount} past ${matchedCustomer.bookingsCount === 1 ? 'trip' : 'trips'}`
                    : '';
                const ok = await confirmAction({
                    title: 'Returning Customer Detected',
                    message: `This contact matches existing customer "${matchedCustomer.name}" (${matchedCustomer.phone || matchedCustomer.email}${tripSuffix}).\n\nLink this lead to ${matchedCustomer.name}'s profile so their full history stays connected?`,
                    confirmLabel: 'Link & Save Lead',
                    cancelLabel: 'Go Back',
                    tone: 'warning',
                });
                if (!ok) return;

                linkedCustomerOverride = {
                    customerId: matchedCustomer.id,
                    isReturningCustomer: true,
                    matchedCustomerName: matchedCustomer.name,
                    matchedCustomerType: matchedCustomer.type,
                    matchedCustomerBookingsCount: matchedCustomer.bookingsCount,
                    source: (!leadForm.source || leadForm.source === 'Manual Entry') ? 'Existing Customer' : leadForm.source,
                };
            } else if (duplicateLead) {
                const leadRef = duplicateLead.leadNumber
                    ? "LD-" + String(duplicateLead.leadNumber).padStart(4, '0')
                    : duplicateLead.name;

                const ok = await confirmAction({
                    title: 'Duplicate Contact Detected',
                    message: `A lead already exists for this contact (${leadRef}).\nStatus: ${duplicateLead.status}\n\nCreate a separate lead anyway?`,
                    confirmLabel: 'Create Anyway',
                    tone: 'warning',
                });
                if (!ok) return;
            }
        }

        const now = new Date().toISOString();
        setIsSubmittingLead(true);
        try {
            if (modalMode === 'add') {
                // Fallback: if assignedTo is still unset, assign to current staff
                // This is the last safety net before the API call
                const resolvedAssignedTo = leadForm.assignedTo ||
                    (leadForm.assignedStaffIds && leadForm.assignedStaffIds.length > 0 ? leadForm.assignedStaffIds[0] : undefined) ||
                    resolveDefaultStaffId();
                const resolvedStaffIds = leadForm.assignedStaffIds && leadForm.assignedStaffIds.length > 0
                    ? leadForm.assignedStaffIds
                    : (resolvedAssignedTo ? [resolvedAssignedTo] : []);

                const newLead: Lead = {
                    id: '', // Will be set by DB (UUID auto-generated + lead_number)
                    addedOn: now,
                    logs: [],
                    avatarColor: 'bg-slate-100 text-slate-600',
                    name: leadForm.name || '',
                    email: leadForm.email || '',
                    phone: leadForm.phone || '',
                    destination: leadForm.destination || '',
                    travelers: leadForm.travelers || '',
                    budget: leadForm.budget || 'Flexible',
                    status: leadForm.status || 'New',
                    type: leadForm.type || 'Tour',
                    priority: 'Medium',
                    source: leadForm.source || 'Manual Entry',
                    potentialValue: Number(leadForm.potentialValue) || 0,
                    ...leadForm,
                    ...linkedCustomerOverride,
                    isReturningCustomer: Boolean(leadForm.customerId || linkedCustomerOverride.customerId || leadForm.isReturningCustomer),
                    // Override with resolved assignees
                    assignedTo: resolvedAssignedTo,
                    assignedStaffIds: resolvedStaffIds,
                };
                await addLead(newLead);
                toast.success('Lead added successfully');
            } else {
                const resolvedStaffIds = leadForm.assignedStaffIds !== undefined
                    ? leadForm.assignedStaffIds
                    : (leadForm.assignedTo ? [leadForm.assignedTo] : []);
                const resolvedPrimary = leadForm.assignedTo || (resolvedStaffIds.length > 0 ? resolvedStaffIds[0] : undefined);

                const existingLeadBeforeEdit = leads.find(l => l.id === leadForm.id);
                const nextEditStatus = isFormLeadLocked && formLinkedBooking ? 'Converted' : (leadForm.status || 'New');

                await updateLead(leadForm.id!, {
                    ...leadForm,
                    ...(isFormLeadLocked && formLinkedBooking ? { status: 'Converted' as any, convertedBookingId: formLinkedBooking.id } : {}),
                    assignedTo: resolvedPrimary,
                    assignedStaffIds: resolvedStaffIds,
                    potentialValue: Number(leadForm.potentialValue) || 0
                });
                if (existingLeadBeforeEdit && existingLeadBeforeEdit.status !== nextEditStatus) {
                    maybePromptStageFollowUp(existingLeadBeforeEdit, nextEditStatus);
                }
            }
            setIsModalOpen(false);
        } catch {
            // Error toast is handled by useLeads mutation onError
        } finally {
            setIsSubmittingLead(false);
        }
    };

    const handleDeleteLead = async () => {
        if (!canAccess('leads', 'delete_lead')) {
            toast.error('Permission Denied: You do not have permission to delete leads.');
            return;
        }
        if (selectedLeadId) {
            const ok = await confirmAction({
                title: 'Delete Lead',
                message: 'Are you sure you want to delete this lead? This action cannot be undone.',
                confirmLabel: 'Delete',
                tone: 'danger',
            });
            if (ok) {
                deleteLead(selectedLeadId);
                setSelectedLeadId(null);
                toast.success('Lead deleted');
            }
        }
    };

    const handleConvertToBooking = async (targetLeadParam?: Lead) => {
        const leadToConvert = targetLeadParam || selectedLead;
        if (!leadToConvert || isConverting) return;

        if (!canConvertLeadToBooking) {
            toast.error('Permission Denied: You do not have permission to convert leads to bookings.');
            return;
        }

        let allowMultiple = false;
        // Guard against accidental double conversion
        if (leadToConvert.status === 'Converted' || leadToConvert.convertedBookingId) {
            const ok = await confirmAction({
                title: 'Already Converted Lead',
                message: `This lead was already converted to a booking${leadToConvert.convertedBookingId ? ` (ID: ${leadToConvert.convertedBookingId})` : ''}.\n\nAre you sure you want to create ANOTHER booking for it?`,
                confirmLabel: 'Create Another Booking',
                tone: 'warning',
            });
            if (!ok) {
                return;
            }
            allowMultiple = true;
        }

        // Validation: require budget and start date
        if (!leadToConvert.potentialValue || leadToConvert.potentialValue <= 0) {
            toast.error('Please set a budget before converting this lead to a booking.');
            return;
        }
        if (!leadToConvert.startDate) {
            toast.error('Please set a start date before converting this lead.');
            return;
        }

        setIsConverting(true);

        // Check for existing Customer in local cache as a fast hint (backend also resolves/creates atomically inside TX)
        const leadNormPhone = normalisePhone(leadToConvert.phone);
        const leadEmailClean = leadToConvert.email?.trim().toLowerCase() || '';
        const existingCustomer = customers?.find((c: Customer) => {
            const cEmailClean = c.email?.trim().toLowerCase() || '';
            const eMatch = Boolean(leadEmailClean && cEmailClean && cEmailClean === leadEmailClean);
            const cNormPhone = normalisePhone(c.phone);
            const pMatch = Boolean(leadNormPhone && cNormPhone && (cNormPhone === leadNormPhone || (leadNormPhone.length >= 10 && cNormPhone.length >= 10 && cNormPhone.slice(-10) === leadNormPhone.slice(-10))));
            return eMatch || pMatch;
        });

        // Transform Lead logs into initial Booking Notes & Customer Notes
        const inheritedBookingNotes: any[] = (leadToConvert.logs || []).map(l => ({
            id: `NOTE-LD-${l.id}`,
            text: `[Lead Log - ${l.type}]: ${l.content}`,
            author: l.sender || 'System',
            date: l.timestamp || new Date().toISOString()
        }));

        inheritedBookingNotes.unshift({
            id: `NOTE-CONV-${Date.now()}`,
            text: `Converted from Lead (Destination: ${leadToConvert.destination}, Budget: ${formatPrice(leadToConvert.potentialValue || 0)}). Travelers: ${leadToConvert.travelers || 'N/A'}.`,
            author: currentUser?.name || 'System',
            date: new Date().toISOString()
        });

        const inheritedCustomerNotes: any[] = (leadToConvert.logs || []).map(l => ({
            id: `NOTE-CUST-LD-${l.id}`,
            text: `[From Lead]: ${l.content}`,
            author: l.sender || 'System',
            date: l.timestamp || new Date().toISOString()
        }));

        let parsedLeadPrefs: any = {};
        if (typeof leadToConvert.preferences === 'string') {
            try { parsedLeadPrefs = JSON.parse(leadToConvert.preferences); } catch {
                parsedLeadPrefs = { dietary: [], flight: [], accommodation: [], note: leadToConvert.preferences };
            }
        } else if (typeof leadToConvert.preferences === 'object' && leadToConvert.preferences !== null) {
            parsedLeadPrefs = leadToConvert.preferences;
        }

        const parsedPax = parsePaxString(leadToConvert.travelers);
        const finalAdults = leadToConvert.paxAdult !== undefined ? leadToConvert.paxAdult : parsedPax.adults;
        const finalChildren = leadToConvert.paxChild !== undefined ? leadToConvert.paxChild : parsedPax.children;
        const finalInfants = leadToConvert.paxInfant !== undefined ? leadToConvert.paxInfant : parsedPax.infants;
        const finalGuestsStr = leadToConvert.travelers || formatPaxString(finalAdults, finalChildren, finalInfants);

        const fallbackStaffId = currentUser?.id && currentUser.id !== 999 ? currentUser.id : undefined;
        const resolvedAssignedTo = leadToConvert.assignedTo || fallbackStaffId;
        const resolvedAssignedStaffIds = leadToConvert.assignedStaffIds?.length
            ? leadToConvert.assignedStaffIds
            : (resolvedAssignedTo ? [resolvedAssignedTo] : []);

        try {
            await convertLeadToBooking(
                leadToConvert.id,
                {
                    type: (leadToConvert.type && ['Tour', 'Hotel', 'Car', 'Bus', 'Train', 'Flight'].includes(leadToConvert.type) ? leadToConvert.type : 'Tour') as BookingType,
                    customer: leadToConvert.name || 'Unnamed Traveler',
                    customerId: existingCustomer?.id || leadToConvert.customerId,
                    email: leadToConvert.email,
                    phone: leadToConvert.phone,
                    title: `Trip to ${leadToConvert.destination}`,
                    date: leadToConvert.startDate || new Date().toISOString().split('T')[0],
                    endDate: leadToConvert.endDate || undefined,
                    amount: leadToConvert.potentialValue || 0,
                    status: BookingStatus.PENDING,
                    payment: 'Unpaid',
                    guests: finalGuestsStr,
                    details: `Converted from Lead. Destination: ${leadToConvert.destination}. Budget: ${formatPrice(leadToConvert.potentialValue || 0)}.`,
                    notes: inheritedBookingNotes,
                    assignedTo: resolvedAssignedTo,
                    assignedStaffIds: resolvedAssignedStaffIds,
                    partnerId: leadToConvert.partnerId,
                    leadId: leadToConvert.id,
                    packageId: leadToConvert.packageId,

                    // Carry forward lead CRM details to Booking
                    whatsapp: leadToConvert.whatsapp,
                    isWhatsappSame: leadToConvert.isWhatsappSame,
                    altPhone: leadToConvert.altPhone,
                    paxAdult: finalAdults,
                    paxChild: finalChildren,
                    paxInfant: finalInfants,
                    serviceType: leadToConvert.serviceType,
                    residentialAddress: leadToConvert.residentialAddress,
                    officeAddress: leadToConvert.officeAddress
                },
                {
                    allowMultiple,
                    customerNotes: inheritedCustomerNotes,
                    leadPreferences: parsedLeadPrefs
                }
            );

            toast.success('Lead converted to Booking! Now visible in Pending bookings.');
        } catch (err: any) {
            toast.error(err.message || 'Failed to convert lead to booking.');
        } finally {
            setIsConverting(false);
        }
    };

    const handleCreateQuotation = () => {
        if (!selectedLead) return;
        navigate(`/admin/invoices/new?lead_id=${selectedLead.id}&type=Quotation`);
    };

    const openNewLeadForm = useCallback(() => {
        pasteAiAbortRef.current?.abort();
        pasteAiAbortRef.current = null;
        manuallyEditedFieldsRef.current.clear();
        setModalMode('add');
        const myStaffId = resolveDefaultStaffId();
        setIsPhoneFieldTouched(false);
        setIsPasteBoxOpen(false);
        setPasteInquiryText('');
        setAutoFilledFields([]);
        setIsAiParsingPaste(false);
        setPasteParseEngine(null);
        setPasteStatusNote(null);
        setLiveLookup({
            phoneMatches: [],
            nameMatches: [],
            leadMatches: [],
            isChecking: false,
            dismissedCustomerKey: null,
            dismissedLeadKey: null,
        });
        setLeadForm({
            status: 'New',
            priority: 'Medium',
            travelers: '2 Adults',
            source: 'Manual Entry',
            altPhone: '',
            whatsapp: '',
            isWhatsappSame: true,
            residentialAddress: '',
            officeAddress: '',
            paxAdult: 2,
            paxChild: 0,
            paxInfant: 0,
            assignedTo: myStaffId,
            assignedStaffIds: myStaffId ? [myStaffId] : [],
        });
        setIsAddTypeDialogOpen(false);
        setIsModalOpen(true);
    }, [resolveDefaultStaffId]);

    const handleSelectReturningCustomer = useCallback((customer: LeadLookupCustomer) => {
        pasteAiAbortRef.current?.abort();
        pasteAiAbortRef.current = null;
        manuallyEditedFieldsRef.current.clear();
        setIsAiParsingPaste(false);
        const preserveTrip = isModalOpen && modalMode === 'add';
        applyCustomerToLeadForm(customer, { preserveTripFields: preserveTrip });
        setModalMode('add');
        setIsAddTypeDialogOpen(false);
        setIsModalOpen(true);
        toast.success(`Loaded returning customer: ${customer.name}`);
    }, [applyCustomerToLeadForm, isModalOpen, modalMode]);

    const openAddModal = () => {
        setAddTypeInitialStep('choose');
        setIsAddTypeDialogOpen(true);
    };

    const handleExport = () => {
        if (!canAccess('leads', 'export_leads')) {
            toast.error('Permission Denied: You do not have permission to export leads data.');
            return;
        }

        const columns: ExportColumn<Lead>[] = [
            { header: 'ID', key: 'id', width: 25 },
            { header: 'Name', key: 'name', width: 30 },
            { header: 'Email', key: 'email', width: 35 },
            { header: 'Phone', key: 'phone', width: 20 },
            { header: 'Destination', key: 'destination', width: 25 },
            { header: 'Travelers', key: 'travelers', width: 15 },
            { header: 'Type', key: 'type', width: 20 },
            { header: 'Budget (INR)', key: 'potentialValue', width: 20 },
            { header: 'Status', key: 'status', width: 15 },
            { header: 'Source', key: 'source', width: 20 },
            { header: 'Added On', key: l => new Date(l.addedOn).toLocaleDateString(), width: 15 }
        ];

        exportToExcel(filteredLeads, columns, {
            filename: `Leads_Export_${new Date().toISOString().split('T')[0]}`,
            sheetName: 'Leads',
            title: 'SHRAWELLO Travel Hub - Leads Report',
            subtitle: `Generated on: ${new Date().toLocaleDateString('en-IN')}`
        });
        toast.success('Leads exported successfully!');
    };

    const openEditModal = () => {
        if (!selectedLead) return;
        
        // Helper to format date safely into local YYYY-MM-DD for date inputs
        const formatLocalIso = (dateStr?: string) => {
            if (!dateStr) return '';
            const d = new Date(dateStr);
            if (isNaN(d.getTime())) return '';
            // Guard against 1899-11-30 ghost dates from MySQL 0000-00-00
            if (d.getFullYear() <= 1900) return '';
            return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        };

        const parsedPax = parsePaxString(selectedLead.travelers);
        pasteAiAbortRef.current?.abort();
        pasteAiAbortRef.current = null;
        manuallyEditedFieldsRef.current.clear();
        setIsAiParsingPaste(false);
        setModalMode('edit');
        setLeadForm({ 
            ...selectedLead, 
            assignedStaffIds: selectedLead.assignedStaffIds || (selectedLead.assignedTo ? [selectedLead.assignedTo] : []),
            budget: selectedLead.budget || '',
            potentialValue: selectedLead.potentialValue || 0,
            startDate: formatLocalIso(selectedLead.startDate),
            endDate: formatLocalIso(selectedLead.endDate),
            altPhone: selectedLead.altPhone || '',
            whatsapp: selectedLead.whatsapp || '',
            isWhatsappSame: selectedLead.isWhatsappSame !== undefined ? selectedLead.isWhatsappSame : true,
            paxAdult: selectedLead.paxAdult !== undefined ? selectedLead.paxAdult : parsedPax.adults,
            paxChild: selectedLead.paxChild !== undefined ? selectedLead.paxChild : parsedPax.children,
            paxInfant: selectedLead.paxInfant !== undefined ? selectedLead.paxInfant : parsedPax.infants
        });
        setIsModalOpen(true);
    };

    // Compute agenda items once for use in both the strip and badge
    const agendaItems = (() => {
        const now = new Date();
        return followUps
            .filter(f => f.status === 'Pending' && f.scheduledAt && new Date(f.scheduledAt).getTime() <= now.setHours(23, 59, 59, 999))
            .sort((a, b) => {
                const priorityVal: Record<string, number> = { 'High': 3, 'Medium': 2, 'Low': 1 };
                const pDiff = (priorityVal[b.priority || 'Medium'] as number) - (priorityVal[a.priority || 'Medium'] as number);
                if (pDiff !== 0) return pDiff;
                return new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime();
            });
    })();
    const leadChecklist = useMemo(() => {
        if (!selectedLead) return [];
    return (tasks || []).filter(t => t.relatedLeadId === selectedLead.id && t.category === 'checklist');
    }, [tasks, selectedLead]);

    const completedLeadCount = leadChecklist.filter(t => t.status === 'Completed').length;
    const leadChecklistProgress = leadChecklist.length > 0 ? Math.round((completedLeadCount / leadChecklist.length) * 100) : 0;

    // Fix #9: 3-state toggle Pending → In Progress → Completed
    // Fix #14: Intercept before Completed to show note popup
    const handleToggleTask = async (task: Task) => {
        const cycle: Record<string, string> = { 'Pending': 'In Progress', 'In Progress': 'Completed', 'Completed': 'Pending', 'Overdue': 'In Progress' };
        const newStatus = cycle[task.status] || 'Pending';
        if (newStatus === 'Completed') {
            // Fix #14: show note modal before saving completion
            setCompletionNoteTask(task);
            setCompletionNoteText('');
            return;
        }
        try {
            await updateTask(task.id, { status: newStatus as any });
            window.dispatchEvent(new CustomEvent('tasks-changed'));
            toast.success(`Task marked as ${newStatus}`);
        } catch (e) {
            console.error('Failed to toggle task:', e);
            toast.error('Failed to update task status');
        }
    };

    // Fix #14: Confirm completion with optional note
    // Fix #11: Record who completed it + Fix #23: Log to lead timeline
    const handleConfirmCompletion = async () => {
        if (!completionNoteTask || !selectedLead) return;
        const now = new Date().toISOString();
        const completedByName = currentUser?.name || staff.find(s => String(s.id) === String(currentUser?.id))?.name || 'Staff';
        try {
            await updateTask(completionNoteTask.id, {
                status: 'Completed',
                completedAt: now,
                completedBy: completedByName,  // Fix #11
                completionNote: completionNoteText.trim() || undefined,  // Fix #14
            });
            // Fix #23: Log completion to lead timeline
            if (addLeadLog) {
                await addLeadLog(selectedLead.id, {
                    id: `LOG-${Date.now()}`,
                    type: 'Note',
                    content: `✅ Task completed: "${completionNoteTask.title}"${completionNoteText.trim() ? ` — ${completionNoteText.trim()}` : ''}`,
                    date: now,
                    author: completedByName,
                    sender: completedByName,
                } as any);
            }
            window.dispatchEvent(new CustomEvent('tasks-changed'));
            toast.success('Task marked complete');
        } catch (e) {
            toast.error('Failed to complete task');
        } finally {
            setCompletionNoteTask(null);
            setCompletionNoteText('');
        }
    };

    // Fix #7: Delete task
    const handleDeleteLeadTask = async (taskId: string) => {
        const ok = await confirmAction({ title: 'Delete Task', message: 'Delete this task? This cannot be undone.', confirmLabel: 'Delete', tone: 'danger' });
        if (!ok) return;
        try {
            await deleteTask(taskId);
            window.dispatchEvent(new CustomEvent('tasks-changed'));
            toast.success('Task deleted');
        } catch (e) { toast.error('Failed to delete task'); }
    };

    // Fix #8: Save inline task title edit
    const handleSaveTaskEdit = async (task: Task) => {
        if (!editingTaskTitle.trim()) return;
        try {
            await updateTask(task.id, { title: editingTaskTitle.trim() });
            setEditingTaskId(null);
            window.dispatchEvent(new CustomEvent('tasks-changed'));
            toast.success('Task updated');
        } catch (e) { toast.error('Failed to update task'); }
    };

    // Fix #12: Reassign task to different staff
    const handleReassignTask = async (taskId: string, newAssigneeId: string) => {
        try {
            await updateTask(taskId, { assignedTo: newAssigneeId });
            setReassigningTaskId(null);
            window.dispatchEvent(new CustomEvent('tasks-changed'));
            toast.success('Task reassigned');
        } catch (e) { toast.error('Failed to reassign task'); }
    };

    // Fix #16: Bulk mark all pending tasks as complete
    const handleMarkAllComplete = async () => {
        if (!selectedLead) return;
        const pending = leadChecklist.filter(t => t.status !== 'Completed');
        if (!pending.length) return;
        const completedByName = currentUser?.name || 'Staff';
        const now = new Date().toISOString();
        for (const task of pending) {
            try { await updateTask(task.id, { status: 'Completed', completedAt: now, completedBy: completedByName }); } catch {}
        }
        window.dispatchEvent(new CustomEvent('tasks-changed'));
        toast.success(`${pending.length} tasks marked complete`);
    };

    // Fix #16: Clear all completed tasks
    const handleClearCompleted = async () => {
        const completed = leadChecklist.filter(t => t.status === 'Completed');
        if (!completed.length) return;
        const ok = await confirmAction({ title: 'Clear Completed Tasks', message: `Delete ${completed.length} completed task(s)?`, confirmLabel: 'Delete All', tone: 'danger' });
        if (!ok) return;
        for (const task of completed) {
            try { await deleteTask(task.id); } catch {}
        }
        window.dispatchEvent(new CustomEvent('tasks-changed'));
        toast.success('Completed tasks cleared');
    };

    const highValueNoFollowUpCount = activeLeads.filter(
        l => (l.potentialValue || 0) >= 50000 &&
             followUps.filter(f => f.leadId === l.id && f.status === 'Pending').length === 0
    ).length;
    const totalScopedPipelineValue = scopedLeads.reduce((a, b) => a + (b.potentialValue || 0), 0);
    const activeFiltersCount =
        (search.trim() ? 1 : 0) +
        (activeTab !== 'All' ? 1 : 0) +
        (ownerFilter !== 'all' ? 1 : 0) +
        (sourceFilter !== 'all' ? 1 : 0) +
        (urgencyFilter !== 'all' ? 1 : 0);

    const handleResetFilters = () => {
        setSearch('');
        setActiveTab('All');
        setOwnerFilter('all');
        setSourceFilter('all');
        setUrgencyFilter('all');
    };

    const hasActiveLeadSubOverlay = Boolean(isModalOpen || isTransferModalOpen || emailModalLead);

    const leadFormModalNode = isModalOpen ? (
        <div
            className="fixed inset-0 z-[200] bg-black/50 flex items-end sm:items-center justify-center sm:p-4 backdrop-blur-sm animate-in fade-in"
            onKeyDown={(e) => {
                if (e.key === 'Escape' && !document.querySelector('[data-portal-popup="true"]')) {
                    e.stopPropagation();
                    setIsModalOpen(false);
                }
            }}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="lead-form-modal-title"
                className="bg-white dark:bg-[#1A2633] rounded-t-3xl sm:rounded-2xl w-full max-w-lg shadow-2xl p-6 animate-in slide-in-from-bottom-4 sm:zoom-in-95 max-h-[95vh] sm:max-h-[90vh] overflow-y-auto custom-scrollbar"
            >
                <div className="flex justify-between items-center mb-5 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <h3 id="lead-form-modal-title" className="font-bold text-lg text-slate-900 dark:text-white">
                        {modalMode === 'edit'
                            ? 'Edit Lead Details'
                            : (leadForm.customerId ? 'Add Lead — Returning Customer' : 'Add New Lead')}
                    </h3>
                    <div className="flex items-center gap-2">
                        {modalMode === 'add' && (
                            <button
                                type="button"
                                aria-expanded={isPasteBoxOpen}
                                aria-controls="whatsapp-paste-panel"
                                onClick={() => setIsPasteBoxOpen(prev => !prev)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                                    isPasteBoxOpen
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100'
                                }`}
                            >
                                <ClipboardPaste size={14} aria-hidden="true" />
                                <span>Paste Inquiry Text</span>
                            </button>
                        )}
                        <button type="button" onClick={() => setIsModalOpen(false)} aria-label="Close lead form">
                            <X size={20} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200" />
                        </button>
                    </div>
                </div>

                {modalMode === 'add' && isPasteBoxOpen && (
                    <div
                        id="whatsapp-paste-panel"
                        className="mb-5 p-3.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/50 space-y-2.5 animate-in fade-in"
                    >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                            <label htmlFor="lead-whatsapp-paste" className="text-xs font-black text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                                <Sparkles size={14} aria-hidden="true" className="text-emerald-600 dark:text-emerald-400" />
                                <span>Paste WhatsApp / Portal Message</span>
                            </label>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    aria-pressed={useAiPasteExtract}
                                    onClick={() => setUseAiPasteExtract(prev => !prev)}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors ${
                                        useAiPasteExtract
                                            ? 'bg-emerald-600/15 text-emerald-800 dark:text-emerald-200 border-emerald-400/60 dark:border-emerald-700'
                                            : 'bg-white/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                                    }`}
                                    title="Use AI + smart rules for messy or conversational messages"
                                >
                                    <Sparkles size={11} aria-hidden="true" />
                                    <span>AI Extract: {useAiPasteExtract ? 'On' : 'Off'}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        pasteAiAbortRef.current?.abort();
                                        pasteAiAbortRef.current = null;
                                        manuallyEditedFieldsRef.current.clear();
                                        setIsAiParsingPaste(false);
                                        setPasteInquiryText('');
                                        setAutoFilledFields([]);
                                        setPasteParseEngine(null);
                                        setPasteStatusNote(null);
                                    }}
                                    className="text-[11px] font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400"
                                >
                                    Clear
                                </button>
                            </div>
                        </div>
                        <textarea
                            id="lead-whatsapp-paste"
                            name="pasteInquiryText"
                            rows={3}
                            value={pasteInquiryText}
                            onChange={(e) => setPasteInquiryText(e.target.value)}
                            onPaste={(e) => {
                                const pasted = e.clipboardData.getData('text');
                                const el = e.currentTarget;
                                const replacesAll = !el.value.trim() || (el.selectionStart === 0 && el.selectionEnd === el.value.length);
                                if (pasted && replacesAll) {
                                    manuallyEditedFieldsRef.current.clear();
                                    setTimeout(() => handleApplyWhatsAppPaste(pasted), 0);
                                }
                            }}
                            placeholder='e.g. "Rahul Verma 9822012345 Kerala 5N/6D 4 adults Dec 15 budget 80k"'
                            className="w-full bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500 resize-y"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex-1 min-w-0 space-y-1" role="status" aria-live="polite">
                                {isAiParsingPaste && (
                                    <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                                        <Loader2 size={12} aria-hidden="true" className="animate-spin shrink-0" />
                                        <span>{pasteStatusNote || 'AI reading message...'}</span>
                                    </p>
                                )}
                                {!isAiParsingPaste && pasteStatusNote && (
                                    <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                                        {pasteParseEngine === 'ai' ? '✨ ' : '⚡ '}
                                        {pasteStatusNote}
                                    </p>
                                )}
                                <div className="flex flex-wrap items-center gap-1">
                                    {autoFilledFields.length > 0 ? (
                                        autoFilledFields.map(field => (
                                            <span
                                                key={field}
                                                className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 text-[10px] font-bold"
                                            >
                                                ✓ {field}
                                            </span>
                                        ))
                                    ) : !isAiParsingPaste && !pasteStatusNote ? (
                                        <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                            Extracts name, phones, addresses, destination, pax, dates, budget &amp; notes with AI.
                                        </span>
                                    ) : null}
                                </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                                {isAiParsingPaste && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            pasteAiAbortRef.current?.abort();
                                            pasteAiAbortRef.current = null;
                                            setIsAiParsingPaste(false);
                                            setPasteStatusNote('AI extraction cancelled.');
                                        }}
                                        className="px-2.5 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-700 text-[11px] font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40 transition-colors"
                                    >
                                        Stop
                                    </button>
                                )}
                                <button
                                    type="button"
                                    disabled={isAiParsingPaste}
                                    onClick={() => handleApplyWhatsAppPaste()}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-70 text-white text-xs font-bold shadow-xs transition-colors shrink-0"
                                >
                                    {isAiParsingPaste ? (
                                        <>
                                            <Loader2 size={12} aria-hidden="true" className="animate-spin" />
                                            <span>Extracting...</span>
                                        </>
                                    ) : (
                                        <span>Auto-Fill Form</span>
                                    )}
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {leadForm.customerId && (
                    <div className="mb-5 px-4 py-3 bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-200 dark:border-indigo-800/30 rounded-xl flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                            <UserCheck size={20} aria-hidden="true" className="text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                            <div className="min-w-0">
                                <p className="text-sm font-bold text-indigo-900 dark:text-indigo-300 truncate">
                                    Returning Customer: {leadForm.matchedCustomerName || leadForm.name || 'Linked Profile'}
                                </p>
                                <p className="text-xs text-indigo-700 dark:text-indigo-400 mt-0.5">
                                    {leadForm.matchedCustomerType ? `${leadForm.matchedCustomerType} · ` : ''}
                                    {leadForm.matchedCustomerBookingsCount != null && leadForm.matchedCustomerBookingsCount > 0
                                        ? `${leadForm.matchedCustomerBookingsCount} past ${leadForm.matchedCustomerBookingsCount === 1 ? 'trip' : 'trips'} · `
                                        : ''}
                                    History stays linked together.
                                </p>
                            </div>
                        </div>
                        {modalMode === 'add' && (
                            <button
                                type="button"
                                onClick={() => {
                                    setAddTypeInitialStep('returning');
                                    setIsAddTypeDialogOpen(true);
                                }}
                                className="shrink-0 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:underline px-2 py-1 rounded-lg hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40"
                            >
                                Change
                            </button>
                        )}
                    </div>
                )}

                {modalMode === 'add' && !leadForm.customerId && activePhoneMatch && (
                    <div
                        role="status"
                        aria-live="polite"
                        className="mb-5 p-4 rounded-xl bg-amber-50 dark:bg-amber-900/25 border-2 border-amber-300 dark:border-amber-700/70 space-y-3 animate-in fade-in"
                    >
                        <div className="flex items-start gap-3">
                            <AlertCircle size={20} aria-hidden="true" className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-black text-amber-900 dark:text-amber-200">
                                    {activePhoneMatch.matchSource === 'email'
                                        ? 'Old Customer Found by Email!'
                                        : 'Old Customer Found by Phone Number!'}
                                </p>
                                <p className="text-xs text-amber-800 dark:text-amber-300 mt-1 leading-relaxed">
                                    This contact already belongs to{' '}
                                    <span className="font-bold">{activePhoneMatch.name}</span>
                                    {activePhoneMatch.type ? ` (${activePhoneMatch.type})` : ''}
                                    {activePhoneMatch.bookingsCount > 0
                                        ? ` · ${activePhoneMatch.bookingsCount} past ${activePhoneMatch.bookingsCount === 1 ? 'trip' : 'trips'}`
                                        : ''}
                                    {activePhoneMatch.matchSource === 'altPhone'
                                        ? ' via Alternate Phone'
                                        : activePhoneMatch.matchSource === 'whatsapp'
                                            ? ' via WhatsApp'
                                            : ''}.
                                </p>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    applyCustomerToLeadForm(activePhoneMatch, { preserveTripFields: true });
                                    toast.success(`Switched to returning customer: ${activePhoneMatch.name}`);
                                }}
                                className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition-colors"
                            >
                                Switch &amp; Auto-Fill Returning Customer
                            </button>
                            <button
                                type="button"
                                onClick={() => setLiveLookup(prev => ({ ...prev, dismissedCustomerKey: contactMatchKey }))}
                                className="px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-xs font-bold hover:bg-amber-100/60 dark:hover:bg-amber-900/40 transition-colors"
                            >
                                Keep as New Lead
                            </button>
                        </div>
                    </div>
                )}

                {modalMode === 'add' && activeLeadMatch && (
                    <div
                        role="status"
                        aria-live="polite"
                        className="mb-5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800/50 flex flex-wrap items-center justify-between gap-3"
                    >
                        <div className="min-w-0 flex-1">
                            <p className="text-xs font-black text-rose-800 dark:text-rose-300">
                                Existing Lead Found:{' '}
                                {activeLeadMatch.leadNumber
                                    ? `LD-${String(activeLeadMatch.leadNumber).padStart(4, '0')}`
                                    : activeLeadMatch.name}
                            </p>
                            <p className="text-xs text-rose-700 dark:text-rose-400 mt-0.5 truncate">
                                {activeLeadMatch.name} · Status: {activeLeadMatch.status}
                                {activeLeadMatch.destination ? ` · ${activeLeadMatch.destination}` : ''}
                            </p>
                        </div>
                        {leads.some(l => l.id === activeLeadMatch.id) ? (
                            <button
                                type="button"
                                onClick={() => {
                                    setIsModalOpen(false);
                                    setSelectedLeadId(activeLeadMatch.id);
                                }}
                                className="shrink-0 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-colors"
                            >
                                Open Existing Lead
                            </button>
                        ) : (
                            <span className="shrink-0 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                                Assigned to another member
                            </span>
                        )}
                    </div>
                )}

                <form aria-labelledby="lead-form-modal-title" onSubmit={handleFormSubmit} className="space-y-4">
                    <div>
                        <label htmlFor="lead-form-name" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Full Name</label>
                        <input id="lead-form-name" name="name" autoComplete="name" required placeholder="Client Name" value={leadForm.name || ''} onChange={e => { markLeadFieldEdited('name'); setLeadForm({ ...leadForm, name: e.target.value }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                        {modalMode === 'add' && !leadForm.customerId && !activePhoneMatch && liveLookup.nameMatches.length > 0 && (
                            <div className="mt-2 p-2.5 rounded-xl bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800/40">
                                <p className="text-[11px] font-bold text-sky-900 dark:text-sky-300">
                                    {hasTypedEnoughPhoneForCheck
                                        ? 'An old customer shares this name, though with a different phone number:'
                                        : 'Old customer with this name found — enter phone number to verify, or click to select:'}
                                </p>
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    {liveLookup.nameMatches.slice(0, 3).map(match => (
                                        <button
                                            key={match.id}
                                            type="button"
                                            onClick={() => {
                                                applyCustomerToLeadForm(match, { preserveTripFields: true });
                                                toast.success(`Linked to existing customer: ${match.name}`);
                                            }}
                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-sky-200 dark:border-sky-700 text-[11px] font-bold text-sky-800 dark:text-sky-200 hover:border-sky-400 transition-colors"
                                        >
                                            <span>{match.name}</span>
                                            {match.phone && <span className="text-slate-500 dark:text-slate-400">· {match.phone}</span>}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label htmlFor="lead-form-phone" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Phone</label>
                            <input id="lead-form-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" required placeholder="Phone Number" value={leadForm.phone || ''} onBlur={() => setIsPhoneFieldTouched(true)} onChange={e => { markLeadFieldEdited('phone'); setLeadForm({ ...leadForm, phone: e.target.value, whatsapp: (leadForm.isWhatsappSame ?? true) ? e.target.value : leadForm.whatsapp }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                        </div>
                        <div>
                            <label htmlFor="lead-form-email" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Email</label>
                            <input id="lead-form-email" name="email" type="email" autoComplete="email" autoCorrect="off" autoCapitalize="none" spellCheck={false} required placeholder="Email Address" value={leadForm.email || ''} onChange={e => { markLeadFieldEdited('email'); setLeadForm({ ...leadForm, email: e.target.value }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label htmlFor="lead-form-alt-phone" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Alternate Phone</label>
                            <input id="lead-form-alt-phone" name="altPhone" type="tel" inputMode="tel" placeholder="Alternate Number" value={leadForm.altPhone || ''} onBlur={() => setIsPhoneFieldTouched(true)} onChange={e => { markLeadFieldEdited('altPhone'); setLeadForm({ ...leadForm, altPhone: e.target.value }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                        </div>
                        <div>
                            <div className="flex items-center justify-between mb-1">
                                <label htmlFor="lead-form-whatsapp" className="text-xs font-bold text-slate-500 uppercase block">WhatsApp Number</label>
                                <div className="flex items-center gap-1.5">
                                    <input type="checkbox" id="lead-is-whatsapp-same" checked={Boolean(leadForm.isWhatsappSame ?? true)} onChange={e => {
                                        const checked = e.target.checked;
                                        markLeadFieldEdited('isWhatsappSame', 'whatsapp');
                                        setLeadForm({
                                            ...leadForm,
                                            isWhatsappSame: checked,
                                            whatsapp: checked ? (leadForm.phone || '') : ''
                                        });
                                    }} className="rounded border-slate-300 text-primary focus:ring-primary h-3.5 w-3.5" />
                                    <label htmlFor="lead-is-whatsapp-same" className="text-[10px] font-bold text-slate-400 cursor-pointer select-none">Same as Phone</label>
                                </div>
                            </div>
                            <input id="lead-form-whatsapp" name="whatsapp" type="tel" inputMode="tel" placeholder="WhatsApp Number" disabled={Boolean(leadForm.isWhatsappSame ?? true)} value={(leadForm.isWhatsappSame ?? true) ? (leadForm.phone || '') : (leadForm.whatsapp || '')} onBlur={() => setIsPhoneFieldTouched(true)} onChange={e => { markLeadFieldEdited('whatsapp'); setLeadForm({ ...leadForm, whatsapp: e.target.value }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary disabled:opacity-55 disabled:cursor-not-allowed" />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label htmlFor="lead-form-res-address" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Residential Address</label>
                            <input id="lead-form-res-address" name="residentialAddress" autoComplete="street-address" placeholder="Home Address" value={leadForm.residentialAddress || ''} onChange={e => { markLeadFieldEdited('residentialAddress'); setLeadForm({ ...leadForm, residentialAddress: e.target.value }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                        </div>
                        <div>
                            <label htmlFor="lead-form-office-address" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Office Address</label>
                            <input id="lead-form-office-address" name="officeAddress" placeholder="Work Address" value={leadForm.officeAddress || ''} onChange={e => { markLeadFieldEdited('officeAddress'); setLeadForm({ ...leadForm, officeAddress: e.target.value }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label htmlFor="lead-form-destination" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Destination</label>
                            <input id="lead-form-destination" name="destination" required placeholder="e.g. Kyoto, Japan" value={leadForm.destination || ''} onChange={e => { markLeadFieldEdited('destination'); setLeadForm({ ...leadForm, destination: e.target.value }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                        </div>
                        <div>
                            <label htmlFor="lead-form-location" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Customer Home Location</label>
                            <input id="lead-form-location" name="location" placeholder="e.g. Mumbai, IN" value={leadForm.location || ''} onChange={e => { markLeadFieldEdited('location'); setLeadForm({ ...leadForm, location: e.target.value }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label htmlFor="lead-form-potential-value" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Estimated Value (₹)</label>
                            <input id="lead-form-potential-value" name="potentialValue" type="number" inputMode="numeric" placeholder="0" value={leadForm.potentialValue !== undefined ? leadForm.potentialValue : ''} onChange={e => { markLeadFieldEdited('potentialValue'); setLeadForm({ ...leadForm, potentialValue: Number(e.target.value) || 0 }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                        </div>
                        <div>
                            <label htmlFor="lead-form-budget" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Target Budget Range (₹)</label>
                            <input id="lead-form-budget" name="budget" placeholder="e.g. 50,000 – 80,000" value={leadForm.budget || ''} onChange={e => { markLeadFieldEdited('budget'); setLeadForm({ ...leadForm, budget: e.target.value }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label htmlFor="lead-form-type" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Trip Type</label>
                            <BrandSelect id="lead-form-type" name="type" value={leadForm.type || 'Tour'} onChange={e => { markLeadFieldEdited('type'); setLeadForm({ ...leadForm, type: e.target.value }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary">
                                {['Tour', 'Hotel', 'Car', 'Bus', 'Train', 'Flight', 'Custom Package'].map(t => <option key={t} value={t}>{t}</option>)}
                            </BrandSelect>
                        </div>
                        <div>
                            <div className="flex items-center justify-between mb-1">
                                <label htmlFor="lead-form-status" className="text-xs font-bold text-slate-500 uppercase block">Status</label>
                                {isFormLeadLocked && formLinkedBooking && (
                                    <span className="flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                        <Lock size={10} /> Locked
                                    </span>
                                )}
                            </div>
                            <BrandSelect
                                id="lead-form-status"
                                name="status"
                                value={leadForm.status}
                                disabled={isFormLeadLocked}
                                onChange={e => { markLeadFieldEdited('status'); setLeadForm({ ...leadForm, status: e.target.value as any }); }}
                                className={`w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none ${
                                    isFormLeadLocked
                                        ? 'opacity-60 cursor-not-allowed bg-slate-100 dark:bg-slate-800/60'
                                        : 'focus:ring-2 focus:ring-primary'
                                }`}
                            >
                                {['New', 'Warm', 'Hot', 'Cold', 'Offer Sent', 'Converted'].map(s => <option key={s} value={s}>{s}</option>)}
                            </BrandSelect>
                            {isFormLeadLocked && formLinkedBooking && (
                                <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1 font-semibold flex items-center gap-1">
                                    <Lock size={11} className="shrink-0" />
                                    <span>Locked to Booking #{formLinkedBooking.bookingNumber || formLinkedBooking.id}. Delete booking to change status.</span>
                                </p>
                            )}
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label htmlFor="lead-form-source" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Lead Source</label>
                            <BrandSelect
                                id="lead-form-source"
                                name="source"
                                value={leadForm.source || 'Manual Entry'}
                                onChange={e => { markLeadFieldEdited('source'); setLeadForm({ ...leadForm, source: e.target.value }); }}
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary"
                            >
                                {Array.from(new Set([leadForm.source, ...knownSources].filter(Boolean) as string[])).map(src => (
                                    <option key={src} value={src}>{src}</option>
                                ))}
                            </BrandSelect>
                        </div>
                        <div>
                            <label htmlFor="lead-form-priority" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Priority</label>
                            <BrandSelect
                                id="lead-form-priority"
                                name="priority"
                                value={leadForm.priority || 'Medium'}
                                onChange={e => { markLeadFieldEdited('priority'); setLeadForm({ ...leadForm, priority: e.target.value as any }); }}
                                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary"
                            >
                                {['High', 'Medium', 'Low'].map(p => <option key={p} value={p}>{p}</option>)}
                            </BrandSelect>
                        </div>
                    </div>
                    <div>
                        {modalMode === 'edit' && !canAccess('leads', 'reassign_staff') ? (
                            <div className="p-3 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-xl">
                                <p className="text-xs font-bold text-slate-500 uppercase mb-1">Assigned Team / Owner</p>
                                <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                                    {leadForm.assignedTo ? (staff.find(s => Number(s.id) === Number(leadForm.assignedTo))?.name || `Staff #${leadForm.assignedTo}`) : 'Unassigned'}
                                </p>
                                <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1 font-semibold flex items-center gap-1">
                                    <span className="material-symbols-outlined text-[12px]">lock</span>
                                    Reassigning staff requires Manager or Admin permissions.
                                </p>
                            </div>
                        ) : (
                            <StaffMultiSelect
                                staffMembers={staff}
                                selectedStaffIds={leadForm.assignedStaffIds || (leadForm.assignedTo ? [leadForm.assignedTo] : [])}
                                primaryStaffId={leadForm.assignedTo}
                                onChange={(ids) => setLeadForm({
                                    ...leadForm,
                                    assignedStaffIds: ids,
                                    assignedTo: ids.length > 0 ? ids[0] : undefined
                                })}
                                onPrimaryChange={(primaryId) => setLeadForm({
                                    ...leadForm,
                                    assignedTo: primaryId
                                })}
                                label="Assigned Team / Multi-Staff"
                                placeholder="Select one or more staff members..."
                                helperText="Assign one or multiple staff members. The first or starred member is the Primary Lead Owner."
                            />
                        )}
                    </div>
                    <div>
                        <label htmlFor="lead-form-preferences" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Special Preferences / Notes</label>
                        {(() => {
                            const prefChips = getStructuredPreferenceChips(leadForm.preferences);
                            const editableNote = extractEditablePreferenceNote(leadForm.preferences);
                            return (
                                <>
                                    {prefChips.length > 0 && (
                                        <div className="mb-2 p-2.5 rounded-xl bg-violet-50/70 dark:bg-violet-950/20 border border-violet-200/70 dark:border-violet-800/40">
                                            <p className="text-[10px] font-black uppercase tracking-wider text-violet-700 dark:text-violet-300 mb-1.5">
                                                Trip Form Preferences (Preserved Automatically)
                                            </p>
                                            <div className="flex flex-wrap gap-1.5">
                                                {prefChips.map((chip) => (
                                                    <span
                                                        key={`${chip.label}-${chip.value}`}
                                                        className="inline-flex items-baseline gap-1 px-2 py-0.5 rounded-md bg-white/90 dark:bg-slate-900/70 border border-violet-200/60 dark:border-violet-800/50 text-[11px]"
                                                    >
                                                        <span className="font-bold text-slate-500 dark:text-slate-400">{chip.label}:</span>
                                                        <span className="font-bold text-slate-800 dark:text-slate-100">{chip.value}</span>
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                    <textarea
                                        id="lead-form-preferences"
                                        name="preferences"
                                        placeholder={prefChips.length > 0 ? 'Add additional guest notes or follow-up preferences...' : 'Accommodation preferences, dietary requirements, special requests...'}
                                        value={editableNote}
                                        onChange={e => {
                                            markLeadFieldEdited('preferences');
                                            const nextVal = e.target.value;
                                            setLeadForm(prev => ({ ...prev, preferences: mergePreferenceNote(prev.preferences, nextVal) }));
                                        }}
                                        className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary min-h-[5rem] resize-y"
                                    />
                                </>
                            );
                        })()}
                    </div>
                    <div>
                        <span className="text-xs font-bold text-slate-500 uppercase mb-1 block">Travelers</span>
                        <TravelerSelector
                            value={leadForm.travelers || '2 Adults'}
                            onChange={(val) => { markLeadFieldEdited('travelers'); setLeadForm(prev => ({ ...prev, travelers: val })); }}
                            onCountsChange={(counts) => setLeadForm(prev => ({ ...prev, paxAdult: counts.adults, paxChild: counts.children, paxInfant: counts.infants }))}
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label htmlFor="lead-form-start-date" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Start Date</label>
                            <BrandDatePicker id="lead-form-start-date" name="startDate" type="date" value={leadForm.startDate || ''} onChange={e => { markLeadFieldEdited('startDate'); setLeadForm({ ...leadForm, startDate: e.target.value }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                        </div>
                        <div>
                            <label htmlFor="lead-form-end-date" className="text-xs font-bold text-slate-500 uppercase mb-1 block">End Date</label>
                            <BrandDatePicker id="lead-form-end-date" name="endDate" type="date" value={leadForm.endDate || ''} onChange={e => { markLeadFieldEdited('endDate'); setLeadForm({ ...leadForm, endDate: e.target.value }); }} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                        </div>
                    </div>
                    <button type="submit" disabled={isSubmittingLead} className="w-full bg-primary text-white py-4 rounded-xl font-bold shadow-lg shadow-primary/20 hover:bg-primary-dark transition-all mt-2 disabled:opacity-60 disabled:cursor-not-allowed">
                        {isSubmittingLead
                            ? (modalMode === 'edit' ? 'Updating Lead...' : 'Saving Lead...')
                            : (modalMode === 'edit' ? 'Update Lead' : 'Save Lead')}
                    </button>
                </form>
            </div>
        </div>
    ) : null;

    const transferModalNode = selectedLead ? (
        <TransferRequestModal
            isOpen={isTransferModalOpen}
            onClose={() => setIsTransferModalOpen(false)}
            itemType="Lead"
            itemId={selectedLead.id}
            itemName={selectedLead.name}
            staffList={staff}
            currentAssigneeId={selectedLead.assignedTo}
            onSuccess={() => {
                refetchTransfers();
                refetchLeads();
            }}
        />
    ) : null;

    const emailModalNode = emailModalLead ? (
        <SendEmailModal
            isOpen={!!emailModalLead}
            onClose={() => setEmailModalLead(null)}
            defaultEmail={emailModalLead.email}
            refId={emailModalLead.id}
            templateType="custom"
            title={`Send Email: ${emailModalLead.name}`}
            details={{
                clientName: emailModalLead.name,
                destination: emailModalLead.destination,
                travelDates: emailModalLead.travelDates || emailModalLead.startDate,
                totalAmount: emailModalLead.potentialValue || emailModalLead.budget
            }}
        />
    ) : null;

    return (
        <div className="flex h-full admin-page-bg">

            {/* MAIN CONTENT AREA */}
            <div className="flex-1 flex flex-col min-w-0 transition-all duration-300">

                <div className="px-3 sm:px-6 lg:px-8 py-4 sm:py-6 max-w-[1600px] mx-auto w-full">

                    {/* ── 1. CLEAN SINGLE-ROW HEADER ── */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
                        <div>
                            <div className="flex flex-wrap items-center gap-2.5">
                                <h1 className="font-display text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
                                    Lead Tracking
                                </h1>
                                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 tabular-nums">
                                    {scopedLeads.length} leads
                                </span>
                                {overdueTasksCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => setUrgencyFilter(prev => prev === 'overdue' ? 'all' : 'overdue')}
                                        className={`px-2.5 py-0.5 rounded-full text-xs font-black tabular-nums transition-colors ${
                                            urgencyFilter === 'overdue'
                                                ? 'bg-red-600 text-white shadow-xs'
                                                : 'bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 hover:bg-red-100'
                                        }`}
                                        title="Filter to leads with overdue follow-ups"
                                    >
                                        {overdueTasksCount} Overdue
                                    </button>
                                )}
                            </div>
                            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                                <span className="text-primary font-bold tabular-nums">{tasksDueTodayCount}</span> follow-up{tasksDueTodayCount === 1 ? '' : 's'} due now
                                {activeFiltersCount > 0 && (
                                    <span className="ml-2 text-slate-400">
                                        · Showing <strong className="text-slate-700 dark:text-slate-200 tabular-nums">{sortedLeads.length}</strong> filtered
                                    </span>
                                )}
                            </p>
                        </div>

                        <div className="flex items-center gap-2 self-start sm:self-auto">
                            <button
                                type="button"
                                onClick={() => setIsAgendaExpanded(v => !v)}
                                aria-expanded={isAgendaExpanded}
                                className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-all ${
                                    isAgendaExpanded
                                        ? 'bg-primary/10 border-primary/40 text-primary shadow-xs'
                                        : 'bg-white dark:bg-[#1A2633] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                                }`}
                            >
                                <CalendarDays size={15} className="text-primary shrink-0" aria-hidden="true" />
                                <span>Agenda</span>
                                <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black tabular-nums ${
                                    agendaItems.length > 0
                                        ? 'bg-primary text-white'
                                        : 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300'
                                }`}>
                                    {agendaItems.length > 0 ? agendaItems.length : 'Clear'}
                                </span>
                            </button>

                            <div className="relative">
                                <button
                                    type="button"
                                    onClick={() => setMoreMenuOpen(v => !v)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Escape') setMoreMenuOpen(false);
                                    }}
                                    aria-expanded={moreMenuOpen}
                                    aria-haspopup="menu"
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#1A2633] border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                                    title="Import, Export & Report Tools"
                                >
                                    <MoreHorizontal size={15} aria-hidden="true" />
                                    <span className="hidden sm:inline">Tools</span>
                                </button>
                                {moreMenuOpen && (
                                    <>
                                        <div
                                            className="fixed inset-0 z-30"
                                            aria-hidden="true"
                                            onClick={() => setMoreMenuOpen(false)}
                                        />
                                        <div
                                            role="menu"
                                            aria-label="Lead tools"
                                            className="absolute right-0 mt-1.5 w-52 rounded-xl bg-white dark:bg-[#1A2633] border border-slate-200 dark:border-slate-700 shadow-xl py-1.5 z-40"
                                        >
                                            {hasPermission('leads', 'manage') && canAccess('leads', 'import_leads') && (
                                                <button
                                                    type="button"
                                                    role="menuitem"
                                                    onClick={() => {
                                                        setMoreMenuOpen(false);
                                                        setIsImportModalOpen(true);
                                                    }}
                                                    className="w-full px-3.5 py-2 text-left text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5"
                                                >
                                                    <span className="material-symbols-outlined text-[17px] text-slate-500">upload_file</span>
                                                    Import Leads (CSV/Excel)
                                                </button>
                                            )}
                                            <Link
                                                to="/admin/reports?entity=leads"
                                                role="menuitem"
                                                onClick={() => setMoreMenuOpen(false)}
                                                className="w-full px-3.5 py-2 text-left text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5"
                                            >
                                                <span className="material-symbols-outlined text-[17px] text-primary">analytics</span>
                                                Lead Report Center
                                            </Link>
                                            {canAccess('leads', 'export_leads') && (
                                                <button
                                                    type="button"
                                                    role="menuitem"
                                                    onClick={() => {
                                                        setMoreMenuOpen(false);
                                                        handleExport();
                                                    }}
                                                    className="w-full px-3.5 py-2 text-left text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5"
                                                >
                                                    <span className="material-symbols-outlined text-[17px] text-slate-500">download</span>
                                                    Export Filtered ({sortedLeads.length})
                                                </button>
                                            )}
                                        </div>
                                    </>
                                )}
                            </div>

                            {hasPermission('leads', 'manage') && (
                                <button
                                    type="button"
                                    onClick={openAddModal}
                                    className="inline-flex items-center gap-1.5 bg-primary hover:bg-primary-dark text-white px-4 py-2 rounded-xl text-xs sm:text-sm font-bold shadow-lg shadow-primary/20 transition-transform active:scale-95 whitespace-nowrap btn-glow"
                                >
                                    <Plus size={17} aria-hidden="true" />
                                    <span>Add Lead</span>
                                </button>
                            )}
                        </div>
                    </div>

                    {/* ── 2. INTERACTIVE KPI FILTER CARDS ── */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5 stagger-cards">
                        {/* Card 1: Active Pipeline + High-Val / No Follow-up filter */}
                        <div className={`bg-white dark:bg-[#1A2633] p-4 rounded-2xl border transition-all flex flex-col justify-between ${
                            urgencyFilter === 'high_value' || urgencyFilter === 'no_followup'
                                ? 'border-primary ring-2 ring-primary/20 shadow-sm'
                                : 'border-slate-200/80 dark:border-slate-800 shadow-xs'
                        }`}>
                            <button
                                type="button"
                                onClick={() => setUrgencyFilter(prev => prev === 'high_value' ? 'all' : 'high_value')}
                                aria-pressed={urgencyFilter === 'high_value'}
                                className="text-left group w-full"
                            >
                                <div className="flex justify-between items-center mb-1.5">
                                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider group-hover:text-primary transition-colors">
                                        Active Pipeline
                                    </span>
                                    <span className="h-7 w-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center">
                                        <span className="material-symbols-outlined text-[16px]">payments</span>
                                    </span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-2xl font-black text-slate-900 dark:text-white tracking-tight tabular-nums">
                                        {formatPriceCompact(activePipelineValue)}
                                    </span>
                                    {highValueActiveCount > 0 && (
                                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                                            urgencyFilter === 'high_value'
                                                ? 'bg-primary text-white border-primary'
                                                : 'bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border-purple-200/60'
                                        }`}>
                                            {highValueActiveCount} High-Val
                                        </span>
                                    )}
                                </div>
                            </button>
                            <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px]">
                                <span className="text-slate-400 font-medium tabular-nums">{activeLeads.length} active</span>
                                {highValueNoFollowUpCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => setUrgencyFilter(prev => prev === 'no_followup' ? 'all' : 'no_followup')}
                                        aria-pressed={urgencyFilter === 'no_followup'}
                                        className={`font-bold px-1.5 py-0.5 rounded transition-colors ${
                                            urgencyFilter === 'no_followup'
                                                ? 'bg-purple-600 text-white'
                                                : 'text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-900/30'
                                        }`}
                                        title="Filter high-value leads (₹50k+) with no scheduled follow-up"
                                    >
                                        {highValueNoFollowUpCount} need task
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Card 2: Conversion Rate -> Filter Converted */}
                        <button
                            type="button"
                            onClick={() => setActiveTab(prev => prev === 'Converted' ? 'All' : 'Converted')}
                            aria-pressed={activeTab === 'Converted'}
                            className={`bg-white dark:bg-[#1A2633] p-4 rounded-2xl border text-left transition-all flex flex-col justify-between group ${
                                activeTab === 'Converted'
                                    ? 'border-emerald-500 ring-2 ring-emerald-500/20 shadow-sm'
                                    : 'border-slate-200/80 dark:border-slate-800 shadow-xs hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                        >
                            <div className="w-full">
                                <div className="flex justify-between items-center mb-1.5">
                                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider group-hover:text-emerald-600 transition-colors">
                                        Conversion
                                    </span>
                                    <span className="h-7 w-7 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center">
                                        <span className="material-symbols-outlined text-[16px]">trending_up</span>
                                    </span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-2xl font-black text-slate-900 dark:text-white tracking-tight tabular-nums">
                                        {conversionRate}%
                                    </span>
                                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                        activeTab === 'Converted'
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300'
                                    }`}>
                                        {convertedLeadsCount} Won
                                    </span>
                                </div>
                            </div>
                            <p className="text-[11px] text-slate-400 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 font-medium w-full">
                                Click to filter converted leads
                            </p>
                        </button>

                        {/* Card 3: Follow-up Health -> Filter Overdue / Due Today */}
                        <div className={`bg-white dark:bg-[#1A2633] p-4 rounded-2xl border transition-all flex flex-col justify-between ${
                            urgencyFilter === 'overdue' || urgencyFilter === 'today'
                                ? 'border-amber-500 ring-2 ring-amber-500/20 shadow-sm'
                                : 'border-slate-200/80 dark:border-slate-800 shadow-xs'
                        }`}>
                            <button
                                type="button"
                                onClick={() => setUrgencyFilter(prev => prev === 'today' ? 'all' : 'today')}
                                aria-pressed={urgencyFilter === 'today'}
                                className="text-left group w-full"
                            >
                                <div className="flex justify-between items-center mb-1.5">
                                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider group-hover:text-amber-600 transition-colors">
                                        Follow-ups Due
                                    </span>
                                    <span className="h-7 w-7 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-600 flex items-center justify-center">
                                        <Clock size={16} aria-hidden="true" />
                                    </span>
                                </div>
                                <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-2xl font-black text-slate-900 dark:text-white tracking-tight tabular-nums">
                                        {tasksDueTodayCount}
                                    </span>
                                    <span className="text-[11px] font-semibold text-slate-400">
                                        {urgencyFilter === 'today' ? 'Showing Today' : 'Due Now'}
                                    </span>
                                </div>
                            </button>
                            <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px]">
                                <span className="text-slate-400 font-medium">Filter tasks</span>
                                {overdueTasksCount > 0 ? (
                                    <button
                                        type="button"
                                        onClick={() => setUrgencyFilter(prev => prev === 'overdue' ? 'all' : 'overdue')}
                                        aria-pressed={urgencyFilter === 'overdue'}
                                        className={`font-black px-2 py-0.5 rounded-full transition-colors tabular-nums ${
                                            urgencyFilter === 'overdue'
                                                ? 'bg-red-600 text-white'
                                                : 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 hover:bg-red-200'
                                        }`}
                                    >
                                        {overdueTasksCount} Overdue
                                    </button>
                                ) : (
                                    <span className="text-emerald-600 font-bold">On Track</span>
                                )}
                            </div>
                        </div>

                        {/* Card 4: Lead Health -> Direct Filter Buttons for Unassigned & Cold */}
                        <div className={`bg-white dark:bg-[#1A2633] p-4 rounded-2xl border transition-all flex flex-col justify-between ${
                            ownerFilter === 'unassigned' || activeTab === 'Cold'
                                ? 'border-indigo-500 ring-2 ring-indigo-500/20 shadow-sm'
                                : 'border-slate-200/80 dark:border-slate-800 shadow-xs'
                        }`}>
                            <div>
                                <div className="flex justify-between items-center mb-2">
                                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                                        Lead Health
                                    </span>
                                    <span className="h-7 w-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 flex items-center justify-center">
                                        <span className="material-symbols-outlined text-[16px]">health_metrics</span>
                                    </span>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setOwnerFilter(prev => prev === 'unassigned' ? 'all' : 'unassigned')}
                                        aria-pressed={ownerFilter === 'unassigned'}
                                        className={`p-2 rounded-xl border text-left transition-all ${
                                            ownerFilter === 'unassigned'
                                                ? 'bg-amber-600 text-white border-amber-600'
                                                : 'bg-amber-50/70 dark:bg-amber-900/15 border-amber-200/70 dark:border-amber-800/40 hover:bg-amber-100/80'
                                        }`}
                                    >
                                        <p className={`text-lg font-black leading-none tabular-nums ${
                                            ownerFilter === 'unassigned' ? 'text-white' : 'text-amber-700 dark:text-amber-400'
                                        }`}>
                                            {unassignedCount}
                                        </p>
                                        <p className={`text-[10px] font-bold mt-1 ${
                                            ownerFilter === 'unassigned' ? 'text-amber-50' : 'text-amber-700/80 dark:text-amber-300'
                                        }`}>
                                            Unassigned
                                        </p>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setActiveTab(prev => prev === 'Cold' ? 'All' : 'Cold')}
                                        aria-pressed={activeTab === 'Cold'}
                                        className={`p-2 rounded-xl border text-left transition-all ${
                                            activeTab === 'Cold'
                                                ? 'bg-indigo-600 text-white border-indigo-600'
                                                : 'bg-indigo-50/70 dark:bg-indigo-900/15 border-indigo-200/70 dark:border-indigo-800/40 hover:bg-indigo-100/80'
                                        }`}
                                    >
                                        <p className={`text-lg font-black leading-none tabular-nums ${
                                            activeTab === 'Cold' ? 'text-white' : 'text-indigo-700 dark:text-indigo-400'
                                        }`}>
                                            {coldLeadsCount}
                                        </p>
                                        <p className={`text-[10px] font-bold mt-1 ${
                                            activeTab === 'Cold' ? 'text-indigo-50' : 'text-indigo-700/80 dark:text-indigo-300'
                                        }`}>
                                            Cold Leads
                                        </p>
                                    </button>
                                </div>
                            </div>
                            <p className="text-[11px] text-slate-400 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 font-medium">
                                Click badge to assign or re-engage
                            </p>
                        </div>
                    </div>

                    {/* ── 3. UNIFIED INTERACTIVE STAGE RIBBON (Replaces Funnel + Tabs) ── */}
                    <div className="mb-4 bg-white dark:bg-[#1A2633] p-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
                        <div className="flex items-center justify-between px-1 mb-2.5">
                            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                                <span className="material-symbols-outlined text-primary text-[15px]">filter_alt</span>
                                Pipeline Stages
                            </span>
                            <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                                Total: <strong className="text-slate-900 dark:text-white">{formatPrice(totalScopedPipelineValue)}</strong>
                            </span>
                        </div>
                        <div className="flex items-stretch gap-2 overflow-x-auto hide-scrollbar pb-0.5">
                            <button
                                type="button"
                                onClick={() => setActiveTab('All')}
                                aria-pressed={activeTab === 'All'}
                                className={`shrink-0 px-3.5 py-2 rounded-xl border text-left transition-all flex flex-col justify-between min-w-[115px] ${
                                    activeTab === 'All'
                                        ? 'border-primary bg-primary/8 dark:bg-primary/15 ring-1 ring-primary shadow-xs'
                                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-black text-slate-800 dark:text-white">All Stages</span>
                                    <span className="text-[11px] font-black px-1.5 py-0.5 rounded-full bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 tabular-nums">
                                        {scopedLeads.length}
                                    </span>
                                </div>
                                <span className="text-[11px] font-bold text-slate-500 mt-1 tabular-nums">
                                    {formatPriceCompact(totalScopedPipelineValue)}
                                </span>
                            </button>

                            {stageSummary.map(item => {
                                const isSelected = activeTab === item.stage;
                                const meta = STAGE_VISUAL_META[item.stage];
                            return (
                                    <button
                                        key={item.stage}
                                        type="button"
                                        onClick={() => setActiveTab(isSelected ? 'All' : item.stage)}
                                        aria-pressed={isSelected}
                                        className={`shrink-0 flex-1 min-w-[132px] px-3 py-2 rounded-xl border text-left transition-all ${
                                            isSelected
                                                ? 'border-primary ring-1 ring-primary bg-primary/8 dark:bg-primary/15 shadow-xs'
                                                : 'border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900/40 hover:border-slate-300 dark:hover:border-slate-600'
                                        }`}
                                    >
                                        <div className="flex items-center justify-between gap-1.5">
                                            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                                                <span className={`w-2 h-2 rounded-full shrink-0 ${meta.barBg}`} />
                                                {item.stage}
                                            </span>
                                            <span className={`text-[11px] font-black px-1.5 py-0.5 rounded-full border tabular-nums ${meta.pillBg} ${meta.pillText}`}>
                                                {item.count}
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 mt-1">
                                            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                                                {formatPriceCompact(item.value)}
                                            </span>
                                            <span className="text-[10px] font-bold text-slate-400 tabular-nums">{item.percent}%</span>
                                        </div>
                                        <div className="w-full bg-slate-100 dark:bg-slate-800 h-1 rounded-full mt-1.5 overflow-hidden">
                                            <div className={`h-full rounded-full transition-all ${meta.barBg}`} style={{ width: `${item.percent}%` }} />
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* ── 4. EXPANDABLE AGENDA DRAWER (toggled from Header button) ── */}
                    {isAgendaExpanded && (
                        <div className="mb-4 p-3.5 rounded-2xl bg-white dark:bg-[#1A2633] border border-slate-200 dark:border-slate-800 shadow-sm animate-in slide-in-from-top-2 duration-200">
                            <div className="flex items-center justify-between mb-2.5">
                                <span className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                                    <CalendarDays size={14} className="text-primary" aria-hidden="true" />
                                    Today's Follow-Up Agenda ({agendaItems.length})
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setIsAgendaExpanded(false)}
                                    className="text-xs font-bold text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 inline-flex items-center gap-1"
                                >
                                    Hide <ChevronUp size={14} />
                                </button>
                            </div>
                            {agendaItems.length === 0 ? (
                                <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700">
                                    <div className="h-8 w-8 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center">
                                        <Sparkles size={14} className="text-emerald-500" />
                                    </div>
                                    <div>
                                        <p className="text-sm font-bold text-slate-700 dark:text-slate-300">All caught up!</p>
                                        <p className="text-xs text-slate-400">No pending follow-ups for today.</p>
                                    </div>
                                </div>
                            ) : (
                                <div className="flex gap-3 overflow-x-auto pb-1 scrollbar-hide">
                                    {agendaItems.map(task => {
                                        const scheduledDate = new Date(task.scheduledAt);
                                        const isOverdue = scheduledDate.getTime() < new Date().getTime();
                                        const isToday = scheduledDate.toDateString() === new Date().toDateString();
                                        const priorityConfig: Record<string, { bar: string; badge: string }> = {
                                            'High':   { bar: 'bg-red-500',    badge: 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-400' },
                                            'Medium': { bar: 'bg-amber-400',  badge: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400' },
                                            'Low':    { bar: 'bg-emerald-400',badge: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400' },
                                        };
                                        const pc = priorityConfig[task.priority || 'Medium'];
                                    return (
                                            <div
                                                key={task.id}
                                                className={`shrink-0 w-56 bg-slate-50/70 dark:bg-slate-900/60 rounded-xl border shadow-xs overflow-hidden flex flex-col hover:shadow-md transition-all cursor-pointer ${
                                                    isOverdue ? 'border-red-300 dark:border-red-800' : 'border-slate-200 dark:border-slate-700'
                                                }`}
                                                onClick={() => {
                                                    const targetLead = leads.find(l => l.id === task.leadId);
                                                    if (targetLead) {
                                                        setSelectedLeadId(task.leadId);
                                                        setIsAgendaExpanded(false);
                                                    } else {
                                                        toast.error("Lead not found or has been deleted.");
                                                    }
                                                }}
                                            >
                                                <div className={`h-1 w-full ${pc.bar}`} />
                                                <div className="p-3 flex flex-col gap-1.5 flex-1">
                                                    <div className="flex items-center justify-between">
                                                        <span className={`text-[9px] font-black px-1.5 py-0.5 rounded uppercase tracking-wide ${pc.badge}`}>
                                                            {task.priority || 'Medium'}
                                                        </span>
                                                        {isOverdue && (
                                                            <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-red-100 text-red-700">OVERDUE</span>
                                                        )}
                                                    </div>
                                                    <p className="text-xs font-black text-slate-900 dark:text-white truncate flex items-center gap-1">
                                                        {task.leadName} <ArrowRight size={11} className="text-slate-400 shrink-0" />
                                                    </p>
                                                    <p className="text-[10px] text-slate-500 line-clamp-2 leading-relaxed">{task.description || "No detailed notes provided."}</p>
                                                    <div className="flex items-center justify-between mt-auto pt-1.5 border-t border-slate-200/70 dark:border-slate-700/60">
                                                        <div className={`flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider ${
                                                            isOverdue ? 'text-red-500' : 'text-slate-400'
                                                        }`}>
                                                            <Clock size={10} />
                                                            <span>{isToday ? 'Today' : scheduledDate.toLocaleDateString([], { month: 'short', day: 'numeric' })} · {scheduledDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                                        </div>
                                                        <div className="flex items-center gap-1">
                                                            <button
                                                                type="button"
                                                                onClick={async (e) => {
                                                                    e.stopPropagation();
                                                                    const ok = await confirmAction({
                                                                        title: 'Complete Follow-Up',
                                                                        message: `Mark follow-up for ${task.leadName || 'Unknown'} as Done?`,
                                                                        confirmLabel: 'Mark Done',
                                                                        tone: 'primary',
                                                                    });
                                                                    if (ok) {
                                                                        try {
                                                                            await updateFollowUp(task.id, {
                                                                                status: 'Done',
                                                                                completedAt: new Date().toISOString()
                                                                            });
                                                                            await addLeadLog(task.leadId, {
                                                                                id: `lg-fu-done-${Date.now()}`,
                                                                                type: 'Activity',
                                                                                content: `Follow-up marked as Completed: ${task.description || 'No details'}`,
                                                                                timestamp: new Date().toISOString()
                                                                            });
                                                                            toast.success("Follow-up marked as completed");
                                                                        } catch (err) {
                                                                            console.error(err);
                                                                            toast.error("Failed to complete follow-up");
                                                                        }
                                                                    }
                                                                }}
                                                                className="p-1 rounded hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                                                                title="Mark as Done"
                                                            >
                                                                <CheckCircle2 size={12} />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={async (e) => {
                                                                    e.stopPropagation();
                                                                    const ok = await confirmAction({
                                                                        title: 'Cancel Follow-Up',
                                                                        message: `Cancel follow-up for ${task.leadName || 'Unknown'}?`,
                                                                        confirmLabel: 'Cancel Follow-Up',
                                                                        tone: 'danger',
                                                                    });
                                                                    if (ok) {
                                                                        try {
                                                                            await updateFollowUp(task.id, { status: 'Cancelled' });
                                                                            await addLeadLog(task.leadId, {
                                                                                id: `lg-fu-cancel-${Date.now()}`,
                                                                                type: 'Activity',
                                                                                content: `Follow-up Cancelled: ${task.description || 'No details'}`,
                                                                                timestamp: new Date().toISOString()
                                                                            });
                                                                            toast.success("Follow-up cancelled");
                                                                        } catch (err) {
                                                                            console.error(err);
                                                                            toast.error("Failed to cancel follow-up");
                                                                        }
                                                                    }
                                                                }}
                                                                className="p-1 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                                                                title="Cancel Follow-up"
                                                            >
                                                                <X size={12} />
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    {/* ── 5. SEARCH, MULTI-FACET FILTERS & VIEW MODE TOOLBAR ── */}
                    <div className="mb-4 bg-white dark:bg-[#1A2633] p-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-2.5">
                        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
                            <div className="relative flex-1">
                                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 h-4 w-4 pointer-events-none" aria-hidden="true" />
                                <input
                                    type="text"
                                    name="lead_search_query"
                                    id="lead_search_query"
                                    autoComplete="off"
                                    autoCorrect="off"
                                    autoCapitalize="off"
                                    spellCheck={false}
                                    placeholder="Search name, LD-#, phone/WhatsApp, destination, staff..."
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    className="w-full pl-10 pr-9 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary transition-all text-slate-900 dark:text-white placeholder:text-slate-400 text-xs sm:text-sm"
                                />
                                {search && (
                                    <button
                                        type="button"
                                        onClick={() => setSearch('')}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors p-1"
                                        title="Clear search"
                                        aria-label="Clear search"
                                    >
                                        <X className="h-4 w-4" />
                                    </button>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <BrandSelect
                                    value={ownerFilter}
                                    onChange={(e) => setOwnerFilter(e.target.value as LeadOwnerFilter)}
                                    aria-label="Filter by lead owner"
                                    className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none"
                                >
                                    <option value="all">All Owners</option>
                                    {myId && <option value="mine">My Leads</option>}
                                    <option value="unassigned">Unassigned Only</option>
                                    {staff.map(s => (
                                        <option key={s.id} value={`staff:${s.id}`}>
                                            {s.name}
                                        </option>
                                    ))}
                                </BrandSelect>

                                <BrandSelect
                                    value={sourceFilter}
                                    onChange={(e) => setSourceFilter(e.target.value)}
                                    aria-label="Filter by lead source"
                                    className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none"
                                >
                                    <option value="all">All Sources</option>
                                    {availableSources.map(src => (
                                        <option key={src} value={src}>{src}</option>
                                    ))}
                                </BrandSelect>

                                <BrandSelect
                                    value={urgencyFilter}
                                    onChange={(e) => setUrgencyFilter(e.target.value as LeadUrgencyFilter)}
                                    aria-label="Filter by urgency"
                                    className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none"
                                >
                                    <option value="all">All Priorities</option>
                                    <option value="overdue">Overdue Follow-ups</option>
                                    <option value="today">Due Today</option>
                                    <option value="high_value">High Value (₹50k+)</option>
                                    <option value="no_followup">No Task Scheduled</option>
                                </BrandSelect>

                                {/* View Mode Toggle: List vs Kanban Board */}
                                <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700" role="group" aria-label="View mode">
                                    <button
                                        type="button"
                                        onClick={() => setViewMode('list')}
                                        aria-pressed={viewMode === 'list'}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                            viewMode === 'list'
                                                ? 'bg-white dark:bg-[#1A2633] text-primary shadow-xs'
                                                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                                        }`}
                                    >
                                        <LayoutList size={14} aria-hidden="true" />
                                        <span>List</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setViewMode('board')}
                                        aria-pressed={viewMode === 'board'}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                            viewMode === 'board'
                                                ? 'bg-white dark:bg-[#1A2633] text-primary shadow-xs'
                                                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                                        }`}
                                    >
                                        <Columns size={14} aria-hidden="true" />
                                        <span>Board</span>
                                    </button>
                                </div>
                            </div>
                        </div>

                        {activeFiltersCount > 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-slate-400 font-semibold">Active filters ({activeFiltersCount}):</span>
                                    {activeTab !== 'All' && (
                                        <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary font-bold">Stage: {activeTab}</span>
                                    )}
                                    {ownerFilter !== 'all' && (
                                        <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold">
                                            Owner: {ownerFilter === 'mine' ? 'My Leads' : ownerFilter === 'unassigned' ? 'Unassigned' : (staff.find(s => `staff:${s.id}` === ownerFilter)?.name || ownerFilter)}
                                        </span>
                                    )}
                                    {sourceFilter !== 'all' && (
                                        <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold">
                                            Source: {sourceFilter}
                                        </span>
                                    )}
                                    {urgencyFilter !== 'all' && (
                                        <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 font-bold">
                                            Filter: {urgencyFilter.replace('_', ' ')}
                                        </span>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={handleResetFilters}
                                    className="inline-flex items-center gap-1 font-bold text-primary hover:underline"
                                >
                                    <RotateCcw size={12} aria-hidden="true" />
                                    Reset all
                                </button>
                            </div>
                        )}
                    </div>

                    {/* ── 6. LEADS WORKSPACE (LIST TABLE OR KANBAN BOARD) ── */}
                    {isLoading && scopedLeads.length === 0 ? (
                        <div className="bg-white dark:bg-[#1A2633] border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-sm text-slate-500">
                            Loading leads pipeline...
                        </div>
                    ) : filteredLeads.length === 0 ? (
                        <div className="bg-white dark:bg-[#1A2633] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
                            <div className="h-12 w-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto mb-3">
                                <Search size={22} />
                            </div>
                            <h3 className="text-base font-black text-slate-900 dark:text-white">
                                {activeFiltersCount > 0 ? 'No leads match your current filters' : 'No inquiries yet'}
                            </h3>
                            <p className="text-xs sm:text-sm text-slate-500 mt-1 max-w-md mx-auto">
                                {activeFiltersCount > 0
                                    ? 'Try clearing one or more filters, or broaden your search query.'
                                    : 'Add your first inquiry or import leads from CSV/Excel to start tracking.'}
                            </p>
                            <div className="mt-4 flex items-center justify-center gap-2.5">
                                {activeFiltersCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={handleResetFilters}
                                        className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                                    >
                                        <RotateCcw size={13} /> Reset Filters
                                    </button>
                                )}
                                {hasPermission('leads', 'manage') && (
                                    <button
                                        type="button"
                                        onClick={openAddModal}
                                        className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-md"
                                    >
                                        <Plus size={14} /> Add Lead
                                    </button>
                                )}
                            </div>
                        </div>
                    ) : viewMode === 'list' ? (
                        <LeadsTable
                            paginatedLeads={paginatedLeads}
                            allFilteredCount={sortedLeads.length}
                            selectedLeadIds={selectedLeadIds}
                            activeLeadId={selectedLeadId}
                            staff={staff}
                            packages={packages}
                            sortField={sortField}
                            sortOrder={sortOrder}
                            canManage={hasPermission('leads', 'manage')}
                            onSort={handleSort}
                            onSelectLead={setSelectedLeadId}
                            onToggleSelectRow={handleToggleSelectRow}
                            onToggleSelectPage={handleToggleSelectPage}
                            onSelectAllFiltered={handleSelectAllFiltered}
                            onClearSelection={() => setSelectedLeadIds([])}
                            onStageChange={(lead, nextStage) => handleStageChange(lead, nextStage)}
                            getNextFollowUp={getNextFollowUp}
                            isLeadLocked={isLeadLockedFn}
                            paginationProps={paginationProps}
                        />
                    ) : (
                        <LeadsKanbanBoard
                            leads={sortedLeads}
                            staff={staff}
                            activeLeadId={selectedLeadId}
                            canManage={hasPermission('leads', 'manage')}
                            onSelectLead={setSelectedLeadId}
                            onStageChange={(lead, nextStage) => handleStageChange(lead, nextStage)}
                            getNextFollowUp={getNextFollowUp}
                            isLeadLocked={isLeadLockedFn}
                        />
                    )}
                </div>
            </div>

            {/* ── FLOATING MULTI-SELECT BULK ACTIONS BAR ── */}
            {selectedLeadIds.length > 0 && (
                <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] bg-slate-900 text-white dark:bg-slate-800 border border-slate-700 rounded-2xl px-4 sm:px-6 py-3 shadow-2xl flex flex-wrap items-center gap-2.5 sm:gap-3 animate-in slide-in-from-bottom-4 backdrop-blur-md max-w-[95vw]">
                    <div className="flex items-center gap-2">
                        <span className="h-6 w-6 rounded-full bg-primary text-white text-xs font-black flex items-center justify-center tabular-nums">
                            {selectedLeadIds.length}
                        </span>
                        <span className="text-xs font-bold">Selected</span>
                    </div>
                    <div className="h-4 w-px bg-slate-700" />

                    {/* Bulk Assign Staff Dropdown */}
                    <BrandSelect
                        tone="dark"
                        value=""
                        onChange={e => {
                            if (e.target.value) {
                                handleBulkAssign(e.target.value);
                            }
                        }}
                        className="bg-slate-800 dark:bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-200 outline-none cursor-pointer hover:border-slate-500 transition-colors"
                    >
                        <option value="">Assign Staff...</option>
                        {staff.map(s => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                    </BrandSelect>

                    {/* Bulk Stage Change Dropdown */}
                    <BrandSelect
                        tone="dark"
                        value=""
                        onChange={e => {
                            if (e.target.value) {
                                handleBulkStatusChange(e.target.value);
                            }
                        }}
                        className="bg-slate-800 dark:bg-slate-900 border border-slate-700 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-200 outline-none cursor-pointer hover:border-slate-500 transition-colors"
                    >
                        <option value="">Set Stage...</option>
                        {['New', 'Warm', 'Hot', 'Offer Sent', 'Cold'].map(s => (
                            <option key={s} value={s}>{s}</option>
                        ))}
                    </BrandSelect>

                    {/* Bulk Export Button */}
                    <button
                        type="button"
                        onClick={handleBulkExport}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors"
                    >
                        <span className="material-symbols-outlined text-[16px]">download</span>
                        Export
                    </button>

                    {/* Bulk Delete Button */}
                    {hasPermission('leads', 'manage') && canAccess('leads', 'delete_lead') && (
                        <button
                            type="button"
                            onClick={handleBulkDelete}
                            className="px-3 py-1.5 rounded-xl bg-red-600/90 hover:bg-red-600 border border-red-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
                        >
                            <Trash2 size={14} aria-hidden="true" />
                            Delete
                        </button>
                    )}

                    {/* Clear Selection */}
                    <button
                        type="button"
                        onClick={() => setSelectedLeadIds([])}
                        className="p-1 text-slate-400 hover:text-white rounded-lg transition-colors ml-1"
                        title="Clear Selection"
                        aria-label="Clear Selection"
                    >
                        <X size={16} />
                    </button>
                </div>
            )}

            {/* CENTERED LEAD DETAIL POPUP */}
            <LeadDetailDrawer
                selectedLead={selectedLead || null}
                linkedBooking={linkedBooking || null}
                isLeadLockedToBooking={isLeadLockedToBooking}
                packages={packages}
                staff={staff}
                transfers={transfers}
                currentUser={currentUser}
                leadLoyalty={selectedLeadLoyalty}
                leadChecklist={leadChecklist}
                completedLeadCount={completedLeadCount}
                leadChecklistProgress={leadChecklistProgress}
                playbookKeys={playbookKeys}
                canManage={hasPermission('leads', 'manage')}
                canDeleteLead={hasPermission('leads', 'manage') && canAccess('leads', 'delete_lead')}
                canConvertLeadToBooking={canConvertLeadToBooking}
                isConverting={isConverting}
                hasPrevLead={Boolean(prevLeadId)}
                hasNextLead={Boolean(nextLeadId)}
                currentPositionLabel={currentPositionLabel}
                onSelectPrevLead={() => prevLeadId && setSelectedLeadId(prevLeadId)}
                onSelectNextLead={() => nextLeadId && setSelectedLeadId(nextLeadId)}
                onClose={() => setSelectedLeadId(null)}
                onOpenEmailModal={(lead) => setEmailModalLead(lead)}
                onOpenEditModal={openEditModal}
                onDeleteLead={handleDeleteLead}
                onOpenTransferModal={() => setIsTransferModalOpen(true)}
                onStageChange={(lead, nextStage) => handleStageChange(lead, nextStage)}
                onConvertToBooking={() => handleConvertToBooking()}
                onCreateQuotation={handleCreateQuotation}
                onBuildItinerary={(leadId) => navigate(`/admin/itinerary-builder?leadId=${leadId}`)}
                noteContent={noteContent}
                setNoteContent={setNoteContent}
                isDictating={isDictating}
                micStream={leadMic.stream}
                onToggleVoiceDictation={toggleVoiceDictation}
                isReminderSet={isReminderSet}
                setIsReminderSet={setIsReminderSet}
                followUpType={followUpType}
                setFollowUpType={setFollowUpType}
                reminderDate={reminderDate}
                setReminderDate={setReminderDate}
                followUpPriority={followUpPriority}
                setFollowUpPriority={setFollowUpPriority}
                onSaveLog={handleSaveLog}
                editingLogId={editingLogId}
                setEditingLogId={setEditingLogId}
                editLogContent={editLogContent}
                setEditLogContent={setEditLogContent}
                onUpdateLog={handleUpdateLog}
                onDeleteLog={handleDeleteLog}
                leadModalTab={leadModalTab}
                setLeadModalTab={setLeadModalTab}
                taskFilter={taskFilter}
                setTaskFilter={setTaskFilter}
                showOnlyMine={showOnlyMine}
                setShowOnlyMine={setShowOnlyMine}
                selectedPredefinedPlaybookStatus={selectedPredefinedPlaybookStatus}
                setSelectedPredefinedPlaybookStatus={setSelectedPredefinedPlaybookStatus}
                showPlaybookConfirm={showPlaybookConfirm}
                setShowPlaybookConfirm={setShowPlaybookConfirm}
                onGeneratePlaybook={handleGeneratePlaybook}
                onConfirmGeneratePlaybook={confirmGeneratePlaybook}
                completionNoteTask={completionNoteTask}
                setCompletionNoteTask={setCompletionNoteTask}
                completionNoteText={completionNoteText}
                setCompletionNoteText={setCompletionNoteText}
                onConfirmCompletion={handleConfirmCompletion}
                editingTaskId={editingTaskId}
                setEditingTaskId={setEditingTaskId}
                editingTaskTitle={editingTaskTitle}
                setEditingTaskTitle={setEditingTaskTitle}
                reassigningTaskId={reassigningTaskId}
                setReassigningTaskId={setReassigningTaskId}
                onToggleTask={handleToggleTask}
                onSaveTaskEdit={handleSaveTaskEdit}
                onDeleteTask={handleDeleteLeadTask}
                onReassignTask={handleReassignTask}
                onMarkAllComplete={handleMarkAllComplete}
                onClearCompleted={handleClearCompleted}
                showManualTaskForm={showManualTaskForm}
                setShowManualTaskForm={setShowManualTaskForm}
                manualTaskTitle={manualTaskTitle}
                setManualTaskTitle={setManualTaskTitle}
                manualTaskDueDate={manualTaskDueDate}
                setManualTaskDueDate={setManualTaskDueDate}
                manualTaskPriority={manualTaskPriority}
                setManualTaskPriority={setManualTaskPriority}
                manualTaskAssignee={manualTaskAssignee}
                setManualTaskAssignee={setManualTaskAssignee}
                onAddManualTask={handleAddManualTask}
                chatInput={chatInput}
                setChatInput={setChatInput}
                onSendStaffMessage={handleSendStaffMessage}
                hasActiveChildModal={hasActiveLeadSubOverlay}
                overlayChildren={selectedLead ? (
                    <>
                        {leadFormModalNode}
                        {transferModalNode}
                        {emailModalNode}
                    </>
                ) : null}
            />

            {/* Modals area (rendered at root only when Lead popup is closed) */}
            {!selectedLead && leadFormModalNode}

            <AddLeadTypeDialog
                isOpen={isAddTypeDialogOpen}
                initialStep={addTypeInitialStep}
                cachedCustomers={customers}
                onClose={() => setIsAddTypeDialogOpen(false)}
                onSelectNewLead={openNewLeadForm}
                onSelectReturningCustomer={handleSelectReturningCustomer}
            />

            <StageFollowUpDialog
                isOpen={Boolean(stagePromptState)}
                lead={stagePromptState?.lead || null}
                newStatus={stagePromptState?.newStatus || ''}
                onClose={() => setStagePromptState(null)}
                onSchedule={handleScheduleStageFollowUp}
            />

            {/* Import Modal */}
            <DataImportModal<Partial<Lead>>
                isOpen={isImportModalOpen}
                onClose={() => setIsImportModalOpen(false)}
                entityName="Leads"
                columns={[
                    { header: 'Full Name', key: 'name', required: true },
                    { header: 'Email', key: 'email', required: false },
                    { header: 'Phone', key: 'phone', required: false },
                    { header: 'Destination', key: 'destination', required: true },
                    { header: 'Budget', key: 'budget', required: false },
                ]}
                onImport={(data) => {
                    data.forEach((d, index) => {
                        addLead({
                            id: `IMP-LD-${Date.now()}-${index}`,
                            name: d.name || 'Unknown',
                            email: d.email || '',
                            phone: d.phone || '',
                            destination: d.destination || 'Unknown',
                            budget: String(d.budget || ''),
                            potentialValue: Number(d.budget) || 0,
                            status: 'New',
                            type: 'Custom Package',
                            travelers: '2 Adults',
                            source: 'Bulk Import',
                            addedOn: new Date().toISOString(),
                            priority: 'Medium',
                            logs: [],
                            avatarColor: 'bg-slate-100 text-slate-600'
                        });
                    });
                    setIsImportModalOpen(false);
                    toast.success(`${data.length} leads imported successfully!`);
                }}
            />

            {!selectedLead && transferModalNode}
            {!selectedLead && emailModalNode}
        </div>
    );
};


