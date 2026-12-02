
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
    ChevronDown, ChevronUp, Lock, AlertCircle, Mic, UserCheck, Copy, Crown, Ticket, ClipboardPaste
} from 'lucide-react';
import { TravelerSelector } from '../../components/ui/TravelerSelector';
import { StaffMultiSelect } from '../../components/admin/StaffMultiSelect';
import { EntityAuditTimeline } from '../../components/admin/EntityAuditTimeline';
import { formatPrice, formatPriceCompact } from '../../utils/packageUtils';
import { exportToExcel, ExportColumn } from '../../src/lib/exportUtils';
import { DataImportModal, ColumnMapping } from '../../src/components/admin/DataImportModal';
import { SendEmailModal } from '../../components/admin/SendEmailModal';
import BrandSelect from '../../components/ui/BrandSelect';
import BrandDatePicker from '../../components/ui/BrandDatePicker';
import { normalisePhone, normalisePhoneLast10, phonesMatch } from '../../utils/phoneUtils';
import { parsePaxString, formatPaxString } from '../../utils/paxUtils';
import { parseWhatsAppInquiry } from '../../utils/whatsappLeadParser';
import { getCustomerLoyaltySummary, matchCustomerForLead } from '../../utils/customerHistoryUtils';
import { todayDateStr } from '../../utils/tourReadiness';
import { BorderBeam } from 'border-beam';
import { VoiceBeam, useMicrophone } from 'voice-glow';
import { TripFormShareButton } from '../../components/admin/TripFormShareButton';
import { confirmAction } from '../../components/ui/ConfirmDialog';
import { TripDetailsRequirementsCard } from '../../components/admin/TripDetailsRequirementsCard';
import { AddLeadTypeDialog } from '../../components/admin/AddLeadTypeDialog';
import { StageFollowUpDialog } from '../../components/admin/StageFollowUpDialog';
// import { BulkImportLeadsModal } from '../../components/admin/BulkImportLeadsModal'; // Commented out unused

// Status Badge Component
const StatusBadge = ({ status }: { status: string }) => {
    const styles: Record<string, string> = {
        'New': 'bg-blue-100 text-blue-700',
        'Warm': 'bg-amber-100 text-amber-700',
        'Hot': 'bg-red-100 text-red-700',
        'Offer Sent': 'bg-purple-100 text-purple-700',
        'Converted': 'bg-emerald-100 text-emerald-700',
        'Cold': 'bg-slate-100 text-slate-600'
    };
    return (
        <span className={`px-3 py-1 rounded-full text-xs font-bold ${styles[status] || styles['New']}`}>
            {status}
        </span>
    );
};

export const Leads: React.FC = () => {
    const {
        addFollowUp, followUps, customers, tasks, updateTask, addTask, deleteTask, updateFollowUp,
        customerMemberships, coupons, membershipPlans, masterLocations, packages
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
    const [activeTab, setActiveTab] = useState<'All' | 'New' | 'Warm' | 'Hot' | 'Offer Sent' | 'Converted' | 'Cold'>('All');
    const [isImportModalOpen, setIsImportModalOpen] = useState(false);
    const [isAgendaExpanded, setIsAgendaExpanded] = useState(false);
    const [emailModalLead, setEmailModalLead] = useState<Lead | null>(null);
    const [isConverting, setIsConverting] = useState(false);

    // WhatsApp Paste Auto-Fill & Stage Follow-Up Prompt State
    const [isPasteBoxOpen, setIsPasteBoxOpen] = useState(false);
    const [pasteInquiryText, setPasteInquiryText] = useState('');
    const [autoFilledFields, setAutoFilledFields] = useState<string[]>([]);
    const [stagePromptState, setStagePromptState] = useState<{ lead: Lead; newStatus: string } | null>(null);

    const location = useLocation();
    useEffect(() => {
        const searchParams = new URLSearchParams(location.search);
        const filterParam = searchParams.get('filter');
        if (filterParam === 'overdue') {
            setIsAgendaExpanded(true);
        }
        const searchParam = searchParams.get('search');
        if (searchParam) {
            setSearch(searchParam);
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
                customerId:                   customer.id,
                isReturningCustomer:          true,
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
                // Meta
                source:                       'Existing Customer',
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

    const handleApplyWhatsAppPaste = useCallback((textToParse?: string) => {
        const raw = textToParse !== undefined ? textToParse : pasteInquiryText;
        if (!raw.trim()) {
            toast.error('Paste a WhatsApp or inquiry message first.');
            return;
        }
        const parsed = parseWhatsAppInquiry(raw, knownDestinations);
        if (parsed.filledFields.length === 0) {
            toast.info('Could not recognize standard phone, dates, or destination patterns. You can still type them below.');
            return;
        }

        setLeadForm(prev => {
            const isLinkedCustomer = Boolean(prev.customerId);
            const nextPhone = !isLinkedCustomer && parsed.phone ? parsed.phone : prev.phone;
            const nextWhatsapp = !isLinkedCustomer && parsed.phone && (prev.isWhatsappSame ?? true)
                ? parsed.phone
                : prev.whatsapp;
            return {
                ...prev,
                ...(!isLinkedCustomer && parsed.name ? { name: parsed.name } : {}),
                ...(!isLinkedCustomer && parsed.email ? { email: parsed.email } : {}),
                ...(nextPhone ? { phone: nextPhone, whatsapp: nextWhatsapp } : {}),
                ...(parsed.destination ? { destination: parsed.destination } : {}),
                ...(!isLinkedCustomer && parsed.location ? { location: parsed.location } : {}),
                ...(parsed.travelers ? {
                    travelers: parsed.travelers,
                    paxAdult: parsed.paxAdult ?? prev.paxAdult,
                    paxChild: parsed.paxChild ?? prev.paxChild,
                    paxInfant: parsed.paxInfant ?? prev.paxInfant,
                } : {}),
                ...(parsed.startDate ? { startDate: parsed.startDate } : {}),
                ...(parsed.endDate ? { endDate: parsed.endDate } : {}),
                ...(parsed.budget ? { budget: parsed.budget } : {}),
                ...(parsed.potentialValue ? { potentialValue: parsed.potentialValue } : {}),
                ...(parsed.preferences && !prev.preferences ? { preferences: parsed.preferences } : {}),
                source: (!prev.source || prev.source === 'Manual Entry') ? 'WhatsApp' : prev.source,
            };
        });

        if (parsed.phone || parsed.email) {
            setIsPhoneFieldTouched(true);
        }
        setAutoFilledFields(parsed.filledFields);
        toast.success(`Auto-filled ${parsed.filledFields.join(', ')}!`);
    }, [pasteInquiryText, knownDestinations]);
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

    const [leadModalTab, setLeadModalTab] = useState<'info' | 'tripForm' | 'tasks' | 'chat'>('info');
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

    // New Sorting & Multi-select UI State
    const [sortField, setSortField] = useState<'name' | 'destination' | 'potentialValue' | 'addedOn' | 'nextFollowUp'>('addedOn');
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

    // Advanced Filter & Sort Leads
    const sortedLeads = useMemo(() => {
        const result = leads.filter(l => {
            const matchesSearchAndTab = (
                l.name.toLowerCase().includes(search.toLowerCase()) ||
                l.destination.toLowerCase().includes(search.toLowerCase()) ||
                (l.email && l.email.toLowerCase().includes(search.toLowerCase())) ||
                (l.leadNumber && String(l.leadNumber).includes(search))
            ) && (activeTab === 'All' || l.status === activeTab);

            if (!matchesSearchAndTab) return false;

            // Scope & Assignment Filtering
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
            } else if (effectiveScope === 'assigned') {
                const isLeadAssigned = String(l.assignedTo || '') === myId || (l.assignedStaffIds && l.assignedStaffIds.map(String).includes(myId));
                const isBookingAssigned = String(bookingAssigned || '') === myId || bookingStaffList.includes(myId);

                return isLeadAssigned || isBookingAssigned;
            }

            return true;
        });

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
    }, [leads, search, activeTab, sortField, sortOrder, followUps, effectiveScope, myId, staff, currentUser, getLinkedBooking]);

    const handleSort = (field: 'name' | 'destination' | 'potentialValue' | 'addedOn' | 'nextFollowUp') => {
        if (sortField === field) {
            setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
        } else {
            setSortField(field);
            setSortOrder('asc');
        }
    };

    // Multi-select handlers
    const handleToggleSelectAll = () => {
        if (selectedLeadIds.length === sortedLeads.length && sortedLeads.length > 0) {
            setSelectedLeadIds([]);
        } else {
            setSelectedLeadIds(sortedLeads.map(l => l.id));
        }
    };

    const handleToggleSelectRow = (leadId: string, e: React.MouseEvent) => {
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

    // Enhanced Stats & Pipeline Calculations
    const nowTime = new Date();
    const startOfTodayTime = new Date(nowTime.getFullYear(), nowTime.getMonth(), nowTime.getDate()).getTime();
    
    const tasksDueTodayCount = followUps.filter(f => {
        if (f.status !== 'Pending' || !f.scheduledAt) return false;
        return new Date(f.scheduledAt).getTime() <= nowTime.getTime();
    }).length;

    const overdueTasksCount = followUps.filter(f => {
        if (f.status !== 'Pending' || !f.scheduledAt) return false;
        return new Date(f.scheduledAt).getTime() < startOfTodayTime;
    }).length;

    const activeLeads = leads.filter(l => l.status !== 'Converted' && l.status !== 'Cold');
    const activePipelineValue = activeLeads.reduce((acc, l) => acc + (l.potentialValue || 0), 0);
    const highValueActiveCount = activeLeads.filter(l => (l.potentialValue || 0) >= 50000).length;
    
    const convertedLeadsCount = leads.filter(l => l.status === 'Converted').length;
    const conversionRate = leads.length > 0 ? Math.round((convertedLeadsCount / leads.length) * 100) : 0;
    
    const unassignedCount = activeLeads.filter(l => !l.assignedTo).length;
    const coldLeadsCount = leads.filter(l => l.status === 'Cold').length;

    // Stage Funnel Summary
    const stageSummary = useMemo(() => {
        const stages = ['New', 'Warm', 'Hot', 'Offer Sent', 'Converted', 'Cold'] as const;
        return stages.map(s => {
            const stageLeads = leads.filter(l => l.status === s);
            const stageVal = stageLeads.reduce((acc, l) => acc + (l.potentialValue || 0), 0);
            const pct = leads.length > 0 ? Math.round((stageLeads.length / leads.length) * 100) : 0;
            return { stage: s, count: stageLeads.length, value: stageVal, percent: pct };
        });
    }, [leads]);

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
        setModalMode('add');
        const myStaffId = resolveDefaultStaffId();
        setIsPhoneFieldTouched(false);
        setIsPasteBoxOpen(false);
        setPasteInquiryText('');
        setAutoFilledFields([]);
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

    return (
        <div className="flex h-full admin-page-bg">

            {/* MAIN CONTENT AREA */}
            <div className={`flex-1 flex flex-col min-w-0 transition-all duration-300 ${selectedLeadId ? 'hidden lg:flex' : ''}`}>

                {/* Header Section */}
                <div className="px-3 sm:px-6 lg:px-8 py-4 sm:py-6 max-w-[1600px] mx-auto w-full">
                    <h1 className="text-3xl font-black text-slate-900 dark:text-white tracking-tight mb-1"><span className="font-display text-4xl">Lead Tracking</span></h1>
                    <p className="text-slate-500 mb-8">
                        You have <span className="text-primary font-bold">{tasksDueTodayCount}</span> follow-up(s) due today.
                    </p>

                    {/* Smart Suggestions for Leads */}
                    {(() => {
                        const unassigned = leads.filter(l => !l.assignedTo && l.status !== 'Converted' && l.status !== 'Cold');
                        const coldLeads = leads.filter(l => l.status === 'Cold');
                        const highBudgetNoAction = leads.filter(l =>
                            (l.potentialValue || 0) >= 50000 &&
                            l.status !== 'Converted' && l.status !== 'Cold' &&
                            followUps.filter(f => f.leadId === l.id && f.status === 'Pending').length === 0
                        );
                        if (unassigned.length === 0 && coldLeads.length < 3 && highBudgetNoAction.length === 0) return null;
                        return (
                            <div className="mb-6 space-y-2">
                                {unassigned.length > 0 && (
                                    <div className="flex items-center gap-3 px-4 py-3 bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800/30 rounded-xl text-sm">
                                        <span className="material-symbols-outlined text-amber-600 text-[20px]">person_off</span>
                                        <p className="font-bold text-amber-800 dark:text-amber-300">{unassigned.length} lead{unassigned.length > 1 ? 's' : ''} not assigned to any staff — assign them to prevent going cold.</p>
                                    </div>
                                )}
                                {coldLeads.length >= 3 && (
                                    <div className="flex items-center gap-3 px-4 py-3 bg-indigo-50 dark:bg-indigo-900/10 border border-indigo-200 dark:border-indigo-800/30 rounded-xl text-sm">
                                        <span className="material-symbols-outlined text-indigo-600 text-[20px]">ac_unit</span>
                                        <p className="font-bold text-indigo-800 dark:text-indigo-300">{coldLeads.length} cold leads — consider re-engaging with a seasonal offer.</p>
                                    </div>
                                )}
                                {highBudgetNoAction.length > 0 && (
                                    <div className="flex items-center gap-3 px-4 py-3 bg-purple-50 dark:bg-purple-900/10 border border-purple-200 dark:border-purple-800/30 rounded-xl text-sm">
                                        <span className="material-symbols-outlined text-purple-600 text-[20px]">diamond</span>
                                        <p className="font-bold text-purple-800 dark:text-purple-300">{highBudgetNoAction.length} high-value lead{highBudgetNoAction.length > 1 ? 's' : ''} (₹50k+) with no follow-up scheduled.</p>
                                    </div>
                                )}
                            </div>
                        );
                    })()}

                    {/* Rich KPI Stats Cards */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8 stagger-cards">
                        <div className="bg-white dark:bg-[#1A2633] p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm relative overflow-hidden group">
                            <div className="flex justify-between items-start mb-2">
                                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Active Pipeline</p>
                                <div className="h-8 w-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 flex items-center justify-center">
                                    <span className="material-symbols-outlined text-[18px]">payments</span>
                                </div>
                            </div>
                            <div className="flex items-baseline justify-between">
                                <span className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">{formatPriceCompact(activePipelineValue)}</span>
                                {highValueActiveCount > 0 && (
                                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 border border-purple-200/50">
                                        💎 {highValueActiveCount} High-Val
                                    </span>
                                )}
                            </div>
                            <p className="text-[11px] text-slate-400 mt-1 font-medium">{activeLeads.length} active opportunities</p>
                        </div>

                        <div className="bg-white dark:bg-[#1A2633] p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm relative overflow-hidden group">
                            <div className="flex justify-between items-start mb-2">
                                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Lead Conversion</p>
                                <div className="h-8 w-8 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center">
                                    <span className="material-symbols-outlined text-[18px]">trending_up</span>
                                </div>
                            </div>
                            <div className="flex items-baseline justify-between">
                                <span className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">{conversionRate}%</span>
                                <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300">
                                    {convertedLeadsCount} Converted
                                </span>
                            </div>
                            <p className="text-[11px] text-slate-400 mt-1 font-medium">Out of {leads.length} total inquiries</p>
                        </div>

                        <div className="bg-white dark:bg-[#1A2633] p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm relative overflow-hidden group">
                            <div className="flex justify-between items-start mb-2">
                                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Follow-up Tasks</p>
                                <div className="h-8 w-8 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 flex items-center justify-center">
                                    <Clock size={18} />
                                </div>
                            </div>
                            <div className="flex items-baseline justify-between">
                                <span className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">{tasksDueTodayCount}</span>
                                {overdueTasksCount > 0 && (
                                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 animate-pulse">
                                        ⚠️ {overdueTasksCount} Overdue
                                    </span>
                                )}
                            </div>
                            <p className="text-[11px] text-slate-400 mt-1 font-medium">Pending action for today</p>
                        </div>

                        <div className="bg-white dark:bg-[#1A2633] p-5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm relative overflow-hidden group">
                            <div className="flex justify-between items-start mb-2">
                                <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Lead Health</p>
                                <div className="h-8 w-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 flex items-center justify-center">
                                    <span className="material-symbols-outlined text-[18px]">health_metrics</span>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <div className="flex items-center gap-1">
                                    <span className="text-2xl font-black text-amber-600 dark:text-amber-400">{unassignedCount}</span>
                                    <span className="text-[10px] font-bold text-slate-400 uppercase">Unassigned</span>
                                </div>
                                <span className="text-slate-300 dark:text-slate-700">|</span>
                                <div className="flex items-center gap-1">
                                    <span className="text-2xl font-black text-indigo-600 dark:text-indigo-400">{coldLeadsCount}</span>
                                    <span className="text-[10px] font-bold text-slate-400 uppercase">Cold</span>
                                </div>
                            </div>
                            <p className="text-[11px] text-slate-400 mt-1 font-medium">Requires staff action / re-engagement</p>
                        </div>
                    </div>

                    {/* ── VISUAL PIPELINE STAGE FUNNEL SUMMARY ── */}
                    <div className="mb-6 bg-white dark:bg-[#1A2633] p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                        <div className="flex items-center justify-between mb-3">
                            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                                <span className="material-symbols-outlined text-primary text-[16px]">filter_alt</span> Pipeline Visual Funnel
                            </h3>
                            <span className="text-[11px] font-bold text-slate-500">
                                Total Value: <span className="text-slate-900 dark:text-white font-black">{formatPrice(leads.reduce((a, b) => a + (b.potentialValue || 0), 0))}</span>
                            </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                            {stageSummary.map(item => {
                                const isSelected = activeTab === item.stage;
                                const stageBadgeStyle: Record<string, string> = {
                                    'New': 'border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-900/10 text-blue-700 dark:text-blue-300',
                                    'Warm': 'border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-900/10 text-amber-700 dark:text-amber-300',
                                    'Hot': 'border-red-200 dark:border-red-800 bg-red-50/50 dark:bg-red-900/10 text-red-700 dark:text-red-300',
                                    'Offer Sent': 'border-purple-200 dark:border-purple-800 bg-purple-50/50 dark:bg-purple-900/10 text-purple-700 dark:text-purple-300',
                                    'Converted': 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-900/10 text-emerald-700 dark:text-emerald-300',
                                    'Cold': 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 text-slate-600 dark:text-slate-400',
                                };
                                return (
                                    <button
                                        key={item.stage}
                                        onClick={() => setActiveTab(isSelected ? 'All' : item.stage as any)}
                                        className={`p-3 rounded-xl border text-left transition-all relative overflow-hidden group ${
                                            isSelected ? 'ring-2 ring-primary border-primary bg-primary/5 shadow-sm' : stageBadgeStyle[item.stage]
                                        }`}
                                    >
                                        <div className="flex items-center justify-between mb-1">
                                            <span className="text-xs font-black uppercase tracking-wider">{item.stage}</span>
                                            <span className="text-xs font-bold px-1.5 py-0.5 rounded-full bg-white/80 dark:bg-slate-800/80 text-slate-800 dark:text-slate-200 shadow-xs">
                                                {item.count}
                                            </span>
                                        </div>
                                        <p className="text-xs font-black text-slate-900 dark:text-white">{formatPriceCompact(item.value)}</p>
                                        <div className="w-full bg-slate-200/60 dark:bg-slate-700/60 h-1 rounded-full mt-2 overflow-hidden">
                                            <div className="bg-primary h-full rounded-full transition-all" style={{ width: `${item.percent}%` }} />
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* ── TODAY'S AGENDA STRIP ── */}
                    <div className="mb-6">
                        {/* Collapsed toggle bar */}
                        <button
                            onClick={() => setIsAgendaExpanded(v => !v)}
                            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white dark:bg-[#1A2633] border border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-md transition-all group"
                        >
                            <CalendarDays size={16} className="text-primary shrink-0" />
                            <span className="text-sm font-black text-slate-800 dark:text-white">Today's Agenda</span>
                            {agendaItems.length > 0 ? (
                                <>
                                    <span className="ml-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-primary/10 text-primary">
                                        {agendaItems.length} task{agendaItems.length > 1 ? 's' : ''}
                                    </span>
                                    {agendaItems.some(t => new Date(t.scheduledAt).getTime() < new Date().getTime()) && (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-red-100 text-red-600">Overdue</span>
                                    )}
                                </>
                            ) : (
                                <span className="ml-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-600">All clear ✓</span>
                            )}
                            <span className="ml-auto text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300 transition-colors">
                                {isAgendaExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                            </span>
                        </button>

                        {/* Expanded content: horizontal scroll row of task chips */}
                        {isAgendaExpanded && (
                            <div className="mt-2 animate-in slide-in-from-top-2 duration-200">
                                {agendaItems.length === 0 ? (
                                    <div className="flex items-center gap-3 px-4 py-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-700">
                                        <div className="h-8 w-8 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center">
                                            <Sparkles size={14} className="text-emerald-500" />
                                        </div>
                                        <div>
                                            <p className="text-sm font-bold text-slate-700 dark:text-slate-300">All caught up!</p>
                                            <p className="text-xs text-slate-400">No pending follow-ups for today.</p>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-hide">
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
                                                    className={`shrink-0 w-56 bg-white dark:bg-[#1A2633] rounded-xl border shadow-sm overflow-hidden flex flex-col hover:shadow-md transition-all cursor-pointer ${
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
                                                    {/* Priority colour bar */}
                                                    <div className={`h-1 w-full ${pc.bar}`} />
                                                    <div className="p-3 flex flex-col gap-1.5">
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
                                                        <div className="flex items-center justify-between mt-auto pt-1.5 border-t border-slate-100 dark:border-slate-700/60">
                                                            <div className={`flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider ${
                                                                isOverdue ? 'text-red-500' : 'text-slate-400'
                                                            }`}>
                                                                <Clock size={10} />
                                                                <span>{isToday ? 'Today' : scheduledDate.toLocaleDateString([], { month: 'short', day: 'numeric' })} · {scheduledDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                                                            </div>
                                                            <div className="flex items-center gap-1">
                                                                <button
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
                    </div>
                    {/* ── END AGENDA STRIP ── */}

                    {/* Filter Tabs */}
                    <div className="flex overflow-x-auto hide-scrollbar p-1 bg-white dark:bg-[#1A2633] border border-slate-200 dark:border-slate-800 rounded-xl w-full mb-6">
                        {(['All', 'New', 'Warm', 'Hot', 'Offer Sent', 'Converted', 'Cold'] as const).map(tab => (
                            <button
                                key={tab}
                                onClick={() => setActiveTab(tab)}
                                className={`px-4 sm:px-6 py-2 rounded-lg text-sm font-bold transition-all shrink-0 text-center ${activeTab === tab ? 'bg-slate-100 dark:bg-slate-800 shadow-sm text-slate-900 dark:text-white border-b-2 border-primary' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
                            >
                                {tab === 'All' ? 'All Leads' : tab}
                            </button>
                        ))}
                    </div>

                    {/* Search & Actions */}
                    <div className="flex flex-col md:flex-row items-stretch md:items-center gap-4 mb-6">
                        <div className="relative flex-1">
                            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 h-5 w-5 pointer-events-none" />
                            <input
                                type="text"
                                name="lead_search_query"
                                id="lead_search_query"
                                autoComplete="off"
                                autoCorrect="off"
                                autoCapitalize="off"
                                spellCheck={false}
                                placeholder="Search leads by name, email, or destination..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="w-full pl-12 pr-10 py-3 bg-white dark:bg-[#1A2633] border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary shadow-sm transition-all text-slate-900 dark:text-white placeholder:text-slate-400 text-sm"
                            />
                            {search && (
                                <button
                                    type="button"
                                    onClick={() => setSearch('')}
                                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors p-1"
                                    title="Clear search"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>
                        <div className="flex items-center gap-3 overflow-x-auto hide-scrollbar pb-2 md:pb-0">
                            {hasPermission('leads', 'manage') && canAccess('leads', 'import_leads') && (
                                <button onClick={() => setIsImportModalOpen(true)} className="flex-1 md:flex-none justify-center px-4 md:px-6 py-3 bg-white dark:bg-[#1A2633] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold shadow-sm flex items-center gap-2 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap">
                                    <span className="material-symbols-outlined text-[20px]">upload_file</span> <span className="hidden sm:inline">Import</span>
                                </button>
                            )}
                            <Link to="/admin/reports?entity=leads" className="flex-1 md:flex-none justify-center px-4 md:px-5 py-3 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold shadow-sm flex items-center gap-2 transition-colors hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap">
                                <span className="material-symbols-outlined text-[20px] text-primary">analytics</span> <span className="hidden sm:inline">Report Center</span>
                            </Link>
                            {canAccess('leads', 'export_leads') && (
                                <button onClick={handleExport} className="flex-1 md:flex-none justify-center px-4 md:px-6 py-3 bg-white dark:bg-[#1A2633] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold shadow-sm flex items-center gap-2 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap">
                                    <span className="material-symbols-outlined text-[20px]">download</span> <span className="hidden sm:inline">Export</span>
                                </button>
                            )}
                            {hasPermission('leads', 'manage') && (
                                <button onClick={openAddModal} className="flex-[2] md:flex-none justify-center bg-primary hover:bg-primary-dark text-white px-4 md:px-6 py-3 rounded-xl font-bold shadow-lg shadow-primary/20 flex items-center gap-2 transition-transform active:scale-95 whitespace-nowrap btn-glow">
                                    <Plus size={20} /> Add Lead
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Leads List */}
                    <div className="bg-white dark:bg-[#1A2633] border border-slate-100 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
                        {/* Table Header */}
                        <div className="hidden sm:grid grid-cols-12 gap-4 px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 text-xs font-bold text-slate-400 uppercase tracking-wider items-center select-none">
                            <div className="col-span-3 flex items-center gap-3">
                                {hasPermission('leads', 'manage') && (
                                    <input 
                                        type="checkbox" 
                                        checked={sortedLeads.length > 0 && selectedLeadIds.length === sortedLeads.length}
                                        onChange={handleToggleSelectAll}
                                        className="rounded border-slate-300 text-primary focus:ring-primary h-4 w-4 cursor-pointer"
                                        title="Select all visible leads"
                                    />
                                )}
                                <button onClick={() => handleSort('name')} className="flex items-center gap-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors uppercase font-bold text-xs">
                                    Lead Name {sortField === 'name' ? (sortOrder === 'asc' ? '▲' : '▼') : ''}
                                </button>
                            </div>
                            <div className="col-span-2">
                                <button onClick={() => handleSort('destination')} className="flex items-center gap-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors uppercase font-bold text-xs">
                                    Destination {sortField === 'destination' ? (sortOrder === 'asc' ? '▲' : '▼') : ''}
                                </button>
                            </div>
                            <div className="col-span-3">
                                <button onClick={() => handleSort('nextFollowUp')} className="flex items-center gap-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors uppercase font-bold text-xs">
                                    Next Follow-up {sortField === 'nextFollowUp' ? (sortOrder === 'asc' ? '▲' : '▼') : ''}
                                </button>
                            </div>
                            <div className="col-span-2">
                                <button onClick={() => handleSort('potentialValue')} className="flex items-center gap-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors uppercase font-bold text-xs">
                                    Value {sortField === 'potentialValue' ? (sortOrder === 'asc' ? '▲' : '▼') : ''}
                                </button>
                            </div>
                            <div className="col-span-2 text-right">Status</div>
                        </div>

                        {/* Mobile Header */}
                        <div className="flex sm:hidden items-center gap-4 px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50 text-xs font-bold text-slate-400 uppercase tracking-wider">
                            <div className="flex-1">Lead Name</div>
                            <div className="w-20 text-right">Value</div>
                            <div className="w-20 text-right">Status</div>
                        </div>

                        {/* List Items */}
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                            {filteredLeads.map(lead => {
                                const isPartner = !!lead.partnerId || lead.source === 'Partner Referral';
                                const isSelected = selectedLeadIds.includes(lead.id);
                                const nextFu = getNextFollowUp(lead.id);
                                const fuDate = nextFu?.scheduledAt ? new Date(nextFu.scheduledAt) : null;
                                const isFuOverdue = fuDate ? fuDate.getTime() < new Date().getTime() : false;
                                const isFuToday = fuDate ? fuDate.toDateString() === new Date().toDateString() : false;

                                const isHotLead = (lead.potentialValue || 0) >= 150000 || lead.status === 'Hot' || lead.priority === 'High';

                                return (
                                    <BorderBeam key={lead.id} size="pulse-inner" colorVariant="sunset" active={isHotLead}>
                                        <div
                                            onClick={() => setSelectedLeadId(lead.id)}
                                            className={`cursor-pointer border-l-4 transition-colors group ${
                                                isSelected
                                                    ? 'bg-primary/10 border-primary'
                                                    : isPartner 
                                                        ? 'bg-violet-500/5 dark:bg-violet-500/10 border-violet-500 hover:bg-violet-500/10 dark:hover:bg-violet-500/20' 
                                                        : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800'
                                            } ${selectedLeadId === lead.id ? 'bg-primary/5' : ''}`}
                                        >
                                        {/* Desktop Row */}
                                        <div className="hidden sm:grid grid-cols-12 gap-4 px-6 py-4 items-center">
                                            <div className="col-span-3 flex items-center gap-3 overflow-hidden pr-2">
                                                {hasPermission('leads', 'manage') && (
                                                    <input
                                                        type="checkbox"
                                                        checked={isSelected}
                                                        onChange={(e) => handleToggleSelectRow(lead.id, e)}
                                                        onClick={(e) => e.stopPropagation()}
                                                        className="rounded border-slate-300 text-primary focus:ring-primary h-4 w-4 cursor-pointer shrink-0"
                                                    />
                                                )}
                                                <div className={`h-10 w-10 shrink-0 rounded-full flex items-center justify-center font-bold text-sm ${lead.avatarColor || 'bg-slate-100 text-slate-600'}`}>
                                                    {lead.name.charAt(0)}
                                                </div>
                                                <div className="min-w-0">
                                                    <h3 className="font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                                                        {lead.name}
                                                        {isPartner && (
                                                            <span className="inline-flex items-center text-[9px] font-black px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-400 border border-violet-200/50 uppercase tracking-wider">Partner</span>
                                                        )}
                                                        {lead.isReturningCustomer && (
                                                            <span className="inline-flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border border-amber-200/50 uppercase tracking-wider">🔁 Returning</span>
                                                        )}
                                                    </h3>
                                                    <p className="text-xs text-slate-500 truncate">
                                                        {lead.leadNumber ? <span className="font-mono font-bold text-primary mr-1">LD-{String(lead.leadNumber).padStart(4, '0')}</span> : null}
                                                        Added {new Date(lead.addedOn).toLocaleDateString()}
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="col-span-2 overflow-hidden pr-2">
                                                <div className="flex items-center gap-1.5 text-slate-900 dark:text-white font-medium text-sm truncate">
                                                    <MapPin size={14} className="text-slate-400 shrink-0" />
                                                    <span className="truncate">{lead.destination}</span>
                                                </div>
                                                <p className="text-xs text-slate-500 ml-5 truncate">{lead.type}</p>
                                            </div>

                                            {/* Next Follow-up Column */}
                                            <div className="col-span-3 overflow-hidden pr-2">
                                                {nextFu ? (
                                                    <div className="flex flex-col">
                                                        <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                                                            isFuOverdue ? 'text-red-600 dark:text-red-400' : isFuToday ? 'text-amber-600 dark:text-amber-400' : 'text-slate-700 dark:text-slate-300'
                                                        }`}>
                                                            {isFuOverdue ? <span className="material-symbols-outlined text-[14px]">warning</span> : <Clock size={12} className="text-primary" />}
                                                            {isFuToday ? `Today, ${fuDate?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : fuDate?.toLocaleDateString([], { month: 'short', day: 'numeric' })}
                                                        </span>
                                                        <span className="text-[10px] text-slate-400 truncate max-w-[170px]">{nextFu.type}: {nextFu.description || 'Follow-up'}</span>
                                                    </div>
                                                ) : (
                                                    <span className="text-xs text-slate-400 italic">No task scheduled</span>
                                                )}
                                            </div>

                                            <div className="col-span-2 font-bold text-slate-900 dark:text-white truncate">
                                                {formatPrice(lead.potentialValue || 0)}
                                                {(() => {
                                                    const ids = lead.assignedStaffIds && lead.assignedStaffIds.length > 0
                                                        ? lead.assignedStaffIds
                                                        : (lead.assignedTo ? [lead.assignedTo] : []);
                                                    if (ids.length === 0) return null;
                                                    const primaryStaff = staff.find(s => Number(s.id) === Number(ids[0]));
                                                    return (
                                                        <div className="flex items-center gap-1 text-[10px] text-slate-400 font-normal truncate mt-0.5">
                                                            <span className="truncate">By: {primaryStaff?.name || `Staff #${ids[0]}`}</span>
                                                            {ids.length > 1 && (
                                                                <span className="bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-300 px-1 py-0.2 rounded text-[9px] font-bold shrink-0" title={`Assigned to ${ids.length} staff members`}>
                                                                    +{ids.length - 1}
                                                                </span>
                                                            )}
                                                        </div>
                                                    );
                                                })()}
                                            </div>

                                            <div className="col-span-2 flex flex-col items-end gap-1">
                                                <div className="flex items-center gap-1.5">
                                                    <TripFormShareButton
                                                        leadId={lead.id}
                                                        clientName={lead.name}
                                                        clientPhone={lead.whatsapp || lead.phone}
                                                        status={lead.tripFormStatus}
                                                        variant="badge-button"
                                                    />
                                                    <StatusBadge status={lead.status} />
                                                </div>
                                                {/* Quick Action Hover Buttons */}
                                                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    <a 
                                                        href={`tel:${lead.phone}`}
                                                        onClick={e => e.stopPropagation()} 
                                                        className="p-1 rounded-md text-slate-400 hover:text-primary hover:bg-primary/10 transition-colors"
                                                        title="Call Client"
                                                    >
                                                        <Phone size={13} />
                                                    </a>
                                                    {lead.whatsapp && (
                                                        <a 
                                                            href={`https://wa.me/${lead.whatsapp.replace(/\D/g, '')}`} 
                                                            target="_blank" 
                                                            rel="noreferrer"
                                                            onClick={e => e.stopPropagation()} 
                                                            className="p-1 rounded-md text-slate-400 hover:text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20 transition-colors"
                                                            title="WhatsApp Client"
                                                        >
                                                            <MessageCircle size={13} />
                                                        </a>
                                                    )}
                                                    <a 
                                                        href={`mailto:${lead.email}`}
                                                        onClick={e => e.stopPropagation()} 
                                                        className="p-1 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 transition-colors"
                                                        title="Email Client"
                                                    >
                                                        <Mail size={13} />
                                                    </a>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Mobile Row */}
                                        <div className="flex sm:hidden items-center gap-3 px-4 py-3">
                                            <div className={`h-9 w-9 shrink-0 rounded-full flex items-center justify-center font-bold text-sm ${lead.avatarColor || 'bg-slate-100 text-slate-600'}`}>
                                                {lead.name.charAt(0)}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <h3 className="font-bold text-slate-900 dark:text-white text-sm truncate flex items-center gap-1.5">
                                                    {lead.name}
                                                    {isPartner && (
                                                        <span className="inline-flex items-center text-[9px] font-black px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-900/30 text-violet-700 dark:text-violet-400 border border-violet-200/50 uppercase tracking-wider">Partner</span>
                                                    )}
                                                    {lead.isReturningCustomer && (
                                                        <span className="inline-flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 border border-amber-200/50 uppercase tracking-wider">🔁</span>
                                                    )}
                                                </h3>
                                                <p className="text-xs text-slate-500 truncate">{lead.destination}</p>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <p className="text-xs font-bold text-slate-900 dark:text-white">{formatPriceCompact(lead.potentialValue || 0)}</p>
                                                <div className="mt-1 flex items-center justify-end gap-1">
                                                    <TripFormShareButton
                                                        leadId={lead.id}
                                                        clientName={lead.name}
                                                        clientPhone={lead.whatsapp || lead.phone}
                                                        status={lead.tripFormStatus}
                                                        variant="icon"
                                                    />
                                                    <StatusBadge status={lead.status} />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                    </BorderBeam>
                                );
                            })}
                        </div>

                        {/* Pagination Footer */}
                        <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 font-medium flex items-center justify-between">
                            <span>Showing {filteredLeads.length} of {leads.length} leads</span>
                            {selectedLeadIds.length > 0 && (
                                <span className="font-bold text-primary">{selectedLeadIds.length} selected</span>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* ── FLOATING MULTI-SELECT BULK ACTIONS BAR ── */}
            {selectedLeadIds.length > 0 && (
                <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] bg-slate-900 text-white dark:bg-slate-800 border border-slate-700 rounded-2xl px-6 py-3.5 shadow-2xl flex items-center gap-4 animate-in slide-in-from-bottom-4 backdrop-blur-md">
                    <div className="flex items-center gap-2">
                        <span className="h-6 w-6 rounded-full bg-primary text-white text-xs font-black flex items-center justify-center">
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
                        onClick={handleBulkExport}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors"
                    >
                        <span className="material-symbols-outlined text-[16px]">download</span>
                        Export
                    </button>

                    {/* Clear Selection */}
                    <button
                        onClick={() => setSelectedLeadIds([])}
                        className="p-1 text-slate-400 hover:text-white rounded-lg transition-colors ml-2"
                        title="Clear Selection"
                    >
                        <X size={16} />
                    </button>
                </div>
            )}

            {/* LEAD DETAILS (Modal) */}
            {selectedLead && (
                <div className="fixed inset-0 z-[200] bg-black/50 flex items-end sm:items-center justify-center sm:p-4 backdrop-blur-sm animate-in fade-in">
                    <div className="bg-white dark:bg-[#1A2633] rounded-t-3xl sm:rounded-2xl w-full h-[95vh] sm:h-auto max-w-4xl shadow-2xl flex flex-col sm:max-h-[90vh] overflow-hidden animate-in slide-in-from-bottom-4 sm:zoom-in-95">

                    {/* Panel Header */}
                    <div className="p-4 sm:p-6 border-b border-slate-100 dark:border-slate-800">
                        <div className="flex justify-between items-start mb-4">
                            <div className="flex items-center gap-4">
                                <div className={`h-12 w-12 rounded-full flex items-center justify-center font-black text-lg ${selectedLead.avatarColor || 'bg-blue-100 text-blue-600'}`}>
                                    {selectedLead.name.charAt(0)}
                                </div>
                                <div>
                                    <h2 className="text-xl font-black text-slate-900 dark:text-white leading-tight">{selectedLead.name}</h2>
                                    <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                                        {selectedLead.leadNumber && (
                                            <span className="font-mono font-bold text-primary">LD-{String(selectedLead.leadNumber).padStart(4, '0')}</span>
                                        )}
                                        <MapPin size={12} /> {selectedLead.destination}
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-1">
                                <button 
                                    onClick={() => setEmailModalLead(selectedLead)} 
                                    title="Send Email to Client"
                                    className="p-2 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/20 rounded-lg transition-colors"
                                >
                                    <Mail size={18} />
                                </button>
                                {hasPermission('leads', 'manage') && (
                                    <button onClick={openEditModal} className="p-2 text-slate-400 hover:text-primary hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors">
                                        <Edit2 size={18} />
                                    </button>
                                )}
                                {hasPermission('leads', 'manage') && canAccess('leads', 'delete_lead') && (
                                    <button onClick={handleDeleteLead} className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 rounded-lg transition-colors" title="Delete Lead">
                                        <Trash2 size={18} />
                                    </button>
                                )}
                                <button onClick={() => setSelectedLeadId(null)} className="p-2 text-slate-400 hover:text-slate-600 rounded-lg">
                                    <X size={20} />
                                </button>
                            </div>
                        </div>
                        <div className="flex items-center justify-between mt-2">
                            <div className="flex gap-2">
                                <StatusBadge status={selectedLead.status} />
                                <TripFormShareButton
                                    leadId={selectedLead.id}
                                    clientName={selectedLead.name}
                                    clientPhone={selectedLead.whatsapp || selectedLead.phone}
                                    status={selectedLead.tripFormStatus}
                                    variant="button"
                                />
                                {selectedLead.status === 'Offer Sent' && (
                                    <span className="px-2 py-1 bg-purple-50 text-purple-700 text-[10px] font-bold uppercase rounded-md tracking-wide">Quote Sent</span>
                                )}
                            </div>
                            {selectedLead.partnerId && (
                                <span className="text-[10px] font-bold text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-950/30 border border-violet-100 dark:border-violet-800/40 px-2.5 py-1 rounded-md">
                                    Referral: {selectedLead.partnerName || selectedLead.partnerId} {selectedLead.partnerCompanyName ? `(${selectedLead.partnerCompanyName})` : ''}
                                </span>
                            )}
                        </div>

                        {/* Interactive 1-Click Lead Stage Stepper */}
                        {hasPermission('leads', 'manage') && (
                            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                                <div className="flex items-center justify-between mb-2">
                                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Advance Stage Stepper</p>
                                    {isLeadLockedToBooking && linkedBooking && (
                                        <span className="flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800/60 px-2 py-0.5 rounded-full animate-in fade-in duration-200">
                                            <Lock size={10} /> Locked to Booking #{linkedBooking.bookingNumber || linkedBooking.id}
                                        </span>
                                    )}
                                </div>
                                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar scrollbar-none flex-nowrap pb-1">
                                    {(['New', 'Warm', 'Hot', 'Offer Sent', 'Converted', 'Cold'] as const).map((stage, idx) => {
                                        const isActive = selectedLead.status === stage;
                                        const isLockedStage = isLeadLockedToBooking && stage !== 'Converted';
                                        const stageColors: Record<string, string> = {
                                            'New': 'bg-blue-600 text-white',
                                            'Warm': 'bg-amber-600 text-white',
                                            'Hot': 'bg-red-600 text-white',
                                            'Offer Sent': 'bg-purple-600 text-white',
                                            'Converted': 'bg-emerald-600 text-white',
                                            'Cold': 'bg-slate-600 text-white',
                                        };
                                        return (
                                            <button
                                                key={stage}
                                                disabled={isLockedStage}
                                                onClick={() => {
                                                    if (isLockedStage) {
                                                        toast.error(`Stage is locked: This lead is converted to Booking #${linkedBooking?.bookingNumber || linkedBooking?.id}. Delete the booking to change stage.`);
                                                        return;
                                                    }
                                                    handleStageChange(selectedLead, stage);
                                                }}
                                                title={isLockedStage ? `Locked: Converted to Booking #${linkedBooking?.bookingNumber || linkedBooking?.id}. Delete the booking to change stage.` : undefined}
                                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 ${
                                                    isActive 
                                                        ? `${stageColors[stage]} shadow-md ring-2 ring-offset-2 ring-primary/40`
                                                        : isLockedStage
                                                            ? 'bg-slate-100/70 dark:bg-slate-800/40 text-slate-300 dark:text-slate-600 cursor-not-allowed opacity-60'
                                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                                                }`}
                                            >
                                                <span className="text-[10px] font-mono opacity-80">{idx + 1}.</span>
                                                <span>{stage}</span>
                                                {isActive && stage === 'Converted' && isLeadLockedToBooking && (
                                                    <Lock size={11} className="ml-0.5 text-white/90" />
                                                )}
                                                {isActive && (!isLeadLockedToBooking || stage !== 'Converted') && (
                                                    <CheckCircle2 size={12} className="ml-0.5" />
                                                )}
                                                {isLockedStage && (
                                                    <Lock size={10} className="ml-0.5 opacity-60" />
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                                {isLeadLockedToBooking && linkedBooking && (
                                    <div className="mt-2 p-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/40 flex items-center justify-between text-xs text-amber-800 dark:text-amber-300">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                            <Lock size={13} className="text-amber-600 shrink-0" />
                                            <span className="truncate">
                                                Other stages are locked because this lead is actively converted to <strong>Booking #{linkedBooking.bookingNumber || linkedBooking.id}</strong>.
                                            </span>
                                        </div>
                                        <Link 
                                            to={`/admin/bookings?search=${encodeURIComponent(linkedBooking.customer || '')}`}
                                            className="shrink-0 ml-2 font-bold text-amber-700 dark:text-amber-400 hover:underline inline-flex items-center gap-0.5"
                                        >
                                            View Booking <ChevronRight size={13} />
                                        </Link>
                                    </div>
                                )}
                            </div>
                        )}
                        <div className="flex gap-4 mt-4 border-b border-slate-100 dark:border-slate-800 pb-2">
                            <button
                                onClick={() => setLeadModalTab('info')}
                                className={`text-xs font-bold pb-1 transition-all ${
                                    leadModalTab === 'info'
                                        ? 'text-primary border-b-2 border-primary'
                                        : 'text-slate-400 hover:text-slate-600'
                                }`}
                            >
                                Details & Timeline
                            </button>
                            <button
                                onClick={() => setLeadModalTab('tripForm')}
                                className={`text-xs font-bold pb-1 transition-all shrink-0 whitespace-nowrap flex items-center gap-1.5 ${
                                    leadModalTab === 'tripForm'
                                        ? 'text-amber-600 dark:text-amber-400 border-b-2 border-amber-500 font-black'
                                        : 'text-slate-400 hover:text-slate-600'
                                }`}
                            >
                                <span className="material-symbols-outlined text-[16px] text-amber-500">assignment</span>
                                <span>Trip Form & Specs</span>
                                {selectedLead.tripFormStatus === 'Submitted' ? (
                                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-emerald-500 text-white leading-none">
                                        ✓ Filled
                                    </span>
                                ) : (
                                    <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 leading-none">
                                        Form
                                    </span>
                                )}
                            </button>
                            <button
                                onClick={() => setLeadModalTab('tasks')}
                                className={`text-xs font-bold pb-1 transition-all flex items-center gap-1.5 ${
                                    leadModalTab === 'tasks'
                                        ? 'text-primary border-b-2 border-primary'
                                        : 'text-slate-400 hover:text-slate-600'
                                }`}
                            >
                                <span className="material-symbols-outlined text-[16px]">playlist_add_check</span>
                                Tasks & Playbook
                                {/* Fix #30: Pending count badge */}
                                {leadChecklist.filter(t => t.status !== 'Completed').length > 0 && (
                                    <span className="ml-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-black bg-red-500 text-white leading-none">
                                        {leadChecklist.filter(t => t.status !== 'Completed').length}
                                    </span>
                                )}
                            </button>
                            {selectedLead.partnerId && (
                                <button
                                    onClick={() => setLeadModalTab('chat')}
                                    className={`text-xs font-bold pb-1 transition-all flex items-center gap-1.5 ${
                                        leadModalTab === 'chat'
                                            ? 'text-primary border-b-2 border-primary'
                                            : 'text-slate-400 hover:text-slate-600'
                                    }`}
                                >
                                    <MessageCircle size={14} />
                                    Partner Chat
                                    {selectedLead.logs?.some(l => l.type === 'Chat' && l.sender !== 'Admin' && !staff.some(s => s.name === l.sender)) && (
                                        <span className="h-1.5 w-1.5 rounded-full bg-green-500 animate-pulse"></span>
                                    )}
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Content Body */}
                    <div className="p-6 flex-1 overflow-y-auto">

                        {/* ── Returning Customer Alert Banner (Rank 2) ── */}
                        {selectedLead.isReturningCustomer && selectedLead.customerId && (
                            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/60 mb-5 animate-in fade-in slide-in-from-top-1 duration-200">
                                <div className="h-8 w-8 shrink-0 rounded-full bg-amber-100 dark:bg-amber-800/40 flex items-center justify-center text-base">
                                    🔁
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-black text-amber-800 dark:text-amber-300 leading-tight">
                                        Returning Customer Detected
                                    </p>
                                    <p className="text-xs text-amber-600 dark:text-amber-400 mt-0.5">
                                        Phone matched existing profile:
                                        <span className="font-bold ml-1">{selectedLead.matchedCustomerName || 'Known Customer'}</span>
                                        {selectedLead.matchedCustomerType && (
                                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-200/60 dark:bg-amber-800/40 text-[10px] font-bold uppercase tracking-wide">
                                                {selectedLead.matchedCustomerType}
                                            </span>
                                        )}
                                        {selectedLead.matchedCustomerBookingsCount != null && selectedLead.matchedCustomerBookingsCount > 0 && (
                                            <span className="ml-1 text-amber-500">· {selectedLead.matchedCustomerBookingsCount} past booking{selectedLead.matchedCustomerBookingsCount !== 1 ? 's' : ''}</span>
                                        )}
                                    </p>
                                </div>
                                <Link
                                    to={`/admin/customers?id=${encodeURIComponent(String(selectedLead.customerId))}`}
                                    onClick={() => setSelectedLeadId(null)}
                                    className="shrink-0 text-xs font-black text-amber-700 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-200 underline underline-offset-2 transition-colors whitespace-nowrap"
                                    title="View customer profile"
                                >
                                    View Profile →
                                </Link>
                            </div>
                        )}
                        {/* ── End Returning Customer Banner ── */}

                        {/* ── Loyalty Memberships & Repeat-Guest Coupons (Idea #5) ── */}
                        {selectedLeadLoyalty && (
                            <div className="mb-5 p-3.5 rounded-xl bg-gradient-to-r from-purple-50 via-indigo-50/60 to-amber-50/50 dark:from-purple-950/30 dark:via-indigo-950/20 dark:to-amber-950/20 border border-purple-200/80 dark:border-purple-800/50 space-y-2.5 animate-in fade-in">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                        <span className="size-7 rounded-lg bg-purple-600 text-white flex items-center justify-center shrink-0">
                                            <Crown size={14} aria-hidden="true" />
                                        </span>
                                        <div>
                                            <p className="text-xs font-black text-purple-950 dark:text-purple-200">
                                                Loyalty Perks &amp; Eligible Discounts
                                            </p>
                                            <p className="text-[11px] text-purple-700 dark:text-purple-300">
                                                {selectedLeadLoyalty.activeMembership ? (
                                                    <>
                                                        <span className="font-black">{selectedLeadLoyalty.activeMembership.tier} Member</span>
                                                        {' · '}{selectedLeadLoyalty.activeMembership.planName}
                                                        {selectedLeadLoyalty.membershipDiscountLabel ? ` (${selectedLeadLoyalty.membershipDiscountLabel})` : ''}
                                                        {selectedLeadLoyalty.activeMembership.expiresOn ? ` · Valid till ${String(selectedLeadLoyalty.activeMembership.expiresOn).split('T')[0]}` : ''}
                                                    </>
                                                ) : (
                                                    'No active membership yet — good candidate for a repeat-guest coupon or Silver/Gold plan.'
                                                )}
                                            </p>
                                        </div>
                                    </div>
                                    {selectedLeadLoyalty.whatsappOfferText && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const msg = `Hi ${selectedLead.name}! Since you're a valued returning guest with Shrawello Travel Hub, ${selectedLeadLoyalty.whatsappOfferText}`;
                                                navigator.clipboard.writeText(msg);
                                                toast.success('Loyalty offer copied — ready to paste in WhatsApp!');
                                            }}
                                            className="px-2.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-bold flex items-center gap-1 shadow-xs transition-colors shrink-0"
                                        >
                                            <Copy size={12} aria-hidden="true" />
                                            <span>Copy Offer</span>
                                        </button>
                                    )}
                                </div>

                                {selectedLeadLoyalty.eligibleCoupons.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-purple-200/60 dark:border-purple-800/40">
                                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-purple-700 dark:text-purple-300 flex items-center gap-1 mr-1">
                                            <Ticket size={12} aria-hidden="true" />
                                            Active Coupons:
                                        </span>
                                        {selectedLeadLoyalty.eligibleCoupons.slice(0, 4).map(({ coupon, meetsMinAmount }) => {
                                            const discountText = coupon.discountType === 'Percentage'
                                                ? `${coupon.discountValue}% OFF`
                                                : `₹${Number(coupon.discountValue).toLocaleString('en-IN')} OFF`;
                                            return (
                                                <button
                                                    key={coupon.id}
                                                    type="button"
                                                    onClick={() => {
                                                        navigator.clipboard.writeText(coupon.code);
                                                        toast.success(`Coupon ${coupon.code} copied!`);
                                                    }}
                                                    title={
                                                        meetsMinAmount
                                                            ? `Click to copy ${coupon.code}`
                                                            : `Requires min booking ₹${Number(coupon.minBookingAmount).toLocaleString('en-IN')}`
                                                    }
                                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                                                        meetsMinAmount
                                                            ? 'bg-white dark:bg-slate-800 border-purple-300 dark:border-purple-700 text-purple-900 dark:text-purple-200 hover:border-purple-500'
                                                            : 'bg-white/60 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-500'
                                                    }`}
                                                >
                                                    <span className="font-mono font-black">{coupon.code}</span>
                                                    <span className="text-emerald-600 dark:text-emerald-400">{discountText}</span>
                                                    {!meetsMinAmount && coupon.minBookingAmount ? (
                                                        <span className="text-[9px] text-amber-600">Min ₹{Math.round(coupon.minBookingAmount / 1000)}k</span>
                                                    ) : null}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        )}

                        {leadModalTab === 'tripForm' ? (
                            <div className="space-y-6 animate-in fade-in pb-6">
                                <TripDetailsRequirementsCard
                                    entityType="lead"
                                    entityId={selectedLead.id}
                                    clientName={selectedLead.name}
                                    clientPhone={selectedLead.whatsapp || selectedLead.phone}
                                />
                            </div>
                        ) : leadModalTab === 'chat' ? (
                            <div className="flex flex-col h-[55vh] justify-between">
                                {/* Chat Messages */}
                                <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50 dark:bg-slate-900/40 rounded-2xl border border-slate-100 dark:border-slate-800">
                                    {selectedLead.logs && selectedLead.logs.filter(log => log.type === 'Chat').length > 0 ? (
                                        [...selectedLead.logs]
                                            .filter(log => log.type === 'Chat')
                                            .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
                                            .map(log => {
                                                const isStaff = log.sender === 'Admin' || staff.some(s => s.name === log.sender) || log.sender === currentUser?.email;
                                                return (
                                                    <div key={log.id} className={`flex flex-col ${isStaff ? 'items-end' : 'items-start'}`}>
                                                        <div className="flex items-center gap-1.5 mb-1 px-1">
                                                            <span className="text-[10px] font-bold text-slate-400">
                                                                {log.sender || 'System'}
                                                            </span>
                                                            <span className="text-[9px] text-slate-400">
                                                                • {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                            </span>
                                                        </div>
                                                        <div className={`max-w-[75%] px-4 py-2.5 rounded-2xl text-xs font-medium shadow-sm leading-relaxed ${
                                                            isStaff 
                                                                ? 'bg-primary text-white rounded-tr-none' 
                                                                : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-100 dark:border-slate-700 rounded-tl-none'
                                                        }`}>
                                                            {log.content}
                                                        </div>
                                                    </div>
                                                );
                                            })
                                    ) : (
                                        <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-2">
                                            <MessageCircle size={32} className="text-slate-300" />
                                            <p className="text-xs italic">No messages exchanged yet. Start chatting with the partner.</p>
                                        </div>
                                    )}
                                </div>
                                
                                {/* Input form */}
                                <form onSubmit={handleSendStaffMessage} className="mt-4 flex gap-2">
                                    <input
                                        type="text"
                                        value={chatInput}
                                        onChange={e => setChatInput(e.target.value)}
                                        placeholder="Type a message to send to partner..."
                                        className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-xs font-medium text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary shadow-sm"
                                    />
                                    <button
                                        type="submit"
                                        className="bg-primary hover:bg-primary-dark text-white px-5 rounded-xl font-bold text-xs flex items-center justify-center shadow-md active:scale-95 transition-all"
                                    >
                                        Send
                                    </button>
                                </form>
                            </div>
                        ) : leadModalTab === 'tasks' ? (
                            (() => {
                                // Fix #10: Overdue detection
                                const today = new Date(); today.setHours(0,0,0,0);
                                const isOverdue = (t: Task) => t.status !== 'Completed' && t.dueDate && new Date(t.dueDate) < today;
                                // Fix #26: Dynamic progress bar gradient
                                const progressColor = leadChecklistProgress >= 100 ? '#10b981' : leadChecklistProgress >= 70 ? '#34d399' : leadChecklistProgress >= 30 ? '#f59e0b' : '#f97316';
                                // Fix #15: Filtered task list
                                const filteredTasks = leadChecklist.filter(t => {
                                    if (showOnlyMine && String(t.assignedTo) !== String(currentUser?.id) && String(t.assignedTo) !== String((currentUser as any)?.staffId)) return false; // Fix #18
                                    if (taskFilter === 'pending') return t.status === 'Pending';
                                    if (taskFilter === 'inprogress') return t.status === 'In Progress';
                                    if (taskFilter === 'completed') return t.status === 'Completed';
                                    if (taskFilter === 'overdue') return isOverdue(t);
                                    return true;
                                });
                                // Fix #5: Priority badge colors
                                const priorityColor: Record<string,string> = { 'Urgent': 'bg-red-100 text-red-700', 'High': 'bg-orange-100 text-orange-700', 'Medium': 'bg-blue-100 text-blue-700', 'Low': 'bg-slate-100 text-slate-500' };

                                return (
                                <div className="space-y-5 animate-in fade-in slide-in-from-bottom-2">

                                    {/* Fix #4: Playbook Confirm Modal */}
                                    {showPlaybookConfirm && (
                                        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 backdrop-blur-sm">
                                            <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 shadow-2xl max-w-sm w-full mx-4">
                                                <div className="flex items-center gap-3 mb-3">
                                                    <span className="material-symbols-outlined text-amber-500 text-2xl">warning</span>
                                                    <h3 className="text-sm font-black text-slate-800 dark:text-white">Replace Playbook?</h3>
                                                </div>
                                                <p className="text-xs text-slate-500 mb-5">
                                                    Loading the <strong>{selectedPredefinedPlaybookStatus}</strong> playbook will replace all existing pending playbook tasks.
                                                    <span className="text-emerald-600 font-bold"> Your manually added tasks will be preserved.</span>
                                                </p>
                                                <div className="flex gap-2">
                                                    <button onClick={() => setShowPlaybookConfirm(false)} className="flex-1 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 transition-all">Cancel</button>
                                                    <button onClick={confirmGeneratePlaybook} className="flex-1 py-2 rounded-xl text-xs font-bold bg-primary text-white hover:bg-primary-dark transition-all shadow-md">Yes, Load Playbook</button>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* Fix #14: Completion Note Modal */}
                                    {completionNoteTask && (
                                        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/50 backdrop-blur-sm">
                                            <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 shadow-2xl max-w-sm w-full mx-4">
                                                <div className="flex items-center gap-3 mb-3">
                                                    <span className="material-symbols-outlined text-emerald-500 text-2xl">task_alt</span>
                                                    <h3 className="text-sm font-black text-slate-800 dark:text-white">Complete Task</h3>
                                                </div>
                                                <p className="text-xs font-bold text-slate-700 dark:text-slate-200 mb-2">{completionNoteTask.title}</p>
                                                <textarea
                                                    value={completionNoteText}
                                                    onChange={e => setCompletionNoteText(e.target.value)}
                                                    placeholder="Add a completion note (optional)..."
                                                    rows={3}
                                                    className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-xs text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-primary/20 resize-none mb-4"
                                                />
                                                <div className="flex gap-2">
                                                    <button onClick={() => { setCompletionNoteTask(null); setCompletionNoteText(''); }} className="flex-1 py-2 rounded-xl text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 transition-all">Cancel</button>
                                                    <button onClick={handleConfirmCompletion} className="flex-1 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition-all shadow-md">✓ Mark Complete</button>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* Progress Header Card */}
                                    <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800">
                                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                            <div>
                                                <div className="flex items-center gap-2 mb-1">
                                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-primary/10 text-primary">Active Playbook</span>
                                                    <span className="text-xs text-slate-400">•</span>
                                                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400">{selectedLead.status} Stage</span>
                                                </div>
                                                <h3 className="text-sm font-black text-slate-800 dark:text-white uppercase tracking-tight">{selectedLead.status} Playbook Action Plan</h3>
                                            </div>
                                            <div className="flex items-center gap-3 shrink-0">
                                                <div className="text-right">
                                                    <p className="text-[10px] text-slate-400 font-bold uppercase">Progress</p>
                                                    <p className="text-sm font-black text-slate-800 dark:text-white">{completedLeadCount}/{leadChecklist.length} ({leadChecklistProgress}%)</p>
                                                </div>
                                                {/* Fix #26: Dynamic gradient progress bar */}
                                                <div className="w-20 bg-slate-200 dark:bg-slate-700 h-2.5 rounded-full overflow-hidden">
                                                    <div
                                                        className="h-full rounded-full transition-all duration-700"
                                                        style={{ width: `${leadChecklistProgress}%`, background: progressColor, boxShadow: leadChecklistProgress === 100 ? `0 0 8px ${progressColor}` : 'none' }}
                                                    />
                                                </div>
                                            </div>
                                        </div>
                                        {/* Fix #21: 100% completion banner */}
                                        {leadChecklistProgress === 100 && leadChecklist.length > 0 && (
                                            <div className="mt-4 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3">
                                                <span className="text-2xl">🎉</span>
                                                <div>
                                                    <p className="text-xs font-black text-emerald-700 dark:text-emerald-400">All tasks complete!</p>
                                                    <p className="text-[10px] text-emerald-600 dark:text-emerald-500">Ready to advance this lead to the next stage?</p>
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {/* Fix #15: Filter + Fix #16: Bulk actions + Fix #18: Mine-only toggle */}
                                    <div className="flex flex-wrap items-center gap-2">
                                        {(['all','pending','inprogress','completed','overdue'] as const).map(f => (
                                            <button key={f} onClick={() => setTaskFilter(f)}
                                                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all ${
                                                    taskFilter === f ? 'bg-primary text-white shadow' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700'
                                                }`}>
                                                {f === 'all' ? 'All' : f === 'inprogress' ? 'In Progress' : f.charAt(0).toUpperCase()+f.slice(1)}
                                                {f === 'all' && <span className="ml-1 opacity-70">({leadChecklist.length})</span>}
                                                {f === 'pending' && <span className="ml-1 opacity-70">({leadChecklist.filter(t=>t.status==='Pending').length})</span>}
                                                {f === 'overdue' && <span className="ml-1 opacity-70">({leadChecklist.filter(t=>isOverdue(t)).length})</span>}
                                            </button>
                                        ))}
                                        <label className="ml-auto flex items-center gap-1.5 cursor-pointer">
                                            <input type="checkbox" checked={showOnlyMine} onChange={e=>setShowOnlyMine(e.target.checked)} className="rounded accent-primary" />
                                            <span className="text-[10px] font-bold text-slate-500">My Tasks Only</span>
                                        </label>
                                        {leadChecklist.some(t => t.status !== 'Completed') && (
                                            <button onClick={handleMarkAllComplete} className="text-[10px] font-bold text-emerald-600 hover:text-emerald-700 px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 hover:bg-emerald-100 transition-all">✓ Mark All Done</button>
                                        )}
                                        {leadChecklist.some(t => t.status === 'Completed') && (
                                            <button onClick={handleClearCompleted} className="text-[10px] font-bold text-red-500 hover:text-red-600 px-2 py-1 rounded-lg bg-red-50 dark:bg-red-900/20 hover:bg-red-100 transition-all">× Clear Completed</button>
                                        )}
                                    </div>

                                    {/* Playbook Loader */}
                                    <div className="p-4 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-sm">
                                        <div className="flex items-center gap-2">
                                            <span className="material-symbols-outlined text-[20px] text-primary">auto_awesome</span>
                                            <div>
                                                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">Load Predefined Checklist Template</p>
                                                <p className="text-[10px] text-slate-400">Existing manual tasks are preserved</p>
                                            </div>
                                        </div>
                                        <div className="flex gap-2 w-full sm:w-auto">
                                            {/* Fix #24: Dynamic playbook keys from backend */}
                                            <BrandSelect
                                                value={selectedPredefinedPlaybookStatus}
                                                onChange={e => setSelectedPredefinedPlaybookStatus(e.target.value)}
                                                className="flex-1 sm:flex-none bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 outline-none w-full sm:w-44"
                                            >
                                                <optgroup label="Lead Stages">
                                                    {playbookKeys.leadStages.map(s => (
                                                        <option key={s} value={s}>{s} Playbook</option>
                                                    ))}
                                                </optgroup>
                                                <optgroup label="Service Types">
                                                    {playbookKeys.bookingTypes.map(t => (
                                                        <option key={t} value={t}>{t === 'Car' ? 'Cab (Car)' : t} Playbook</option>
                                                    ))}
                                                </optgroup>
                                            </BrandSelect>
                                            <button
                                                onClick={handleGeneratePlaybook}
                                                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white dark:bg-slate-700 dark:hover:bg-slate-600 rounded-xl text-xs font-bold shadow-sm transition-all"
                                            >
                                                Load
                                            </button>
                                        </div>
                                    </div>

                                    {/* Task Cards */}
                                    <div className="space-y-2.5">
                                        {filteredTasks.length > 0 ? (
                                            filteredTasks.map((task) => {
                                                const isCompleted = task.status === 'Completed';
                                                const isInProgress = task.status === 'In Progress';
                                                const taskIsOverdue = isOverdue(task);
                                                const ownerName = staff.find(s => String(s.id) === String(task.assignedTo))?.name || 'System';

                                                return (
                                                    <div
                                                        key={task.id}
                                                        className={`group p-4 rounded-xl border transition-all duration-200 flex items-start gap-3.5 ${
                                                            isCompleted ? 'bg-slate-50/50 dark:bg-slate-900/20 border-slate-100 dark:border-slate-800/80 opacity-75'
                                                            : taskIsOverdue ? 'bg-red-50/50 dark:bg-red-900/10 border-red-200 dark:border-red-900/50'
                                                            : isInProgress ? 'bg-amber-50/50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-900/50'
                                                            : 'bg-white dark:bg-[#1E293B] border-slate-100 dark:border-slate-800 hover:border-primary/30 hover:shadow-sm'
                                                        }`}
                                                    >
                                                        {/* Fix #9: 3-state toggle button */}
                                                        <button
                                                            onClick={() => handleToggleTask(task)}
                                                            className={`mt-0.5 shrink-0 w-5 h-5 rounded-md border flex items-center justify-center transition-all ${
                                                                isCompleted ? 'bg-emerald-500 border-emerald-500 text-white'
                                                                : isInProgress ? 'bg-amber-400 border-amber-400 text-white'
                                                                : taskIsOverdue ? 'border-red-400 text-red-400 hover:bg-red-50'
                                                                : 'border-slate-300 dark:border-slate-600 hover:border-primary'
                                                            }`}
                                                        >
                                                            {isCompleted && <span className="material-symbols-outlined text-[14px]">check</span>}
                                                            {isInProgress && <span className="material-symbols-outlined text-[12px]">hourglass_top</span>}
                                                        </button>

                                                        {/* Content */}
                                                        <div className="flex-1 min-w-0">
                                                            {/* Fix #8: Inline edit */}
                                                            {editingTaskId === task.id ? (
                                                                <div className="flex gap-2 mb-1">
                                                                    <input
                                                                        autoFocus
                                                                        value={editingTaskTitle}
                                                                        onChange={e => setEditingTaskTitle(e.target.value)}
                                                                        onKeyDown={e => { if (e.key === 'Enter') handleSaveTaskEdit(task); if (e.key === 'Escape') setEditingTaskId(null); }}
                                                                        className="flex-1 text-xs font-bold bg-slate-50 dark:bg-slate-800 border border-primary/40 rounded-lg px-2 py-1 outline-none"
                                                                    />
                                                                    <button onClick={() => handleSaveTaskEdit(task)} className="text-[10px] font-bold text-emerald-600 px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100">Save</button>
                                                                    <button onClick={() => setEditingTaskId(null)} className="text-[10px] font-bold text-slate-500 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200">✕</button>
                                                                </div>
                                                            ) : (
                                                                <p className={`text-xs font-bold leading-snug mb-1 ${
                                                                    isCompleted ? 'text-slate-400 line-through' : taskIsOverdue ? 'text-red-700 dark:text-red-400' : 'text-slate-800 dark:text-slate-200'
                                                                }`}>{task.title}</p>
                                                            )}

                                                            {task.description && !editingTaskId && (
                                                                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed mb-1.5">{task.description}</p>
                                                            )}

                                                            {/* Fix #27: completedAt + Fix #11: completedBy */}
                                                            {isCompleted && (task.completedAt || task.completedBy) && (
                                                                <p className="text-[9px] text-emerald-600 dark:text-emerald-400 font-bold mt-1">
                                                                    ✓ Completed{task.completedBy ? ` by ${task.completedBy}` : ''}{task.completedAt ? ` · ${new Date(task.completedAt).toLocaleDateString('en-IN', { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' })}` : ''}
                                                                </p>
                                                            )}
                                                            {isCompleted && task.completionNote && (
                                                                <p className="text-[9px] italic text-slate-400 mt-0.5">Note: {task.completionNote}</p>
                                                            )}

                                                            {/* Badges row */}
                                                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                                                {/* Fix #5: Priority badge */}
                                                                <span className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase ${priorityColor[task.priority] || 'bg-slate-100 text-slate-500'}`}>{task.priority}</span>
                                                                {/* Fix #25: Source badge */}
                                                                <span className={`px-1.5 py-0.5 rounded text-[8px] font-bold ${
                                                                    task.source === 'manual' ? 'bg-violet-100 text-violet-600' : 'bg-sky-100 text-sky-600'
                                                                }`}>
                                                                    {task.source === 'manual' ? '✦ Custom' : '📋 Playbook'}
                                                                </span>
                                                                {/* Fix #10: Overdue badge */}
                                                                {taskIsOverdue && <span className="px-1.5 py-0.5 rounded text-[8px] font-black bg-red-100 text-red-600 animate-pulse">OVERDUE</span>}
                                                                {isInProgress && <span className="px-1.5 py-0.5 rounded text-[8px] font-black bg-amber-100 text-amber-700">IN PROGRESS</span>}
                                                            </div>
                                                        </div>

                                                        {/* Right: owner + due + actions */}
                                                        <div className="shrink-0 flex flex-col items-end gap-1.5">
                                                            {/* Fix #12: Reassign dropdown */}
                                                            {reassigningTaskId === task.id ? (
                                                                <BrandSelect
                                                                    defaultValue={String(task.assignedTo)}
                                                                    onChange={e => handleReassignTask(task.id, e.target.value)}
                                                                    onBlur={() => setReassigningTaskId(null)}
                                                                    className="text-[9px] font-bold bg-white dark:bg-slate-800 border border-primary/40 rounded-lg px-2 py-1 outline-none max-w-[120px]"
                                                                >
                                                                    {staff.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
                                                                </BrandSelect>
                                                            ) : (
                                                                <button
                                                                    onClick={() => setReassigningTaskId(task.id)}
                                                                    className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[9px] font-bold hover:bg-primary/10 hover:text-primary transition-all"
                                                                >
                                                                    {ownerName}
                                                                </button>
                                                            )}

                                                            {task.dueDate && (
                                                                <span className={`text-[8px] font-mono ${
                                                                    taskIsOverdue ? 'text-red-500 font-bold' : 'text-slate-400'
                                                                }`}>
                                                                    {taskIsOverdue ? '⚠ ' : ''}Due: {new Date(task.dueDate).toLocaleDateString('en-IN', { day:'numeric', month:'short' })}
                                                                </span>
                                                            )}

                                                            {/* Fix #7, #8: Delete + Edit action buttons */}
                                                            <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                                <button
                                                                    onClick={() => { setEditingTaskId(task.id); setEditingTaskTitle(task.title); }}
                                                                    className="p-1 rounded text-slate-400 hover:text-primary hover:bg-primary/10 transition-all"
                                                                    title="Edit task"
                                                                >
                                                                    <Edit2 size={11} />
                                                                </button>
                                                                <button
                                                                    onClick={() => handleDeleteLeadTask(task.id)}
                                                                    className="p-1 rounded text-slate-400 hover:text-red-500 hover:bg-red-50 transition-all"
                                                                    title="Delete task"
                                                                >
                                                                    <Trash2 size={11} />
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })
                                        ) : leadChecklist.length === 0 ? (
                                            // Fix #28: Empty state with generate button
                                            <div className="p-8 text-center border-2 border-dashed border-slate-100 dark:border-slate-800 rounded-2xl">
                                                <span className="material-symbols-outlined text-4xl text-slate-300 dark:text-slate-700 mb-2 block">assignment_late</span>
                                                <p className="text-xs font-bold text-slate-500 dark:text-slate-400">No checklist tasks yet</p>
                                                <p className="text-[10px] text-slate-400 mt-1 mb-4">Playbooks are auto-generated on lead stage changes, or load one manually.</p>
                                                <button
                                                    onClick={handleGeneratePlaybook}
                                                    className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold shadow hover:bg-primary-dark transition-all"
                                                >
                                                    Generate {selectedLead.status} Playbook
                                                </button>
                                            </div>
                                        ) : (
                                            <div className="p-4 text-center text-xs text-slate-400">No tasks match the selected filter.</div>
                                        )}
                                    </div>

                                    {/* Fix #29: Collapsible manual task form */}
                                    <div className="border-t border-slate-100 dark:border-slate-800 pt-4">
                                        {!showManualTaskForm ? (
                                            <button
                                                onClick={() => setShowManualTaskForm(true)}
                                                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-400 hover:text-primary hover:border-primary/40 transition-all"
                                            >
                                                <Plus size={14} /> Add Custom Task
                                            </button>
                                        ) : (
                                            <form onSubmit={handleAddManualTask} className="space-y-3">
                                                <div className="flex items-center justify-between">
                                                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Add Custom Task</p>
                                                    <button type="button" onClick={() => setShowManualTaskForm(false)} className="text-slate-400 hover:text-slate-600"><X size={14} /></button>
                                                </div>
                                                {/* Fix #13: Title + due date */}
                                                <div className="flex flex-col sm:flex-row gap-2">
                                                    <input
                                                        type="text"
                                                        value={manualTaskTitle}
                                                        onChange={e => setManualTaskTitle(e.target.value)}
                                                        placeholder="Task title..."
                                                        className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 outline-none focus:ring-2 focus:ring-primary/20"
                                                        required
                                                    />
                                                    <BrandDatePicker
                                                        type="date"
                                                        value={manualTaskDueDate}
                                                        onChange={e => setManualTaskDueDate(e.target.value)}
                                                        className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold outline-none focus:ring-2 focus:ring-primary/20 w-full sm:w-40"
                                                    />
                                                </div>
                                                {/* Fix #13: Priority + Assignee */}
                                                <div className="flex gap-2">
                                                    <BrandSelect
                                                        value={manualTaskPriority}
                                                        onChange={e => setManualTaskPriority(e.target.value as any)}
                                                        className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold outline-none"
                                                    >
                                                        {['Low','Medium','High','Urgent'].map(p => <option key={p} value={p}>{p} Priority</option>)}
                                                    </BrandSelect>
                                                    <BrandSelect
                                                        value={manualTaskAssignee}
                                                        onChange={e => setManualTaskAssignee(e.target.value)}
                                                        className="flex-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold outline-none"
                                                    >
                                                        <option value="">Assign to...</option>
                                                        {staff.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
                                                    </BrandSelect>
                                                </div>
                                                <button
                                                    type="submit"
                                                    className="w-full bg-primary hover:bg-primary-dark text-white py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1 shadow-md active:scale-95 transition-all"
                                                >
                                                    <Plus size={14} /> Add Task
                                                </button>
                                            </form>
                                        )}
                                    </div>

                                </div>
                                );
                            })()

                        ) : (
                            <>

                        {/* Contact Information */}
                        <div className="mb-8 p-4 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-800">
                            <h3 className="text-xs font-bold text-slate-400 uppercase mb-4 tracking-wider flex items-center gap-2 section-heading-accent">
                                <span className="material-symbols-outlined text-[16px] text-primary">contact_page</span> Contact Information
                            </h3>
                            <div className="grid grid-cols-2 gap-y-4 gap-x-4">
                                <div>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Primary Phone</p>
                                    <a href={`tel:${selectedLead.phone}`} className="text-sm font-bold text-slate-900 dark:text-white hover:underline hover:text-primary flex items-center gap-1.5" title="Call client">
                                        <Phone size={14} className="text-primary" />
                                        <span>{selectedLead.phone}</span>
                                    </a>
                                </div>
                                <div>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Email Address</p>
                                    <a href={`mailto:${selectedLead.email}`} className="text-sm font-bold text-slate-900 dark:text-white hover:underline hover:text-primary flex items-center gap-1.5 truncate">
                                        <Mail size={14} className="text-primary" />
                                        {selectedLead.email}
                                    </a>
                                </div>
                                {selectedLead.altPhone && (
                                    <div>
                                        <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Alternate Phone</p>
                                        <a href={`tel:${selectedLead.altPhone}`} className="text-sm font-bold text-slate-900 dark:text-white hover:underline hover:text-primary flex items-center gap-1.5" title="Call alternate phone">
                                            <span className="material-symbols-outlined text-primary text-[14px]">phone_iphone</span>
                                            <span>{selectedLead.altPhone}</span>
                                        </a>
                                    </div>
                                )}
                                {selectedLead.whatsapp && (
                                    <div>
                                        <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">WhatsApp Number</p>
                                        <a href={`https://wa.me/${selectedLead.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noreferrer" className="text-sm font-bold text-green-600 dark:text-green-400 hover:underline flex items-center gap-1.5" title="Message on WhatsApp">
                                            <MessageCircle size={14} className="text-green-500" />
                                            <span>{selectedLead.whatsapp}</span>
                                        </a>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Trip Details Grid */}
                        <div className="mb-8 p-4 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-800">
                            <h3 className="text-xs font-bold text-slate-400 uppercase mb-4 tracking-wider flex items-center gap-2 section-heading-accent">
                                <FileText size={14} /> Trip Details
                            </h3>
                            <div className="grid grid-cols-2 gap-y-4 gap-x-4">
                                <div>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Dates</p>
                                    <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                        <Calendar size={14} className="text-primary" />
                                        {(() => {
                                            const safeDate = (ds?: string) => {
                                                if (!ds) return null;
                                                const d = new Date(ds);
                                                if (isNaN(d.getTime()) || d.getFullYear() <= 1900) return null;
                                                return d.toLocaleDateString('en-IN');
                                            };
                                            const s = safeDate(selectedLead.startDate);
                                            const e = safeDate(selectedLead.endDate);
                                            if (!s) return 'Not set';
                                            return e && e !== s ? `${s} — ${e}` : s;
                                        })()}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Travelers</p>
                                    <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                                        <Users size={14} className="text-primary" />
                                        {selectedLead.travelers}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Estimated Value</p>
                                    <p className="text-sm font-bold text-slate-900 dark:text-white text-green-600">{formatPrice(selectedLead.potentialValue || 0)}</p>
                                </div>
                                {selectedLead.budget && (
                                    <div>
                                        <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Target Budget Range</p>
                                        <p className="text-sm font-bold text-slate-900 dark:text-white">{selectedLead.budget}</p>
                                    </div>
                                )}
                                <div>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Trip Type</p>
                                    <p className="text-sm font-bold text-slate-900 dark:text-white">{selectedLead.type || 'Custom Package'}</p>
                                </div>
                                {selectedLead.location && (
                                    <div>
                                        <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Customer Home Location</p>
                                        <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                                            <MapPin size={14} className="text-primary" />
                                            {selectedLead.location}
                                        </p>
                                    </div>
                                )}
                                <div>
                                    <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Source</p>
                                    <p className="text-sm font-bold text-slate-900 dark:text-white">{selectedLead.source}</p>
                                </div>
                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <p className="text-[10px] font-bold text-slate-400 uppercase">Assigned Team</p>
                                        <div className="flex items-center gap-1.5">
                                            {hasPermission('leads', 'manage') && selectedLead.assignedTo && (
                                                <button
                                                    onClick={() => setIsTransferModalOpen(true)}
                                                    className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider bg-primary/10 text-primary rounded border border-primary/20 hover:bg-primary/20 transition-all flex items-center gap-0.5"
                                                    title="Transfer Primary Ownership"
                                                >
                                                    <span className="material-symbols-outlined text-[10px]">move_item</span>
                                                    Transfer
                                                </button>
                                            )}
                                            {hasPermission('leads', 'manage') && (
                                                <button
                                                    type="button"
                                                    onClick={openEditModal}
                                                    className="px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300 rounded border border-blue-200 dark:border-blue-800 hover:bg-blue-100 transition-all"
                                                >
                                                    Manage
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    {(() => {
                                        const assignedIds = selectedLead.assignedStaffIds && selectedLead.assignedStaffIds.length > 0
                                            ? selectedLead.assignedStaffIds
                                            : (selectedLead.assignedTo ? [selectedLead.assignedTo] : []);

                                        if (assignedIds.length === 0) {
                                            return <p className="text-sm font-bold text-slate-400 italic">Unassigned</p>;
                                        }

                                        return (
                                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                                {assignedIds.map((sid) => {
                                                    const sMember = staff.find(s => Number(s.id) === Number(sid));
                                                    const isPrimary = Number(sid) === Number(selectedLead.assignedTo || assignedIds[0]);
                                                    return (
                                                        <div
                                                            key={sid}
                                                            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-semibold border ${
                                                                isPrimary
                                                                    ? 'bg-blue-50 text-blue-900 border-blue-200 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-800'
                                                                    : 'bg-slate-50 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                                                            }`}
                                                        >
                                                            <span
                                                                className="w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold text-white shadow-xs"
                                                                style={{ backgroundColor: sMember?.color || '#3b82f6' }}
                                                            >
                                                                {sMember?.initials || sMember?.name?.charAt(0) || sid}
                                                            </span>
                                                            <span className="truncate max-w-[110px]">{sMember?.name || `Staff #${sid}`}</span>
                                                            <span className="text-[10px] font-mono opacity-60">#{sid}</span>
                                                            {isPrimary && (
                                                                <span className="text-[9px] font-bold uppercase tracking-wider bg-blue-600 text-white px-1 py-0.2 rounded">
                                                                    Lead
                                                                </span>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        );
                                    })()}
                                    {(() => {
                                        const pending = transfers.find(tr => tr.item_type === 'Lead' && tr.item_id === selectedLead.id && tr.status === 'Pending');
                                        return pending ? (
                                            <div className="mt-1.5 p-1.5 rounded bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 text-[10px] text-amber-700 dark:text-amber-400 font-bold flex items-center gap-1">
                                                <span className="material-symbols-outlined text-[12px] animate-spin">sync</span>
                                                Pending Admin approval for transfer to {pending.to_staff_name}
                                            </div>
                                        ) : null;
                                    })()}
                                </div>
                            </div>
                        </div>

                        {/* Special Preferences / Notes (if present) */}
                        {selectedLead.preferences && (
                            <div className="mb-8 p-4 bg-violet-50 dark:bg-violet-950/15 rounded-2xl border border-violet-100 dark:border-violet-900/30">
                                <h3 className="text-xs font-bold text-violet-700 dark:text-violet-400 uppercase mb-4 tracking-wider flex items-center gap-2">
                                    <span className="material-symbols-outlined text-[18px]">favorite</span> Special Preferences & Notes
                                </h3>
                                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">{selectedLead.preferences}</p>
                            </div>
                        )}

                        {/* Addresses Grid (if present) */}
                        {(selectedLead.residentialAddress || selectedLead.officeAddress) && (
                            <div className="mb-8 p-4 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-800">
                                <h3 className="text-xs font-bold text-slate-400 uppercase mb-4 tracking-wider flex items-center gap-2 section-heading-accent">
                                    <MapPin size={14} /> Addresses
                                </h3>
                                <div className="space-y-4">
                                    {selectedLead.residentialAddress && (
                                        <div>
                                            <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Residential Address</p>
                                            <p className="text-sm font-bold text-slate-900 dark:text-white leading-relaxed">{selectedLead.residentialAddress}</p>
                                        </div>
                                    )}
                                    {selectedLead.officeAddress && (
                                        <div>
                                            <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">Office Address</p>
                                            <p className="text-sm font-bold text-slate-900 dark:text-white leading-relaxed">{selectedLead.officeAddress}</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Quick Actions */}
                        <div className="mb-8">
                            <h3 className="text-xs font-bold text-slate-400 uppercase mb-4 tracking-wider section-heading-accent">Communication</h3>
                            <div className="grid grid-cols-3 gap-3 mb-3">
                                <a 
                                    href={`tel:${selectedLead.phone}`} 
                                    className="flex flex-col items-center justify-center p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-primary/50 hover:bg-primary/5 transition-all text-slate-600 dark:text-slate-300 hover:text-primary gap-2"
                                    title={`Call ${selectedLead.phone || 'Client'}`}
                                >
                                    <div className="h-8 w-8 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center"><Phone size={16} /></div>
                                    <span className="text-xs font-bold">Call</span>
                                </a>
                                <a 
                                    href={`mailto:${selectedLead.email}`} 
                                    className="flex flex-col items-center justify-center p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-purple-500/50 hover:bg-purple-50 dark:hover:bg-purple-900/10 transition-all text-slate-600 dark:text-slate-300 hover:text-purple-600 gap-2"
                                    title={`Email ${selectedLead.email}`}
                                >
                                    <div className="h-8 w-8 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center"><Mail size={16} /></div>
                                    <span className="text-xs font-bold">Email</span>
                                </a>
                                <a 
                                    href={`https://wa.me/${(selectedLead.whatsapp || selectedLead.phone)?.replace(/\D/g, '')}`} 
                                    target="_blank" 
                                    rel="noreferrer"
                                    className="flex flex-col items-center justify-center p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-green-500/50 hover:bg-green-50 dark:hover:bg-green-900/10 transition-all text-slate-600 dark:text-slate-300 hover:text-green-600 gap-2"
                                    title="Open WhatsApp Chat"
                                >
                                    <div className="h-8 w-8 rounded-full bg-green-50 text-green-600 flex items-center justify-center"><MessageCircle size={16} /></div>
                                    <span className="text-xs font-bold">WhatsApp</span>
                                </a>
                            </div>
                            {(canConvertLeadToBooking || hasPermission('leads', 'manage')) && (
                                <>
                                    {/* ── Conversion Lock Guard ── */}
                                    {canConvertLeadToBooking && (
                                        selectedLead.status === 'Converted' && selectedLead.convertedBookingId ? (
                                            // LOCKED: this lead is already tied to a booking
                                            <div className="flex flex-col gap-2">
                                                <div className="w-full py-3 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border-2 border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-400 font-bold text-sm flex items-center justify-center gap-2 cursor-not-allowed select-none">
                                                    <CheckCircle2 size={16} className="text-emerald-500" />
                                                    Lead Already Converted to Booking
                                                </div>
                                                <p className="text-[10px] text-center text-slate-400 dark:text-slate-500">
                                                    Delete the linked booking to re-enable conversion.
                                                </p>
                                            </div>
                                        ) : (
                                            // ACTIVE: ready to convert
                                            <button
                                                onClick={() => handleConvertToBooking()}
                                                disabled={isConverting}
                                                className={`w-full py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-lg ${
                                                    isConverting
                                                        ? 'bg-slate-400 text-white cursor-wait opacity-80'
                                                        : 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 hover:opacity-90 btn-glow'
                                                }`}
                                            >
                                                {isConverting ? (
                                                    <>
                                                        <div className="size-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                                                        Converting to Booking...
                                                    </>
                                                ) : (
                                                    <>
                                                        <CheckCircle2 size={16} /> Convert to Booking
                                                    </>
                                                )}
                                            </button>
                                        )
                                    )}
                                    {/* ─────────────────────────── */}
                                    {hasPermission('leads', 'manage') && (
                                        <>
                                            <button onClick={handleCreateQuotation} className="w-full py-3 mt-3 rounded-xl bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200 font-bold text-sm hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center justify-center gap-2 transition-all border border-slate-200 dark:border-slate-700"><FileText size={16} /> Create Quotation</button>
                                            <button onClick={() => navigate(`/admin/itinerary-builder?leadId=${selectedLead.id}`)} className="w-full py-3 mt-2 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-400 font-bold text-sm hover:bg-amber-500/20 flex items-center justify-center gap-2 transition-all border border-amber-500/30"><MapPin size={16} /> Build Custom Itinerary</button>
                                        </>
                                    )}
                                </>
                            )}</div>

                        {/* Follow Up Log */}
                        <div>
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Activity Log</h3>
                                {hasPermission('leads', 'manage') && (
                                    <button
                                        type="button"
                                        onClick={toggleVoiceDictation}
                                        title={isDictating ? "Stop voice dictation" : "Dictate call notes with voice"}
                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                                            isDictating
                                                ? 'bg-red-500/20 text-red-500 border border-red-500/30 animate-pulse'
                                                : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300'
                                        }`}
                                    >
                                        <Mic size={13} className={isDictating ? 'animate-bounce text-red-500' : ''} />
                                        <span>{isDictating ? 'Listening...' : 'Voice Dictate'}</span>
                                    </button>
                                )}
                            </div>
                            {hasPermission('leads', 'manage') && (
                                <VoiceBeam stream={leadMic.stream} processing={isDictating}>
                                    <div className="mb-6 bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-100 dark:border-slate-700 shadow-sm">
                                        <textarea
                                            value={noteContent}
                                            onChange={(e) => setNoteContent(e.target.value)}
                                            placeholder={isDictating ? "Listening... Speak your client remarks hands-free..." : "Log call notes, internal comments, or meeting outcomes..."}
                                            className="w-full bg-transparent text-sm outline-none resize-none h-20 placeholder:text-slate-400 text-slate-900 dark:text-white"
                                        />
                                        <div className="flex flex-col gap-3 mt-3 border-t border-slate-100 dark:border-slate-700 pt-3">
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <input
                                                        type="checkbox"
                                                        id="set-reminder"
                                                        checked={isReminderSet}
                                                        onChange={(e) => setIsReminderSet(e.target.checked)}
                                                        className="rounded border-slate-300 text-primary focus:ring-primary h-4 w-4"
                                                    />
                                                    <label htmlFor="set-reminder" className="text-xs font-bold text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                                                        Schedule Next Follow-up
                                                    </label>
                                                </div>
                                                {isReminderSet && (
                                                    <BrandSelect
                                                        value={followUpType}
                                                        onChange={(e) => setFollowUpType(e.target.value as FollowUpType)}
                                                        className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-[10px] font-bold text-slate-700 dark:text-slate-300 outline-none"
                                                    >
                                                        {['Call', 'Email', 'WhatsApp', 'Meeting'].map(t => <option key={t} value={t}>{t}</option>)}
                                                    </BrandSelect>
                                                )}
                                            </div>
                                            {isReminderSet && (
                                                <div className="flex gap-2 w-full">
                                                    <BrandDatePicker
                                                        type="datetime-local"
                                                        value={reminderDate}
                                                        onChange={(e) => setReminderDate(e.target.value)}
                                                        className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 outline-none flex-1"
                                                    />
                                                    <BrandSelect
                                                        value={followUpPriority}
                                                        onChange={(e) => setFollowUpPriority(e.target.value as any)}
                                                        className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 outline-none w-32"
                                                    >
                                                        <option value="High">High Priority</option>
                                                        <option value="Medium">Med Priority</option>
                                                        <option value="Low">Low Priority</option>
                                                    </BrandSelect>
                                                </div>
                                            )}
                                            <div className="flex justify-end">
                                                <button
                                                    onClick={handleSaveLog}
                                                    className="bg-primary text-white px-4 py-2 rounded-lg text-xs font-bold shadow-md hover:bg-primary-dark transition-colors flex items-center gap-2"
                                                >
                                                    <Save size={14} /> Save Log
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </VoiceBeam>
                            )}

                            {/* Timeline Activity */}
                            <div className="space-y-6 pl-2 border-l-2 border-slate-100 dark:border-slate-800 ml-2 pb-10">
                                {selectedLead.logs && selectedLead.logs.length > 0 ? (
                                    [...selectedLead.logs].reverse().map((log) => (
                                        <div key={log.id} className="relative pl-6 group">
                                            <div className="absolute -left-[5px] top-1 h-3 w-3 rounded-full border-2 border-white bg-slate-300 ring-4 ring-white dark:ring-[#1A2633] group-hover:bg-primary transition-colors"></div>
                                            <div className="flex justify-between items-start">
                                                <div>
                                                    <p className="text-[10px] font-bold text-slate-400 uppercase mb-0.5">
                                                        {new Date(log.timestamp).toLocaleDateString()} {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                    </p>
                                                    <p className="text-sm font-bold text-slate-900 dark:text-white capitalize flex items-center gap-2">
                                                        {log.type}
                                                        {log.type === 'Note' && hasPermission('leads', 'manage') && (
                                                            <div className="opacity-0 group-hover:opacity-100 transition-opacity flex space-x-1">
                                                                <button onClick={() => { setEditingLogId(log.id); setEditLogContent(log.content); }} className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded text-slate-400 hover:text-primary transition-colors">
                                                                    <span className="material-symbols-outlined text-[14px]">edit</span>
                                                                </button>
                                                                <button onClick={() => handleDeleteLog(log.id)} className="p-1 hover:bg-red-50 dark:hover:bg-red-900/20 rounded text-slate-400 hover:text-red-500 transition-colors">
                                                                    <span className="material-symbols-outlined text-[14px]">delete</span>
                                                                </button>
                                                            </div>
                                                        )}
                                                    </p>
                                                </div>
                                            </div>
                                            
                                            {editingLogId === log.id ? (
                                                <div className="mt-2">
                                                    <textarea
                                                        value={editLogContent}
                                                        onChange={(e) => setEditLogContent(e.target.value)}
                                                        className="w-full p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-sm focus:ring-1 focus:ring-primary outline-none"
                                                        rows={3}
                                                    />
                                                    <div className="flex justify-end gap-2 mt-2">
                                                        <button onClick={() => setEditingLogId(null)} className="px-3 py-1 text-xs font-bold text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg">Cancel</button>
                                                        <button onClick={() => handleUpdateLog(log.id)} disabled={!editLogContent.trim()} className="px-3 py-1 text-xs font-bold bg-primary text-white hover:bg-primary-dark rounded-lg disabled:opacity-50">Save</button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed whitespace-pre-wrap">{log.content}</p>
                                            )}
                                        </div>
                                    ))
                                ) : (
                                    <div className="pl-6 text-xs text-slate-400 italic">No activity logs recorded yet.</div>
                                )}
                            </div>
                        </div>

                        {/* Audit Trail & Staff Accountability Timeline */}
                        <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800">
                            <EntityAuditTimeline
                                entityType="lead"
                                entityId={selectedLead.id}
                            />
                        </div>
                        </>
                    )}
                    </div>
                </div>
                </div>
            )}

            {/* Modals area */}
            {isModalOpen && (
                <div className="fixed inset-0 z-[200] bg-black/50 flex items-end sm:items-center justify-center sm:p-4 backdrop-blur-sm animate-in fade-in">
                    <div className="bg-white dark:bg-[#1A2633] rounded-t-3xl sm:rounded-2xl w-full max-w-lg shadow-2xl p-6 animate-in slide-in-from-bottom-4 sm:zoom-in-95 max-h-[95vh] sm:max-h-[90vh] overflow-y-auto custom-scrollbar">
                        <div className="flex justify-between items-center mb-5 border-b border-slate-100 dark:border-slate-800 pb-4">
                            <h3 className="font-bold text-lg text-slate-900 dark:text-white">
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
                                <div className="flex items-center justify-between gap-2">
                                    <label htmlFor="lead-whatsapp-paste" className="text-xs font-black text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                                        <Sparkles size={14} aria-hidden="true" className="text-emerald-600 dark:text-emerald-400" />
                                        <span>Paste WhatsApp / Portal Message</span>
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setPasteInquiryText('');
                                            setAutoFilledFields([]);
                                        }}
                                        className="text-[11px] font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400"
                                    >
                                        Clear
                                    </button>
                                </div>
                                <textarea
                                    id="lead-whatsapp-paste"
                                    rows={3}
                                    value={pasteInquiryText}
                                    onChange={(e) => setPasteInquiryText(e.target.value)}
                                    onPaste={(e) => {
                                        const pasted = e.clipboardData.getData('text');
                                        if (pasted && !pasteInquiryText.trim()) {
                                            setTimeout(() => handleApplyWhatsAppPaste(pasted), 0);
                                        }
                                    }}
                                    placeholder='e.g. "Rahul Verma 9822012345 Kerala 5N/6D 4 adults Dec 15 budget 80k"'
                                    className="w-full bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                                />
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1" role="status" aria-live="polite">
                                        {autoFilledFields.length > 0 ? (
                                            autoFilledFields.map(field => (
                                                <span
                                                    key={field}
                                                    className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 text-[10px] font-bold"
                                                >
                                                    ✓ {field}
                                                </span>
                                            ))
                                        ) : (
                                            <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                                Extracts name, phone, destination, pax, dates &amp; budget automatically.
                                            </span>
                                        )}
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleApplyWhatsAppPaste()}
                                        className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs transition-colors shrink-0"
                                    >
                                        Auto-Fill Form
                                    </button>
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

                        <form onSubmit={handleFormSubmit} className="space-y-4">
                            <div>
                                <label htmlFor="lead-form-name" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Full Name</label>
                                <input id="lead-form-name" name="name" autoComplete="name" required placeholder="Client Name" value={leadForm.name || ''} onChange={e => setLeadForm({ ...leadForm, name: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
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
                                    <input id="lead-form-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" required placeholder="Phone Number" value={leadForm.phone || ''} onBlur={() => setIsPhoneFieldTouched(true)} onChange={e => setLeadForm({ ...leadForm, phone: e.target.value, whatsapp: leadForm.isWhatsappSame ? e.target.value : leadForm.whatsapp })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                                </div>
                                <div>
                                    <label htmlFor="lead-form-email" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Email</label>
                                    <input id="lead-form-email" name="email" type="email" autoComplete="email" required placeholder="Email Address" value={leadForm.email || ''} onChange={e => setLeadForm({ ...leadForm, email: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label htmlFor="lead-form-alt-phone" className="text-xs font-bold text-slate-500 uppercase mb-1 block">Alternate Phone</label>
                                    <input id="lead-form-alt-phone" name="altPhone" type="tel" inputMode="tel" placeholder="Alternate Number" value={leadForm.altPhone || ''} onBlur={() => setIsPhoneFieldTouched(true)} onChange={e => setLeadForm({ ...leadForm, altPhone: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                                </div>
                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <label htmlFor="lead-form-whatsapp" className="text-xs font-bold text-slate-500 uppercase block">WhatsApp Number</label>
                                        <div className="flex items-center gap-1.5">
                                            <input type="checkbox" id="lead-is-whatsapp-same" checked={leadForm.isWhatsappSame} onChange={e => {
                                                const checked = e.target.checked;
                                                setLeadForm({ 
                                                    ...leadForm, 
                                                    isWhatsappSame: checked, 
                                                    whatsapp: checked ? (leadForm.phone || '') : '' 
                                                });
                                            }} className="rounded border-slate-300 text-primary focus:ring-primary h-3.5 w-3.5" />
                                            <label htmlFor="lead-is-whatsapp-same" className="text-[10px] font-bold text-slate-400 cursor-pointer select-none">Same as Phone</label>
                                        </div>
                                    </div>
                                    <input id="lead-form-whatsapp" name="whatsapp" type="tel" inputMode="tel" placeholder="WhatsApp Number" disabled={leadForm.isWhatsappSame} value={leadForm.isWhatsappSame ? (leadForm.phone || '') : (leadForm.whatsapp || '')} onBlur={() => setIsPhoneFieldTouched(true)} onChange={e => setLeadForm({ ...leadForm, whatsapp: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary disabled:opacity-55 disabled:cursor-not-allowed" />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Residential Address</label>
                                    <input placeholder="Home Address" value={leadForm.residentialAddress || ''} onChange={e => setLeadForm({ ...leadForm, residentialAddress: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Office Address</label>
                                    <input placeholder="Work Address" value={leadForm.officeAddress || ''} onChange={e => setLeadForm({ ...leadForm, officeAddress: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Destination</label>
                                    <input required placeholder="e.g. Kyoto, Japan" value={leadForm.destination || ''} onChange={e => setLeadForm({ ...leadForm, destination: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Customer Home Location</label>
                                    <input placeholder="e.g. Mumbai, IN" value={leadForm.location || ''} onChange={e => setLeadForm({ ...leadForm, location: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Estimated Value (₹)</label>
                                    <input type="number" placeholder="0" value={leadForm.potentialValue !== undefined ? leadForm.potentialValue : ''} onChange={e => setLeadForm({ ...leadForm, potentialValue: Number(e.target.value) || 0 })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Target Budget Range (₹)</label>
                                    <input placeholder="e.g. 50,000 – 80,000" value={leadForm.budget || ''} onChange={e => setLeadForm({ ...leadForm, budget: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Trip Type</label>
                                    <BrandSelect value={leadForm.type || 'Tour'} onChange={e => setLeadForm({ ...leadForm, type: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary">
                                        {['Tour', 'Hotel', 'Car', 'Bus', 'Train', 'Flight', 'Custom Package'].map(t => <option key={t} value={t}>{t}</option>)}
                                    </BrandSelect>
                                </div>
                                <div>
                                    <div className="flex items-center justify-between mb-1">
                                        <label className="text-xs font-bold text-slate-500 uppercase block">Status</label>
                                        {isFormLeadLocked && formLinkedBooking && (
                                            <span className="flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                                <Lock size={10} /> Locked
                                            </span>
                                        )}
                                    </div>
                                    <BrandSelect 
                                        value={leadForm.status} 
                                        disabled={isFormLeadLocked}
                                        onChange={e => setLeadForm({ ...leadForm, status: e.target.value as any })} 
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
                                <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Special Preferences / Notes</label>
                                <textarea placeholder="Accommodation preferences, dietary requirements, special requests..." value={leadForm.preferences || ''} onChange={e => setLeadForm({ ...leadForm, preferences: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary h-20 resize-none" />
                            </div>
                            <div>
                                <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Travelers</label>
                                <TravelerSelector
                                    value={leadForm.travelers || '2 Adults'}
                                    onChange={(val) => setLeadForm(prev => ({ ...prev, travelers: val }))}
                                    onCountsChange={(counts) => setLeadForm(prev => ({ ...prev, paxAdult: counts.adults, paxChild: counts.children, paxInfant: counts.infants }))}
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Start Date</label>
                                    <BrandDatePicker type="date" value={leadForm.startDate || ''} onChange={e => setLeadForm({ ...leadForm, startDate: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">End Date</label>
                                    <BrandDatePicker type="date" value={leadForm.endDate || ''} onChange={e => setLeadForm({ ...leadForm, endDate: e.target.value })} className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-primary" />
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
            )}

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

            {selectedLead && (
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
            )}

            {emailModalLead && (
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
            )}
        </div>
    );
};


