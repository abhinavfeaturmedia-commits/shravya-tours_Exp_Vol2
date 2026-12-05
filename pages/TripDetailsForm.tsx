import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { api } from '../src/lib/api';
import { COMPANY_WHATSAPP } from '../src/lib/constants';
import { toast } from 'sonner';
import { BrandSelect } from '../components/ui/BrandSelect';
import { BrandDatePicker } from '../components/ui/BrandDatePicker';
import { TripConfirmationView } from '../components/trip-form/TripConfirmationView';
import { TripLiveSummaryBar } from '../components/trip-form/TripLiveSummaryBar';
import {
    formatAadhaarNumber,
    formatCouponBenefit,
    getRecommendedVehicleId,
    HOTEL_OPTIONS,
    normalizeIsoDate,
    parseSelectedTagsFromRequirements,
    POPULAR_DESTINATIONS,
    QUICK_TAGS,
    ROOM_TYPES,
    STEPS_NAV,
    toggleTagInRequirements,
    TRAVEL_MODES,
    TRIP_VIBES,
    VEHICLE_OPTIONS,
    type PassengerItem,
} from '../components/trip-form/tripFormConfig';
import {
    AlertCircle,
    ArrowLeft,
    ArrowRight,
    Building,
    Check,
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Clock,
    Edit3,
    FileText,
    MapPin,
    MessageCircle,
    Phone,
    Plus,
    RotateCcw,
    Send,
    ShieldCheck,
    Sparkles,
    Tag,
    Trash2,
    Users,
    X,
} from 'lucide-react';

const DRAFT_STORAGE_PREFIX = 'shrawello_trip_form_draft_v2_';

export const TripDetailsForm: React.FC = () => {
    const { token } = useParams<{ token: string }>();
    const [searchParams, setSearchParams] = useSearchParams();

    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [justUpdated, setJustUpdated] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [formError, setFormError] = useState<string | null>(null);
    const [liveAnnouncement, setLiveAnnouncement] = useState('');
    const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);

    // Server metadata for edit tracking
    const [serverFormSnapshot, setServerFormSnapshot] = useState<any | null>(null);
    const [serverStatus, setServerStatus] = useState<string>('Pending');
    const [submittedAt, setSubmittedAt] = useState<string | null>(null);
    const [lastEditedAt, setLastEditedAt] = useState<string | null>(null);
    const [editCount, setEditCount] = useState<number>(0);
    const [lastEditSummary, setLastEditSummary] = useState<string | null>(null);

    // Step state: 1 to 5
    const [currentStep, setCurrentStep] = useState<number>(1);
    const [expandedPaxIdx, setExpandedPaxIdx] = useState<number>(0);

    // Dynamic data from API
    const [coupons, setCoupons] = useState<any[]>([]);

    // ─── Step 1: Primary Contact Details & Trip Vibe ───
    const [salutation, setSalutation] = useState('Mr.');
    const [customerName, setCustomerName] = useState('');
    const [customerPhone, setCustomerPhone] = useState('');
    const [whatsappNumber, setWhatsappNumber] = useState('');
    const [isWhatsappSame, setIsWhatsappSame] = useState(true);
    const [customerEmail, setCustomerEmail] = useState('');
    const [dob, setDob] = useState('');
    const [residentialAddress, setResidentialAddress] = useState('');
    const [officeAddress, setOfficeAddress] = useState('');
    const [showAddressFields, setShowAddressFields] = useState(false);
    const [tripOccasion, setTripOccasion] = useState('');

    // ─── Step 2: Destinations, Travel Dates & Rooms ───
    const [destination, setDestination] = useState('');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [paxAdult, setPaxAdult] = useState(2);
    const [paxChild, setPaxChild] = useState(0);
    const [paxInfant, setPaxInfant] = useState(0);
    const [childrenAges, setChildrenAges] = useState('');
    const [roomsCount, setRoomsCount] = useState(1);
    const [roomTypePreference, setRoomTypePreference] = useState('Double Bed');
    const [pickupDropLocation, setPickupDropLocation] = useState('');

    // ─── Step 3: Trip Preferences & Comfort ───
    const [vehiclePreference, setVehiclePreference] = useState('SUV (Innova / Ertiga)');
    const [hotelPreference, setHotelPreference] = useState('3 Star');
    const [mealPlanPreference, setMealPlanPreference] = useState('MAP (Breakfast + Dinner)');
    const [foodPreference, setFoodPreference] = useState('Vegetarian');
    const [sightseeingPace, setSightseeingPace] = useState('Moderate');
    const [transportationMode, setTransportationMode] = useState('Shrawello to recommend best route');
    const [travelBudget, setTravelBudget] = useState('As per standard itinerary');
    const [flightTrainDetails, setFlightTrainDetails] = useState('');

    // ─── Step 4: Co-Travelers & Passenger Details ───
    const [passengers, setPassengers] = useState<PassengerItem[]>([
        { name: '', dob_or_age: '', gender: 'Male', aadhar_no: '', aadhar_later: false, mobile: '', relation: 'Self / Primary' },
    ]);

    // ─── Step 5: Special Requests, Notes & Perks ───
    const [specialRequirements, setSpecialRequirements] = useState('');
    const [additionalNotes, setAdditionalNotes] = useState('');
    const [selectedTags, setSelectedTags] = useState<string[]>([]);
    const [appliedCoupon, setAppliedCoupon] = useState<any | null>(null);

    // Refs for focus management & validation feedback
    const formRef = useRef<HTMLFormElement>(null);
    const stepTopRef = useRef<HTMLDivElement>(null);
    const stepHeadingRef = useRef<HTMLHeadingElement>(null);
    const errorBannerRef = useRef<HTMLDivElement>(null);
    const nameInputRef = useRef<HTMLInputElement>(null);
    const phoneInputRef = useRef<HTMLInputElement>(null);
    const destInputRef = useRef<HTMLInputElement>(null);
    const hydratedRef = useRef(false);

    const draftKey = token ? `${DRAFT_STORAGE_PREFIX}${token}` : '';

    const focusStepHeading = useCallback(() => {
        if (stepTopRef.current) {
            stepTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        requestAnimationFrame(() => {
            stepHeadingRef.current?.focus({ preventScroll: true });
        });
    }, []);

    // Hydrate form state cleanly from server record
    const applyServerFormData = useCallback((f: any, fetchedCoupons: any[] = []) => {
        setServerFormSnapshot(f);
        setServerStatus(f.status || 'Pending');
        setSubmittedAt(f.submitted_at || null);
        setLastEditedAt(f.last_edited_at || null);
        setEditCount(Number(f.edit_count || 0));
        setLastEditSummary(f.last_edit_summary || null);

        setSalutation(f.salutation || 'Mr.');
        setCustomerName(f.customer_name || '');
        setCustomerPhone(f.customer_phone || '');
        setWhatsappNumber(f.whatsapp_number || f.customer_phone || '');
        setIsWhatsappSame(f.is_whatsapp_same !== undefined ? Boolean(f.is_whatsapp_same) : true);
        setCustomerEmail(f.customer_email || '');
        setDob(f.dob ? normalizeIsoDate(f.dob) || String(f.dob) : '');
        setResidentialAddress(f.residential_address || '');
        setOfficeAddress(f.office_address || '');
        setShowAddressFields(Boolean(f.residential_address || f.office_address));
        setTripOccasion(f.trip_occasion || '');

        setDestination(f.destination || '');
        setStartDate(normalizeIsoDate(f.start_date));
        setEndDate(normalizeIsoDate(f.end_date));
        setPaxAdult(Math.max(1, Number(f.pax_adult || 2)));
        setPaxChild(Math.max(0, Number(f.pax_child || 0)));
        setPaxInfant(Math.max(0, Number(f.pax_infant || 0)));
        setChildrenAges(f.children_ages || '');
        setRoomsCount(Math.max(1, Number(f.rooms_count || 1)));
        setRoomTypePreference(f.room_type_preference || 'Double Bed');
        setPickupDropLocation(f.pickup_drop_location || '');

        setTravelBudget(f.travel_budget || 'As per standard itinerary');
        setVehiclePreference(f.vehicle_preference || 'SUV (Innova / Ertiga)');
        setHotelPreference(f.hotel_preference || '3 Star');
        setMealPlanPreference(f.meal_plan_preference || 'MAP (Breakfast + Dinner)');
        setFoodPreference(f.food_preference || 'Vegetarian');
        setSightseeingPace(f.sightseeing_pace || 'Moderate');
        setTransportationMode(f.transportation_mode || 'Shrawello to recommend best route');
        setFlightTrainDetails(f.flight_train_details || '');

        const specText = f.special_requirements || '';
        setSpecialRequirements(specText);
        setSelectedTags(parseSelectedTagsFromRequirements(specText));
        setAdditionalNotes(f.additional_notes || '');

        if (f.passengers && Array.isArray(f.passengers) && f.passengers.length > 0) {
            setPassengers(
                f.passengers.map((p: any, idx: number) => ({
                    name: p.name || '',
                    dob_or_age: p.dob_or_age || p.dob || (p.age ? String(p.age) : ''),
                    gender: p.gender || 'Male',
                    aadhar_no: p.aadhar_no || p.aadharCardNo || '',
                    aadhar_later: Boolean(p.aadhar_later),
                    mobile: p.mobile || p.phone || '',
                    relation: p.relation || (idx === 0 ? 'Self / Primary' : 'Co-Traveler'),
                }))
            );
        } else {
            setPassengers([
                {
                    name: f.customer_name || '',
                    dob_or_age: f.dob || '',
                    gender: 'Male',
                    aadhar_no: '',
                    aadhar_later: false,
                    mobile: f.customer_phone || '',
                    relation: 'Self / Primary',
                },
            ]);
        }

        if (f.applied_coupon_code) {
            const matched = fetchedCoupons.find(c => c.code === f.applied_coupon_code);
            setAppliedCoupon(
                matched || {
                    code: f.applied_coupon_code,
                    discount_type: 'Fixed',
                    discount_value: f.coupon_discount_amount || 0,
                }
            );
        } else {
            setAppliedCoupon(null);
        }
    }, []);

    // Load initial form data via token
    useEffect(() => {
        if (!token) {
            setLoadError('Missing or invalid link. Please contact Shrawello Travel Hub for a valid link.');
            setLoading(false);
            return;
        }

        const wantsEditParam = searchParams.get('edit') === '1';
        const stepParam = parseInt(searchParams.get('step') || '', 10);
        const initialTargetStep = Number.isFinite(stepParam) && stepParam >= 1 && stepParam <= 5 ? stepParam : 1;

        api.getPublicTripDetailsForm(token)
            .then(res => {
                if (!res || !res.form) {
                    setLoadError('Trip form not found or link has expired.');
                    return;
                }
                const f = res.form;
                const fetchedCoupons = res.coupons || [];
                setCoupons(fetchedCoupons);
                applyServerFormData(f, fetchedCoupons);

                const alreadySubmitted = f.status === 'Submitted' || f.status === 'Reviewed';
                let restoredDraft = false;

                // Restore local unsaved draft if user was actively filling or editing
                try {
                    const rawDraft = draftKey ? localStorage.getItem(draftKey) : null;
                    if (rawDraft) {
                        const d = JSON.parse(rawDraft);
                        if (d && (!alreadySubmitted || wantsEditParam || d.wasEditing)) {
                            if (d.salutation !== undefined) setSalutation(d.salutation);
                            if (d.customerName !== undefined) setCustomerName(d.customerName);
                            if (d.customerPhone !== undefined) setCustomerPhone(d.customerPhone);
                            if (d.whatsappNumber !== undefined) setWhatsappNumber(d.whatsappNumber);
                            if (d.isWhatsappSame !== undefined) setIsWhatsappSame(Boolean(d.isWhatsappSame));
                            if (d.customerEmail !== undefined) setCustomerEmail(d.customerEmail);
                            if (d.dob !== undefined) setDob(d.dob);
                            if (d.residentialAddress !== undefined) setResidentialAddress(d.residentialAddress);
                            if (d.officeAddress !== undefined) setOfficeAddress(d.officeAddress);
                            if (d.tripOccasion !== undefined) setTripOccasion(d.tripOccasion);
                            if (d.destination !== undefined) setDestination(d.destination);
                            if (d.startDate !== undefined) setStartDate(d.startDate);
                            if (d.endDate !== undefined) setEndDate(d.endDate);
                            if (d.paxAdult !== undefined) setPaxAdult(Math.max(1, Number(d.paxAdult)));
                            if (d.paxChild !== undefined) setPaxChild(Math.max(0, Number(d.paxChild)));
                            if (d.paxInfant !== undefined) setPaxInfant(Math.max(0, Number(d.paxInfant)));
                            if (d.childrenAges !== undefined) setChildrenAges(d.childrenAges);
                            if (d.roomsCount !== undefined) setRoomsCount(Math.max(1, Number(d.roomsCount)));
                            if (d.roomTypePreference !== undefined) setRoomTypePreference(d.roomTypePreference);
                            if (d.pickupDropLocation !== undefined) setPickupDropLocation(d.pickupDropLocation);
                            if (d.vehiclePreference !== undefined) setVehiclePreference(d.vehiclePreference);
                            if (d.hotelPreference !== undefined) setHotelPreference(d.hotelPreference);
                            if (d.mealPlanPreference !== undefined) setMealPlanPreference(d.mealPlanPreference);
                            if (d.foodPreference !== undefined) setFoodPreference(d.foodPreference);
                            if (d.sightseeingPace !== undefined) setSightseeingPace(d.sightseeingPace);
                            if (d.transportationMode !== undefined) setTransportationMode(d.transportationMode);
                            if (d.travelBudget !== undefined) setTravelBudget(d.travelBudget);
                            if (d.flightTrainDetails !== undefined) setFlightTrainDetails(d.flightTrainDetails);
                            if (Array.isArray(d.passengers) && d.passengers.length > 0) setPassengers(d.passengers);
                            if (d.specialRequirements !== undefined) {
                                setSpecialRequirements(d.specialRequirements);
                                setSelectedTags(parseSelectedTagsFromRequirements(d.specialRequirements));
                            }
                            if (d.additionalNotes !== undefined) setAdditionalNotes(d.additionalNotes);
                            if (d.appliedCoupon !== undefined) setAppliedCoupon(d.appliedCoupon);
                            if (d.currentStep && !stepParam) setCurrentStep(d.currentStep);
                            restoredDraft = true;
                        }
                    }
                } catch (_) {}

                if (alreadySubmitted) {
                    if (wantsEditParam || restoredDraft) {
                        setSubmitted(false);
                        setIsEditing(true);
                        if (initialTargetStep) setCurrentStep(initialTargetStep);
                        if (restoredDraft) {
                            toast.info('Restored your unsaved edits on this device.');
                        }
                    } else {
                        setSubmitted(true);
                        setIsEditing(false);
                    }
                } else {
                    setSubmitted(false);
                    setIsEditing(false);
                    if (initialTargetStep) setCurrentStep(initialTargetStep);
                    if (restoredDraft) {
                        toast.info('Welcome back! Your unfinished draft was restored.');
                    }
                }

                hydratedRef.current = true;
            })
            .catch(err => {
                setLoadError(err.message || 'Unable to load trip requirements form.');
            })
            .finally(() => setLoading(false));
    }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

    // Auto-save local draft while typing on Pending or Editing mode
    useEffect(() => {
        if (!hydratedRef.current || !draftKey || (submitted && !isEditing)) return;

        const timer = window.setTimeout(() => {
            try {
                localStorage.setItem(
                    draftKey,
                    JSON.stringify({
                        wasEditing: isEditing,
                        currentStep,
                        salutation,
                        customerName,
                        customerPhone,
                        whatsappNumber,
                        isWhatsappSame,
                        customerEmail,
                        dob,
                        residentialAddress,
                        officeAddress,
                        tripOccasion,
                        destination,
                        startDate,
                        endDate,
                        paxAdult,
                        paxChild,
                        paxInfant,
                        childrenAges,
                        roomsCount,
                        roomTypePreference,
                        pickupDropLocation,
                        vehiclePreference,
                        hotelPreference,
                        mealPlanPreference,
                        foodPreference,
                        sightseeingPace,
                        transportationMode,
                        travelBudget,
                        flightTrainDetails,
                        passengers,
                        specialRequirements,
                        additionalNotes,
                        appliedCoupon,
                    })
                );
                setDraftSavedAt(new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }));
            } catch (_) {}
        }, 500);

        return () => window.clearTimeout(timer);
    }, [
        draftKey, submitted, isEditing, currentStep, salutation, customerName, customerPhone,
        whatsappNumber, isWhatsappSame, customerEmail, dob, residentialAddress, officeAddress,
        tripOccasion, destination, startDate, endDate, paxAdult, paxChild, paxInfant, childrenAges,
        roomsCount, roomTypePreference, pickupDropLocation, vehiclePreference, hotelPreference,
        mealPlanPreference, foodPreference, sightseeingPace, transportationMode, travelBudget,
        flightTrainDetails, passengers, specialRequirements, additionalNotes, appliedCoupon,
    ]);

    // Keep primary passenger synced with Primary Contact name & phone
    useEffect(() => {
        if (!hydratedRef.current) return;
        if (customerName && passengers.length > 0 && (!passengers[0].name || passengers[0].relation === 'Self / Primary' || passengers[0].relation === 'Primary')) {
            setPassengers(prev => {
                const next = [...prev];
                next[0] = {
                    ...next[0],
                    name: customerName,
                    mobile: customerPhone || next[0].mobile,
                    relation: 'Self / Primary',
                };
                return next;
            });
        }
    }, [customerName, customerPhone]); // eslint-disable-line react-hooks/exhaustive-deps

    // Calculate nights & days safely without timezone drift
    const tripDuration = useMemo(() => {
        if (!startDate || !endDate) return null;
        const sParts = startDate.split('-').map(Number);
        const eParts = endDate.split('-').map(Number);
        if (sParts.length !== 3 || eParts.length !== 3) return null;
        const s = new Date(sParts[0], sParts[1] - 1, sParts[2]);
        const e = new Date(eParts[0], eParts[1] - 1, eParts[2]);
        const diffMs = e.getTime() - s.getTime();
        if (diffMs < 0) return null;
        const nights = Math.max(0, Math.round(diffMs / 86_400_000));
        return { nights, days: nights + 1 };
    }, [startDate, endDate]);

    const firstName = useMemo(() => {
        if (!customerName.trim()) return 'Traveler';
        return customerName.trim().split(' ')[0];
    }, [customerName]);

    const fullNameGreeting = useMemo(() => {
        if (!customerName.trim()) return 'Valued Traveler';
        return `${salutation} ${customerName.trim()}`;
    }, [salutation, customerName]);

    const initials = useMemo(() => {
        if (!customerName.trim()) return 'ST';
        const parts = customerName.trim().split(' ').filter(Boolean);
        if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }, [customerName]);

    const totalPaxTarget = useMemo(() => {
        return Math.max(1, Number(paxAdult || 0) + Number(paxChild || 0));
    }, [paxAdult, paxChild]);

    const suggestedRooms = useMemo(() => {
        return Math.max(1, Math.ceil(Number(paxAdult || 1) / 2));
    }, [paxAdult]);

    const recommendedVehicleId = useMemo(() => {
        return getRecommendedVehicleId(totalPaxTarget + Number(paxInfant || 0));
    }, [totalPaxTarget, paxInfant]);

    const completionPercent = useMemo(() => {
        let score = 0;
        if (customerName.trim()) score += 15;
        if (customerPhone.replace(/\D/g, '').length >= 8) score += 15;
        if (destination.trim()) score += 20;
        if (startDate) score += 15;
        if (hotelPreference && vehiclePreference) score += 15;
        if (passengers.some(p => p.name.trim())) score += 15;
        if (currentStep === 5 || submitted) score += 5;
        return Math.min(100, score);
    }, [customerName, customerPhone, destination, startDate, hotelPreference, vehiclePreference, passengers, currentStep, submitted]);

    // Sync programmatic aria-invalid & aria-describedby with :user-invalid (deferred validation)
    useEffect(() => {
        const formEl = formRef.current;
        if (!formEl || submitted) return;

        const supportsUserInvalid = typeof CSS !== 'undefined' && CSS.supports?.('selector(:user-invalid)');
        const dirtyMap = new WeakMap<Element, { interacted: boolean; blurred: boolean }>();

        const linkError = (el: HTMLElement, shown: boolean) => {
            const errorId = el.dataset.error;
            if (!errorId) return;
            const ids = (el.getAttribute('aria-describedby') || '')
                .split(/\s+/)
                .filter(id => id && id !== errorId);
            if (shown) ids.push(errorId);
            if (ids.length > 0) el.setAttribute('aria-describedby', ids.join(' '));
            else el.removeAttribute('aria-describedby');
        };

        const syncControlAria = (target: EventTarget | null, announceMsg = false) => {
            if (!(target instanceof HTMLElement)) return;
            if (!target.matches('input, select, textarea')) return;

            const ctrl = target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
            let invalid = false;

            if (supportsUserInvalid) {
                invalid = ctrl.matches(':user-invalid');
            } else {
                const st = dirtyMap.get(ctrl);
                invalid = Boolean(st?.interacted && st?.blurred && !ctrl.validity.valid);
                ctrl.classList.toggle('user-invalid-fallback', invalid);
            }

            ctrl.setAttribute('aria-invalid', invalid ? 'true' : 'false');
            linkError(ctrl, invalid);

            if (invalid && announceMsg && ctrl.dataset.error) {
                const errNode = document.getElementById(ctrl.dataset.error);
                if (errNode?.textContent) {
                    setLiveAnnouncement(errNode.textContent.trim());
                }
            }
        };

        formEl.querySelectorAll('input, select, textarea').forEach(el => {
            if (!el.hasAttribute('aria-invalid')) {
                el.setAttribute('aria-invalid', 'false');
            }
        });

        const onBlur = (e: FocusEvent) => {
            const target = e.target;
            if (!supportsUserInvalid && target instanceof HTMLElement) {
                const st = dirtyMap.get(target) || { interacted: false, blurred: false };
                st.blurred = true;
                dirtyMap.set(target, st);
            }
            syncControlAria(target, true);
        };
        const onInput = (e: Event) => {
            const target = e.target;
            if (!supportsUserInvalid && target instanceof HTMLElement) {
                const st = dirtyMap.get(target) || { interacted: false, blurred: false };
                st.interacted = true;
                dirtyMap.set(target, st);
            }
            if (target instanceof HTMLElement && target.hasAttribute('aria-invalid')) {
                syncControlAria(target, false);
            }
        };
        const onInvalid = (e: Event) => {
            const target = e.target;
            if (!supportsUserInvalid && target instanceof HTMLElement) {
                dirtyMap.set(target, { interacted: true, blurred: true });
            }
            syncControlAria(target, false);
        };

        formEl.addEventListener('blur', onBlur, true);
        formEl.addEventListener('input', onInput);
        formEl.addEventListener('change', onBlur, true);
        formEl.addEventListener('invalid', onInvalid, true);

        return () => {
            formEl.removeEventListener('blur', onBlur, true);
            formEl.removeEventListener('input', onInput);
            formEl.removeEventListener('change', onBlur, true);
            formEl.removeEventListener('invalid', onInvalid, true);
        };
    }, [currentStep, submitted, isEditing]);

    // Dynamic page title for accessibility
    useEffect(() => {
        if (submitted) {
            document.title = `Trip Summary Confirmed | Shrawello Travel Hub`;
        } else if (isEditing) {
            document.title = `Editing Trip Details (Step ${currentStep}/5) | Shrawello Travel Hub`;
        } else {
            document.title = `Trip Details Form (Step ${currentStep}/5) | Shrawello Travel Hub`;
        }
    }, [submitted, isEditing, currentStep]);

    // Enter Edit Mode from Confirmation screen
    const handleEnterEditMode = useCallback((targetStep = 1) => {
        setSubmitted(false);
        setIsEditing(true);
        setJustUpdated(false);
        setFormError(null);
        setCurrentStep(targetStep);
        setSearchParams({ edit: '1', step: String(targetStep) }, { replace: true });
        setLiveAnnouncement(`Editing mode opened at Step ${targetStep} of 5.`);
        requestAnimationFrame(() => focusStepHeading());
    }, [setSearchParams, focusStepHeading]);

    // Cancel Editing and revert unsaved changes back to saved server state
    const handleCancelEditing = () => {
        if (serverFormSnapshot) {
            applyServerFormData(serverFormSnapshot, coupons);
        }
        try {
            if (draftKey) localStorage.removeItem(draftKey);
        } catch (_) {}
        setIsEditing(false);
        setSubmitted(true);
        setFormError(null);
        setSearchParams({}, { replace: true });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        toast.info('Discarded unsaved changes. Showing your last saved trip details.');
    };

    const handleResetDraftToSaved = () => {
        if (serverFormSnapshot) {
            applyServerFormData(serverFormSnapshot, coupons);
        }
        try {
            if (draftKey) localStorage.removeItem(draftKey);
        } catch (_) {}
        toast.success('Reset fields back to your saved details.');
    };

    // Trip Vibe selector with gentle smart defaults
    const handleSelectTripVibe = (vibeId: string) => {
        if (tripOccasion === vibeId) {
            setTripOccasion('');
            return;
        }
        setTripOccasion(vibeId);
        const vibe = TRIP_VIBES.find(v => v.id === vibeId);
        if (!vibe) return;

        const appliedHints: string[] = [];
        if (vibe.suggestedPace && !isEditing) {
            setSightseeingPace(vibe.suggestedPace);
            appliedHints.push(`${vibe.suggestedPace} pace`);
        }
        if (vibe.suggestedFood && !isEditing) {
            setFoodPreference(vibe.suggestedFood);
        }
        if (vibe.suggestedTag && !selectedTags.includes(vibe.suggestedTag)) {
            const nextTags = [...selectedTags, vibe.suggestedTag];
            setSelectedTags(nextTags);
            setSpecialRequirements(prev => toggleTagInRequirements(prev, vibe.suggestedTag!, nextTags));
            appliedHints.push(vibe.suggestedTag);
        }

        if (appliedHints.length > 0) {
            toast.success(`Tailored for ${vibe.label}: ${appliedHints.join(' & ')}`);
        }
    };

    // Passenger roster management
    const handleAutoSyncPassengers = () => {
        const targetCount = totalPaxTarget;
        setPassengers(prev => {
            const next = [...prev];
            while (next.length < targetCount) {
                next.push({
                    name: '',
                    dob_or_age: '',
                    gender: 'Male',
                    aadhar_no: '',
                    aadhar_later: false,
                    mobile: '',
                    relation: `Traveler ${next.length + 1}`,
                });
            }
            return next;
        });
        setExpandedPaxIdx(Math.min(passengers.length, targetCount - 1));
        toast.success(`Prepared ${targetCount} traveler slots matching your guest count!`);
    };

    const handleAddPassenger = () => {
        setPassengers(prev => {
            const next = [
                ...prev,
                { name: '', dob_or_age: '', gender: 'Male', aadhar_no: '', aadhar_later: false, mobile: '', relation: 'Co-Traveler' },
            ];
            setExpandedPaxIdx(next.length - 1);
            return next;
        });
    };

    const handleRemovePassenger = (index: number) => {
        if (passengers.length <= 1) {
            toast.error('At least one traveler (primary guest) is required.');
            return;
        }
        setPassengers(prev => prev.filter((_, i) => i !== index));
        setExpandedPaxIdx(prev => (prev >= index ? Math.max(0, prev - 1) : prev));
    };

    const handlePassengerChange = (index: number, field: keyof PassengerItem, value: string | boolean) => {
        setPassengers(prev => {
            const next = [...prev];
            let updatedVal = value;
            if (field === 'aadhar_no' && typeof value === 'string') {
                updatedVal = formatAadhaarNumber(value);
            }
            next[index] = { ...next[index], [field]: updatedVal };
            if (field === 'aadhar_later' && value === true) {
                next[index].aadhar_no = '';
            }
            return next;
        });
    };

    const triggerValidationError = (msg: string, targetRef?: React.RefObject<HTMLInputElement | null>) => {
        setFormError(msg);
        setLiveAnnouncement(msg);
        requestAnimationFrame(() => {
            if (targetRef?.current) {
                targetRef.current.focus();
            } else {
                errorBannerRef.current?.focus();
            }
        });
    };

    const validateStep = (step: number): boolean => {
        if (step === 1) {
            if (!customerName.trim()) {
                triggerValidationError('Please enter your full name so we can personalize your trip plan.', nameInputRef);
                return false;
            }
            if (!customerPhone.trim() || customerPhone.replace(/\D/g, '').length < 8) {
                triggerValidationError('Please enter a valid 10-digit mobile number for confirmations.', phoneInputRef);
                return false;
            }
            if (customerEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())) {
                triggerValidationError('Please enter a valid email address (e.g. name@example.com) or leave it blank.');
                return false;
            }
        }
        if (step === 2) {
            if (!destination.trim()) {
                triggerValidationError('Please enter the destination(s) you wish to visit.', destInputRef);
                return false;
            }
        }
        return true;
    };

    const handleNextStep = () => {
        setFormError(null);
        if (!validateStep(currentStep)) return;
        if (currentStep < 5) {
            const nextStep = currentStep + 1;
            setCurrentStep(nextStep);
            setLiveAnnouncement(`Moved to Step ${nextStep} of 5: ${STEPS_NAV[nextStep - 1].label}`);
            focusStepHeading();
        }
    };

    const handlePrevStep = () => {
        setFormError(null);
        if (currentStep > 1) {
            const prevStep = currentStep - 1;
            setCurrentStep(prevStep);
            setLiveAnnouncement(`Returned to Step ${prevStep} of 5: ${STEPS_NAV[prevStep - 1].label}`);
            focusStepHeading();
        }
    };

    const handleJumpToStep = (targetStep: number) => {
        setFormError(null);
        if (targetStep === currentStep) return;
        if (targetStep > currentStep && !isEditing && !validateStep(currentStep)) {
            return;
        }
        setCurrentStep(targetStep);
        setLiveAnnouncement(`Opened Step ${targetStep} of 5: ${STEPS_NAV[targetStep - 1].label}`);
        focusStepHeading();
    };

    const toggleQuickTag = (tag: string) => {
        const next = selectedTags.includes(tag)
            ? selectedTags.filter(t => t !== tag)
            : [...selectedTags, tag];
        setSelectedTags(next);
        setSpecialRequirements(prev => toggleTagInRequirements(prev, tag, next));
    };

    const handleApplyCoupon = (c: any) => {
        if (appliedCoupon?.code === c.code) {
            setAppliedCoupon(null);
            toast.info(`Removed offer ${c.code}`);
        } else {
            setAppliedCoupon(c);
            toast.success(`Applied ${c.code} (${formatCouponBenefit(c)})!`);
        }
    };

    // Form submission (Initial Submit OR Save Updated Details)
    const handleSubmit = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        setFormError(null);

        if (!customerName.trim()) {
            setCurrentStep(1);
            triggerValidationError('Please enter primary contact name.', nameInputRef);
            return;
        }

        if (!customerPhone.trim() || customerPhone.replace(/\D/g, '').length < 8) {
            setCurrentStep(1);
            triggerValidationError('Please enter a valid contact mobile number.', phoneInputRef);
            return;
        }

        if (!destination.trim()) {
            setCurrentStep(2);
            triggerValidationError('Please enter your destination(s).', destInputRef);
            return;
        }

        setSubmitting(true);

        const payload = {
            salutation,
            customer_name: customerName.trim(),
            customer_phone: customerPhone.trim(),
            whatsapp_number: isWhatsappSame ? customerPhone.trim() : whatsappNumber.trim(),
            is_whatsapp_same: isWhatsappSame,
            customer_email: customerEmail.trim(),
            dob: dob || null,
            residential_address: residentialAddress.trim(),
            office_address: officeAddress.trim(),
            trip_occasion: tripOccasion || null,
            destination: destination.trim(),
            start_date: startDate || null,
            end_date: endDate || null,
            pax_adult: paxAdult,
            pax_child: paxChild,
            pax_infant: paxInfant,
            children_ages: childrenAges.trim(),
            rooms_count: roomsCount,
            room_type_preference: roomTypePreference,
            pickup_drop_location: pickupDropLocation.trim(),
            travel_budget: travelBudget.trim(),
            vehicle_preference: vehiclePreference,
            hotel_preference: hotelPreference,
            meal_plan_preference: mealPlanPreference,
            food_preference: foodPreference,
            special_requirements: specialRequirements.trim(),
            sightseeing_pace: sightseeingPace,
            transportation_mode: transportationMode,
            flight_train_details: flightTrainDetails.trim(),
            additional_notes: additionalNotes.trim(),
            passengers: passengers.filter(p => p.name.trim() !== ''),
            applied_coupon_code: appliedCoupon?.code || null,
            coupon_discount_amount: appliedCoupon?.discount_value || 0,
        };

        try {
            const res = await api.submitPublicTripDetailsForm(token!, payload);
            try {
                if (draftKey) localStorage.removeItem(draftKey);
            } catch (_) {}

            if (res?.form) {
                applyServerFormData(res.form, coupons);
            } else {
                setServerStatus('Submitted');
                if (isEditing) setEditCount(prev => prev + 1);
            }
            setJustUpdated(Boolean(res?.isUpdate ?? isEditing));
            setIsEditing(false);
            setSubmitted(true);
            setSearchParams({}, { replace: true });
            toast.success(res?.isUpdate ? 'Trip details updated successfully!' : 'Trip details submitted successfully!');
            window.scrollTo({ top: 0, behavior: 'smooth' });
        } catch (err: any) {
            triggerValidationError(err.message || 'Failed to save form. Please check your connection and try again.');
        } finally {
            setSubmitting(false);
        }
    };

    if (loading) {
        return (
            <div className="trip-form-shell bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6 font-sans">
                <div className="w-12 h-12 border-4 border-amber-500/30 border-t-amber-500 rounded-full animate-spin mb-4" aria-hidden="true" />
                <h1 className="text-base font-bold text-slate-800 dark:text-slate-100">Loading Your Travel Portal...</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Connecting securely to Shrawello Travel Hub</p>
            </div>
        );
    }

    if (loadError) {
        return (
            <div className="trip-form-shell bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6 text-center font-sans">
                <div className="w-16 h-16 rounded-full bg-red-100 dark:bg-red-950/40 text-red-600 flex items-center justify-center mb-4">
                    <AlertCircle size={32} aria-hidden="true" />
                </div>
                <h1 className="text-xl font-black text-slate-900 dark:text-white mb-2">Invalid or Expired Link</h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mb-6">{loadError}</p>
                <a
                    href={`https://wa.me/${COMPANY_WHATSAPP}?text=Hello%20Shrawello%20Travel%20Hub,%20my%20trip%20form%20link%20seems%20invalid.%20Can%20you%20help%20me?`}
                    target="_blank"
                    rel="noreferrer"
                    className="trip-tap-target inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-emerald-600 text-white font-bold text-sm shadow-md hover:bg-emerald-700 transition-colors"
                >
                    <MessageCircle size={18} aria-hidden="true" />
                    <span>Contact Support on WhatsApp</span>
                </a>
            </div>
        );
    }

    if (submitted && token) {
        return (
            <TripConfirmationView
                token={token}
                fullNameGreeting={fullNameGreeting}
                customerName={customerName}
                customerPhone={customerPhone}
                customerEmail={customerEmail}
                destination={destination}
                startDate={startDate}
                endDate={endDate}
                tripDuration={tripDuration}
                paxAdult={paxAdult}
                paxChild={paxChild}
                paxInfant={paxInfant}
                roomsCount={roomsCount}
                roomTypePreference={roomTypePreference}
                pickupDropLocation={pickupDropLocation}
                hotelPreference={hotelPreference}
                vehiclePreference={vehiclePreference}
                mealPlanPreference={mealPlanPreference}
                foodPreference={foodPreference}
                sightseeingPace={sightseeingPace}
                transportationMode={transportationMode}
                flightTrainDetails={flightTrainDetails}
                travelBudget={travelBudget}
                tripOccasion={tripOccasion}
                specialRequirements={specialRequirements}
                additionalNotes={additionalNotes}
                passengers={passengers}
                appliedCoupon={appliedCoupon}
                serverStatus={serverStatus}
                submittedAt={submittedAt}
                lastEditedAt={lastEditedAt}
                editCount={editCount}
                lastEditSummary={lastEditSummary}
                justUpdated={justUpdated}
                onEnterEditMode={handleEnterEditMode}
            />
        );
    }

    return (
        <div className="trip-form-shell bg-slate-50 dark:bg-slate-950 font-sans pb-32 sm:pb-28">
            {/* Screen Reader Polite Live Region */}
            <div className="visually-hidden" aria-live="polite" aria-atomic="true">
                {liveAnnouncement}
            </div>

            {/* Top Navigation Branding Header */}
            <header className="sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
                <div className="max-w-4xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-amber-500 to-amber-400 text-slate-950 font-black text-lg sm:text-xl flex items-center justify-center shadow-xs shrink-0">
                            S
                        </div>
                        <div className="min-w-0">
                            <span className="text-xs sm:text-sm font-black text-slate-900 dark:text-white tracking-wide uppercase flex items-center gap-1 truncate">
                                Shrawello Travel Hub
                                <CheckCircle2 size={13} className="text-emerald-500 shrink-0" aria-hidden="true" />
                            </span>
                            <span className="text-[10px] text-slate-400 font-medium block truncate">
                                Sacred Pilgrimages • Custom Holidays • Luxury Fleet
                            </span>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {draftSavedAt && (
                            <span className="hidden md:inline-flex items-center gap-1 text-[10px] font-bold text-slate-400">
                                <Check size={11} className="text-emerald-500" aria-hidden="true" />
                                Saved {draftSavedAt}
                            </span>
                        )}
                        <a
                            href={`https://wa.me/${COMPANY_WHATSAPP}?text=Hello%20Shrawello%20Concierge,%20I%20am%20filling%20out%20my%20trip%20onboarding%20form%20and%20need%20assistance.`}
                            target="_blank"
                            rel="noreferrer"
                            className="trip-tap-target inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 transition-colors shadow-2xs"
                        >
                            <MessageCircle size={15} className="text-emerald-600" aria-hidden="true" />
                            <span className="hidden sm:inline">Concierge Support</span>
                            <span className="sm:hidden">Help</span>
                        </a>
                    </div>
                </div>
            </header>

            <main className="max-w-4xl mx-auto px-3 sm:px-6 pt-4 sm:pt-7" ref={stepTopRef}>
                {/* Editing Mode Active Banner */}
                {isEditing && (
                    <div className="mb-4 p-3.5 sm:p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 text-left">
                            <Edit3 size={18} className="text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                            <div>
                                <p className="text-xs sm:text-sm font-black text-amber-950 dark:text-amber-200">
                                    Editing Your Submitted Trip Details
                                </p>
                                <p className="text-[11px] sm:text-xs text-amber-800 dark:text-amber-300/90">
                                    Jump to any step below to fix mistakes or update plans. Your same link stays active!
                                </p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            <button
                                type="button"
                                onClick={handleResetDraftToSaved}
                                className="trip-tap-target inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/80 dark:bg-slate-800 border border-amber-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-white cursor-pointer"
                            >
                                <RotateCcw size={13} aria-hidden="true" />
                                <span>Reset</span>
                            </button>
                            <button
                                type="button"
                                onClick={handleCancelEditing}
                                className="trip-tap-target inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold hover:opacity-90 cursor-pointer"
                            >
                                <X size={13} aria-hidden="true" />
                                <span>Cancel Edit</span>
                            </button>
                        </div>
                    </div>
                )}

                {/* Hero Section with Deep Personalization */}
                <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-amber-950/90 p-5 sm:p-8 text-white shadow-xl mb-5 border border-slate-800">
                    <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-2">
                            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-black uppercase tracking-wider">
                                <Sparkles size={12} className="text-amber-400" aria-hidden="true" />
                                <span>{isEditing ? 'Update Your Custom Itinerary' : 'Tailored Traveler Onboarding'}</span>
                            </div>
                            <h1 id="trip-form-main-heading" className="text-xl sm:text-3xl font-black text-white tracking-tight">
                                {isEditing ? `Updating Details for ${firstName}` : `Welcome, ${fullNameGreeting}!`}
                            </h1>
                            <p className="text-slate-300 text-xs sm:text-sm max-w-xl leading-relaxed">
                                {destination ? (
                                    <>We are tailoring your personalized journey to <strong className="text-amber-300 font-extrabold">{destination}</strong>. Confirm or adjust your preferences below in a few quick taps.</>
                                ) : (
                                    <>We are crafting your custom itinerary. Share your travel timing, stay preferences, and travelers in 5 quick steps.</>
                                )}
                            </p>
                        </div>

                        <div className="flex items-center gap-3 bg-white/10 backdrop-blur-md px-3.5 py-2.5 rounded-2xl border border-white/15 self-start sm:self-center shrink-0">
                            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-amber-500 to-amber-400 text-slate-950 font-black text-sm flex items-center justify-center shadow-md">
                                {initials}
                            </div>
                            <div>
                                <p className="text-xs font-bold text-white flex items-center gap-1">
                                    {customerName || 'Guest Traveler'}
                                    <CheckCircle2 size={12} className="text-emerald-400" aria-hidden="true" />
                                </p>
                                <p className="text-[11px] text-amber-200/90 font-mono">
                                    {customerPhone || 'Direct Inquiry'}
                                </p>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Clickable Multi-Step Progress Navigation (Mobile Snap-Scroller + Desktop Grid) */}
                <nav
                    aria-label="Trip form steps"
                    className="bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-4 border border-slate-200/80 dark:border-slate-800 shadow-xs mb-4"
                >
                    <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-[11px] font-black text-slate-600 dark:text-slate-300 uppercase tracking-wider">
                            Step {currentStep} of 5 · {STEPS_NAV[currentStep - 1].label}
                        </span>
                        <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                            {currentStep * 20}%
                        </span>
                    </div>

                    <div className="w-full bg-slate-100 dark:bg-slate-800 h-2 rounded-full overflow-hidden mb-3">
                        <div
                            className="bg-gradient-to-r from-amber-500 to-emerald-500 h-full transition-all duration-300 rounded-full"
                            style={{ width: `${(currentStep / 5) * 100}%` }}
                        />
                    </div>

                    {/* Mobile 1-Tap Scrollable Step Pills */}
                    <div className="trip-step-scroller flex sm:hidden">
                        {STEPS_NAV.map(s => {
                            const isDone = s.num < currentStep || isEditing;
                            const isCurrent = s.num === currentStep;
                            return (
                                <button
                                    key={s.num}
                                    type="button"
                                    aria-current={isCurrent ? 'step' : undefined}
                                    onClick={() => handleJumpToStep(s.num)}
                                    className={`trip-tap-target inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                        isCurrent
                                            ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-xs'
                                            : isDone
                                                ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                                : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                                    }`}
                                >
                                    <span className="size-5 rounded-full bg-white/80 dark:bg-slate-900/60 text-[10px] font-black flex items-center justify-center text-slate-900 dark:text-white">
                                        {s.num < currentStep ? <Check size={11} className="stroke-[3] text-emerald-600" aria-hidden="true" /> : s.num}
                                    </span>
                                    <span>{s.shortLabel}</span>
                                </button>
                            );
                        })}
                    </div>

                    {/* Desktop Step Tabs */}
                    <div className="hidden sm:grid grid-cols-5 gap-2">
                        {STEPS_NAV.map(s => {
                            const isDone = s.num < currentStep;
                            const isCurrent = s.num === currentStep;
                            return (
                                <button
                                    key={s.num}
                                    type="button"
                                    aria-current={isCurrent ? 'step' : undefined}
                                    onClick={() => handleJumpToStep(s.num)}
                                    className={`text-left p-2.5 rounded-xl transition-all border cursor-pointer ${
                                        isCurrent
                                            ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 dark:border-amber-700 shadow-2xs'
                                            : isDone || isEditing
                                                ? 'bg-slate-50 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700 hover:bg-slate-100'
                                                : 'border-slate-100 dark:border-slate-800 opacity-75 hover:opacity-100'
                                    }`}
                                >
                                    <div className="flex items-center gap-1.5 mb-0.5">
                                        <span className={`size-5 rounded-full text-[10px] font-black flex items-center justify-center ${
                                            isDone
                                                ? 'bg-emerald-500 text-white'
                                                : isCurrent
                                                    ? 'bg-amber-500 text-slate-950'
                                                    : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                                        }`}>
                                            {isDone ? <Check size={11} className="stroke-[3]" aria-hidden="true" /> : s.num}
                                        </span>
                                        <span className={`text-xs font-black truncate ${isCurrent ? 'text-amber-900 dark:text-amber-200' : 'text-slate-700 dark:text-slate-300'}`}>
                                            {s.label}
                                        </span>
                                    </div>
                                    <p className="text-[10px] text-slate-400 truncate pl-6">{s.sub}</p>
                                </button>
                            );
                        })}
                    </div>
                </nav>

                {/* Live Interactive Trip Preview Card */}
                <TripLiveSummaryBar
                    destination={destination}
                    tripDuration={tripDuration}
                    paxAdult={paxAdult}
                    paxChild={paxChild}
                    paxInfant={paxInfant}
                    roomsCount={roomsCount}
                    hotelPreference={hotelPreference}
                    vehiclePreference={vehiclePreference}
                    foodPreference={foodPreference}
                    tripOccasion={tripOccasion}
                    completionPercent={completionPercent}
                />

                {/* Form Error Banner */}
                {formError && (
                    <div
                        ref={errorBannerRef}
                        role="alert"
                        tabIndex={-1}
                        className="mb-5 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800/70 flex items-start gap-3 text-rose-800 dark:text-rose-200"
                    >
                        <AlertCircle size={18} className="shrink-0 text-rose-600 mt-0.5" aria-hidden="true" />
                        <div className="text-xs sm:text-sm font-semibold leading-relaxed">{formError}</div>
                    </div>
                )}

                <form ref={formRef} noValidate aria-labelledby="trip-form-main-heading" onSubmit={handleSubmit}>
                    {/* ─── STEP 1: PRIMARY INFORMATION & TRIP VIBE ─── */}
                    {currentStep === 1 && (
                        <section className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-8 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-6 animate-in fade-in duration-200">
                            <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                                <span className="text-[11px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-wider block mb-1">
                                    Step 1 of 5 • Contact & Trip Mood
                                </span>
                                <h2 ref={stepHeadingRef} tabIndex={-1} className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white focus:outline-none focus-visible:outline-2">
                                    Primary Contact & Trip Vibe
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                                    Hello {firstName}! Confirm your contact details and pick the mood of your journey.
                                </p>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                                <div className="sm:col-span-1 trip-field">
                                    <label htmlFor="tf-salutation" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                        Salutation
                                    </label>
                                    <BrandSelect
                                        id="tf-salutation"
                                        name="salutation"
                                        value={salutation}
                                        onChange={e => setSalutation(e.target.value)}
                                        labelText="Salutation"
                                        className="trip-tap-target w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-bold text-slate-900 dark:text-white"
                                    >
                                        <option value="Mr.">Mr.</option>
                                        <option value="Mrs.">Mrs.</option>
                                        <option value="Ms.">Ms.</option>
                                        <option value="Dr.">Dr.</option>
                                        <option value="Prof.">Prof.</option>
                                    </BrandSelect>
                                </div>

                                <div className="sm:col-span-3 trip-field">
                                    <label htmlFor="tf-full-name" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                        Full Name <span className="text-rose-500" aria-hidden="true">*</span>
                                    </label>
                                    <input
                                        ref={nameInputRef}
                                        id="tf-full-name"
                                        name="customer_name"
                                        type="text"
                                        required
                                        data-error="err-full-name"
                                        autoComplete="name"
                                        enterKeyHint="next"
                                        value={customerName}
                                        onChange={e => {
                                            setCustomerName(e.target.value);
                                            if (formError) setFormError(null);
                                        }}
                                        placeholder="Enter your complete name"
                                        className="trip-tap-target w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500"
                                    />
                                    <span id="err-full-name" className="trip-error-msg text-xs font-semibold text-rose-600 mt-1 items-center gap-1">
                                        Error: Please enter your full name.
                                    </span>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="trip-field">
                                    <label htmlFor="tf-phone" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                        Primary Mobile Number <span className="text-rose-500" aria-hidden="true">*</span>
                                    </label>
                                    <div className="relative">
                                        <Phone size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" aria-hidden="true" />
                                        <input
                                            ref={phoneInputRef}
                                            id="tf-phone"
                                            name="customer_phone"
                                            type="tel"
                                            inputMode="tel"
                                            autoComplete="tel"
                                            enterKeyHint="next"
                                            required
                                            minLength={8}
                                            data-error="err-phone"
                                            value={customerPhone}
                                            onChange={e => {
                                                setCustomerPhone(e.target.value);
                                                if (formError) setFormError(null);
                                            }}
                                            placeholder="e.g. 9822360000"
                                            className="trip-tap-target w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500"
                                        />
                                    </div>
                                    <span id="err-phone" className="trip-error-msg text-xs font-semibold text-rose-600 mt-1 items-center gap-1">
                                        Error: Enter a valid mobile number with at least 8 digits.
                                    </span>
                                </div>

                                <div className="trip-field">
                                    <label htmlFor="tf-email" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                        Email Address (For Vouchers & Tickets)
                                    </label>
                                    <input
                                        id="tf-email"
                                        name="customer_email"
                                        type="email"
                                        data-error="err-email"
                                        autoComplete="email"
                                        autoCorrect="off"
                                        autoCapitalize="none"
                                        spellCheck={false}
                                        enterKeyHint="next"
                                        value={customerEmail}
                                        onChange={e => setCustomerEmail(e.target.value)}
                                        placeholder="e.g. name@example.com"
                                        className="trip-tap-target w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500"
                                    />
                                    <span id="err-email" className="trip-error-msg text-xs font-semibold text-rose-600 mt-1 items-center gap-1">
                                        Error: Enter an email address like you@example.com.
                                    </span>
                                </div>
                            </div>

                            {/* WhatsApp Number Toggle */}
                            <div className="p-4 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40">
                                <label htmlFor="tf-whatsapp-same" className="trip-tap-target flex items-center gap-3 cursor-pointer select-none">
                                    <input
                                        id="tf-whatsapp-same"
                                        name="is_whatsapp_same"
                                        type="checkbox"
                                        checked={isWhatsappSame}
                                        onChange={e => setIsWhatsappSame(e.target.checked)}
                                        className="size-5 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
                                    />
                                    <span className="text-xs sm:text-sm font-bold text-emerald-950 dark:text-emerald-200">
                                        WhatsApp number is the same as my primary phone
                                    </span>
                                </label>

                                {!isWhatsappSame && (
                                    <div className="mt-3 pt-3 border-t border-emerald-200/70 dark:border-emerald-900/40">
                                        <label htmlFor="tf-whatsapp" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                            WhatsApp Number
                                        </label>
                                        <div className="relative">
                                            <MessageCircle size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-600 pointer-events-none" aria-hidden="true" />
                                            <input
                                                id="tf-whatsapp"
                                                name="whatsapp_number"
                                                type="tel"
                                                inputMode="tel"
                                                autoComplete="tel"
                                                value={whatsappNumber}
                                                onChange={e => setWhatsappNumber(e.target.value)}
                                                placeholder="e.g. 9822360000"
                                                className="trip-tap-target w-full pl-10 pr-4 py-2.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-sm font-semibold"
                                            />
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Interactive Trip Vibe Selector */}
                            <fieldset className="space-y-2.5">
                                <legend className="text-xs font-black text-slate-700 dark:text-slate-300 mb-1">
                                    What&apos;s Your Trip Vibe? <span className="font-semibold text-slate-400">(Tap one so we can tailor hotel & route suggestions)</span>
                                </legend>
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                                    {TRIP_VIBES.map(v => {
                                        const active = tripOccasion === v.id;
                                        return (
                                            <button
                                                key={v.id}
                                                type="button"
                                                aria-pressed={active}
                                                onClick={() => handleSelectTripVibe(v.id)}
                                                className={`trip-tap-target p-3 rounded-2xl text-left border transition-all cursor-pointer ${
                                                    active
                                                        ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-md scale-[1.01]'
                                                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-1 mb-0.5">
                                                    <span className="font-black text-xs sm:text-sm flex items-center gap-1.5">
                                                        <span aria-hidden="true">{v.emoji}</span>
                                                        <span>{v.label}</span>
                                                    </span>
                                                    {active && <Check size={14} className="stroke-[3] shrink-0" aria-hidden="true" />}
                                                </div>
                                                <p className={`text-[11px] leading-snug ${active ? 'text-slate-900 font-semibold' : 'text-slate-500 dark:text-slate-400'}`}>
                                                    {v.desc}
                                                </p>
                                            </button>
                                        );
                                    })}
                                </div>
                            </fieldset>

                            {/* DOB & Address Toggle */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label htmlFor="tf-dob" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                        Date of Birth (Optional — unlocks birthday perks!)
                                    </label>
                                    <BrandDatePicker
                                        id="tf-dob"
                                        name="dob"
                                        value={dob}
                                        onChange={e => setDob(e.target.value)}
                                        labelText="Date of Birth"
                                        className="trip-tap-target w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                                    />
                                </div>

                                <div className="flex items-end">
                                    <button
                                        type="button"
                                        aria-expanded={showAddressFields}
                                        onClick={() => setShowAddressFields(!showAddressFields)}
                                        className="trip-tap-target w-full py-2.5 px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                                    >
                                        <Building size={15} className="text-amber-500 shrink-0" aria-hidden="true" />
                                        <span>{showAddressFields ? 'Hide Address Details' : '+ Add Residential / Office Address'}</span>
                                    </button>
                                </div>
                            </div>

                            {showAddressFields && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 animate-in fade-in">
                                    <div>
                                        <label htmlFor="tf-res-address" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                            Residential Address
                                        </label>
                                        <textarea
                                            id="tf-res-address"
                                            name="residential_address"
                                            rows={2}
                                            autoComplete="street-address"
                                            value={residentialAddress}
                                            onChange={e => setResidentialAddress(e.target.value)}
                                            placeholder="House / Flat No., Society, City, Pincode"
                                            className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="tf-office-address" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                            Office / Company Address (For GST Invoices)
                                        </label>
                                        <textarea
                                            id="tf-office-address"
                                            name="office_address"
                                            rows={2}
                                            value={officeAddress}
                                            onChange={e => setOfficeAddress(e.target.value)}
                                            placeholder="Company name, office location (optional)"
                                            className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                                        />
                                    </div>
                                </div>
                            )}
                        </section>
                    )}

                    {/* ─── STEP 2: DESTINATIONS, TRAVEL DATES & ROOMS ─── */}
                    {currentStep === 2 && (
                        <section className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-8 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-6 animate-in fade-in duration-200">
                            <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                                <span className="text-[11px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-wider block mb-1">
                                    Step 2 of 5 • Destinations & Timing
                                </span>
                                <h2 ref={stepHeadingRef} tabIndex={-1} className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white focus:outline-none focus-visible:outline-2">
                                    Where &amp; When Would You Like to Go?
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                                    Pick your destination, travel dates, headcount, and room setup.
                                </p>
                            </div>

                            <div className="trip-field">
                                <label htmlFor="tf-destination" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                    Preferred Destination(s) <span className="text-rose-500" aria-hidden="true">*</span>
                                </label>
                                <div className="relative">
                                    <MapPin size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-500 pointer-events-none" aria-hidden="true" />
                                    <input
                                        ref={destInputRef}
                                        id="tf-destination"
                                        name="destination"
                                        type="text"
                                        required
                                        data-error="err-destination"
                                        enterKeyHint="next"
                                        value={destination}
                                        onChange={e => {
                                            setDestination(e.target.value);
                                            if (formError) setFormError(null);
                                        }}
                                        placeholder="e.g. Kerala (Munnar, Alleppey) OR Varanasi, Ayodhya"
                                        className="trip-tap-target w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white focus:ring-2 focus:ring-amber-500"
                                    />
                                </div>
                                <span id="err-destination" className="trip-error-msg text-xs font-semibold text-rose-600 mt-1 items-center gap-1">
                                    Error: Please enter at least one destination.
                                </span>
                                <div className="flex items-center gap-2 flex-wrap mt-2.5">
                                    <span className="text-[11px] text-slate-500 font-bold uppercase tracking-wider">Popular:</span>
                                    {POPULAR_DESTINATIONS.map(d => (
                                        <button
                                            key={d}
                                            type="button"
                                            onClick={() => setDestination(d)}
                                            className={`trip-tap-target px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                                                destination === d
                                                    ? 'bg-amber-500 text-slate-950 border-amber-500'
                                                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-amber-100'
                                            }`}
                                        >
                                            + {d}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Travel Dates */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label htmlFor="tf-start-date" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                        Departure Date (Start of Trip)
                                    </label>
                                    <BrandDatePicker
                                        id="tf-start-date"
                                        name="start_date"
                                        value={startDate}
                                        onChange={e => setStartDate(e.target.value)}
                                        labelText="Departure Date"
                                        className="trip-tap-target w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                                    />
                                </div>

                                <div>
                                    <label htmlFor="tf-end-date" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                        Return Date (End of Trip)
                                    </label>
                                    <BrandDatePicker
                                        id="tf-end-date"
                                        name="end_date"
                                        value={endDate}
                                        min={startDate || undefined}
                                        onChange={e => setEndDate(e.target.value)}
                                        labelText="Return Date"
                                        className="trip-tap-target w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                                    />
                                </div>
                            </div>

                            {tripDuration && (
                                <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 flex items-center justify-between text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-300">
                                    <span className="flex items-center gap-2">
                                        <Clock size={16} className="text-amber-600" aria-hidden="true" />
                                        <span>Trip Duration:</span>
                                    </span>
                                    <span className="px-3 py-1 rounded-full bg-amber-200/70 dark:bg-amber-800/60 font-black text-amber-950 dark:text-amber-100">
                                        {tripDuration.nights} Nights &amp; {tripDuration.days} Days
                                    </span>
                                </div>
                            )}

                            {/* Travelers Counters (44px+ Thumb Targets) */}
                            <fieldset className="space-y-3">
                                <legend className="text-xs font-black text-slate-700 dark:text-slate-300 mb-1">
                                    Number of Travelers
                                </legend>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    {/* Adults */}
                                    <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between">
                                        <div>
                                            <p className="text-sm font-black text-slate-900 dark:text-white">Adults</p>
                                            <p className="text-[11px] text-slate-500">Age 12+ yrs</p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                aria-label="Decrease adults"
                                                onClick={() => setPaxAdult(Math.max(1, paxAdult - 1))}
                                                className="trip-tap-target rounded-xl bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 flex items-center justify-center font-black text-base text-slate-800 dark:text-slate-100 hover:bg-slate-100 cursor-pointer"
                                            >
                                                −
                                            </button>
                                            <span className="font-black text-base text-slate-900 dark:text-white min-w-6 text-center" aria-live="polite">{paxAdult}</span>
                                            <button
                                                type="button"
                                                aria-label="Increase adults"
                                                onClick={() => setPaxAdult(paxAdult + 1)}
                                                className="trip-tap-target rounded-xl bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 flex items-center justify-center font-black text-base text-slate-800 dark:text-slate-100 hover:bg-slate-100 cursor-pointer"
                                            >
                                                +
                                            </button>
                                        </div>
                                    </div>

                                    {/* Children */}
                                    <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between">
                                        <div>
                                            <p className="text-sm font-black text-slate-900 dark:text-white">Children</p>
                                            <p className="text-[11px] text-slate-500">Age 5–11 yrs</p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                aria-label="Decrease children"
                                                onClick={() => setPaxChild(Math.max(0, paxChild - 1))}
                                                className="trip-tap-target rounded-xl bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 flex items-center justify-center font-black text-base text-slate-800 dark:text-slate-100 hover:bg-slate-100 cursor-pointer"
                                            >
                                                −
                                            </button>
                                            <span className="font-black text-base text-slate-900 dark:text-white min-w-6 text-center" aria-live="polite">{paxChild}</span>
                                            <button
                                                type="button"
                                                aria-label="Increase children"
                                                onClick={() => setPaxChild(paxChild + 1)}
                                                className="trip-tap-target rounded-xl bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 flex items-center justify-center font-black text-base text-slate-800 dark:text-slate-100 hover:bg-slate-100 cursor-pointer"
                                            >
                                                +
                                            </button>
                                        </div>
                                    </div>

                                    {/* Infants */}
                                    <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between">
                                        <div>
                                            <p className="text-sm font-black text-slate-900 dark:text-white">Infants</p>
                                            <p className="text-[11px] text-slate-500">Below 5 yrs</p>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                aria-label="Decrease infants"
                                                onClick={() => setPaxInfant(Math.max(0, paxInfant - 1))}
                                                className="trip-tap-target rounded-xl bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 flex items-center justify-center font-black text-base text-slate-800 dark:text-slate-100 hover:bg-slate-100 cursor-pointer"
                                            >
                                                −
                                            </button>
                                            <span className="font-black text-base text-slate-900 dark:text-white min-w-6 text-center" aria-live="polite">{paxInfant}</span>
                                            <button
                                                type="button"
                                                aria-label="Increase infants"
                                                onClick={() => setPaxInfant(paxInfant + 1)}
                                                className="trip-tap-target rounded-xl bg-white dark:bg-slate-700 border border-slate-300 dark:border-slate-600 flex items-center justify-center font-black text-base text-slate-800 dark:text-slate-100 hover:bg-slate-100 cursor-pointer"
                                            >
                                                +
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {paxChild > 0 && (
                                    <div className="pt-1">
                                        <label htmlFor="tf-children-ages" className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1.5">
                                            Children Ages (comma separated, e.g. 6, 9)
                                        </label>
                                        <input
                                            id="tf-children-ages"
                                            name="children_ages"
                                            type="text"
                                            value={childrenAges}
                                            onChange={e => setChildrenAges(e.target.value)}
                                            placeholder="e.g. 6, 9"
                                            className="trip-tap-target w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold"
                                        />
                                    </div>
                                )}
                            </fieldset>

                            {/* Rooms Count + Smart Suggestion Chip & Pickup/Drop */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                                        <span className="text-xs font-black text-slate-700 dark:text-slate-300">
                                            Number of Rooms Required
                                        </span>
                                        {roomsCount !== suggestedRooms && (
                                            <button
                                                type="button"
                                                onClick={() => setRoomsCount(suggestedRooms)}
                                                className="px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[11px] font-bold hover:bg-amber-200 cursor-pointer"
                                            >
                                                Suggested: {suggestedRooms} {suggestedRooms === 1 ? 'Room' : 'Rooms'}
                                            </button>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <button
                                            type="button"
                                            aria-label="Decrease rooms"
                                            onClick={() => setRoomsCount(Math.max(1, roomsCount - 1))}
                                            className="trip-tap-target rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 flex items-center justify-center font-black text-base text-slate-700 dark:text-slate-200 cursor-pointer"
                                        >
                                            −
                                        </button>
                                        <span className="font-black text-base text-slate-900 dark:text-white min-w-20 text-center">
                                            {roomsCount} {roomsCount === 1 ? 'Room' : 'Rooms'}
                                        </span>
                                        <button
                                            type="button"
                                            aria-label="Increase rooms"
                                            onClick={() => setRoomsCount(roomsCount + 1)}
                                            className="trip-tap-target rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 flex items-center justify-center font-black text-base text-slate-700 dark:text-slate-200 cursor-pointer"
                                        >
                                            +
                                        </button>
                                    </div>
                                </div>

                                <div>
                                    <label htmlFor="tf-pickup-drop" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                        Pickup &amp; Drop Location
                                    </label>
                                    <input
                                        id="tf-pickup-drop"
                                        name="pickup_drop_location"
                                        type="text"
                                        enterKeyHint="next"
                                        value={pickupDropLocation}
                                        onChange={e => setPickupDropLocation(e.target.value)}
                                        placeholder="e.g. Pune Airport OR Varanasi Railway Station"
                                        className="trip-tap-target w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                                    />
                                </div>
                            </div>

                            {/* Room Bed Type Visual Selector (newly exposed!) */}
                            <fieldset className="space-y-2">
                                <legend className="text-xs font-black text-slate-700 dark:text-slate-300">
                                    Room Bed Setup Preference
                                </legend>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                    {ROOM_TYPES.map(rt => {
                                        const active = roomTypePreference === rt.id;
                                        return (
                                            <button
                                                key={rt.id}
                                                type="button"
                                                aria-pressed={active}
                                                onClick={() => setRoomTypePreference(rt.id)}
                                                className={`trip-tap-target p-3 rounded-2xl text-left border transition-all cursor-pointer ${
                                                    active
                                                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500 dark:text-slate-950 dark:border-amber-500 shadow-sm'
                                                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                                                }`}
                                            >
                                                <p className="font-black text-xs">{rt.label}</p>
                                                <p className={`text-[10px] mt-0.5 ${active ? 'opacity-80' : 'text-slate-400'}`}>
                                                    {rt.desc}
                                                </p>
                                            </button>
                                        );
                                    })}
                                </div>
                            </fieldset>
                        </section>
                    )}

                    {/* ─── STEP 3: TRIP PREFERENCES & COMFORT ─── */}
                    {currentStep === 3 && (
                        <section className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-8 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-6 animate-in fade-in duration-200">
                            <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                                <span className="text-[11px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-wider block mb-1">
                                    Step 3 of 5 • Comfort &amp; Experience
                                </span>
                                <h2 ref={stepHeadingRef} tabIndex={-1} className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white focus:outline-none focus-visible:outline-2">
                                    Hotels, Vehicles &amp; Dining Style
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                                    Customize your hotel tier, cab comfort, meals, and travel mode.
                                </p>
                            </div>

                            {/* Hotel Preference */}
                            <fieldset className="space-y-2">
                                <legend className="text-xs font-black text-slate-700 dark:text-slate-300">
                                    Hotel Category Preference
                                </legend>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                    {HOTEL_OPTIONS.map(h => {
                                        const active = hotelPreference === h.id;
                                        return (
                                            <button
                                                key={h.id}
                                                type="button"
                                                aria-pressed={active}
                                                onClick={() => setHotelPreference(h.id)}
                                                className={`trip-tap-target p-3.5 rounded-2xl text-left border transition-all cursor-pointer ${
                                                    active
                                                        ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-md scale-[1.01]'
                                                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700 hover:bg-slate-100'
                                                }`}
                                            >
                                                <p className="font-black text-xs sm:text-sm">{h.label}</p>
                                                <p className={`text-[11px] mt-0.5 ${active ? 'text-slate-900 font-semibold' : 'text-slate-400'}`}>
                                                    {h.desc}
                                                </p>
                                            </button>
                                        );
                                    })}
                                </div>
                            </fieldset>

                            {/* Vehicle Preference with Smart Best-Fit Badge */}
                            <fieldset className="space-y-2">
                                <legend className="text-xs font-black text-slate-700 dark:text-slate-300">
                                    Preferred Vehicle Type <span className="font-semibold text-slate-400">(for {totalPaxTarget} guest{totalPaxTarget > 1 ? 's' : ''})</span>
                                </legend>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                    {VEHICLE_OPTIONS.map(v => {
                                        const active = vehiclePreference === v.id;
                                        const isBestFit = v.id === recommendedVehicleId;
                                        return (
                                            <button
                                                key={v.id}
                                                type="button"
                                                aria-pressed={active}
                                                onClick={() => setVehiclePreference(v.id)}
                                                className={`trip-tap-target p-3.5 rounded-2xl text-left border transition-all cursor-pointer relative ${
                                                    active
                                                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-amber-500 dark:text-slate-950 dark:border-amber-500 shadow-md'
                                                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700 hover:bg-slate-100'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between gap-2 mb-1">
                                                    <span className="font-black text-xs sm:text-sm">{v.label}</span>
                                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-700/70 text-current shrink-0">
                                                        {v.sub}
                                                    </span>
                                                </div>
                                                <div className="flex items-center justify-between gap-2">
                                                    <p className={`text-[11px] ${active ? 'opacity-85' : 'text-slate-400'}`}>{v.desc}</p>
                                                    {isBestFit && (
                                                        <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500 text-white shrink-0">
                                                            Best Fit
                                                        </span>
                                                    )}
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </fieldset>

                            {/* Meal Plan & Food Preference */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label htmlFor="tf-meal-plan" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                        Meal Plan Preference
                                    </label>
                                    <BrandSelect
                                        id="tf-meal-plan"
                                        name="meal_plan_preference"
                                        value={mealPlanPreference}
                                        onChange={e => setMealPlanPreference(e.target.value)}
                                        labelText="Meal Plan Preference"
                                        className="trip-tap-target w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                                    >
                                        <option value="CP (Breakfast Only)">CP (Only Breakfast)</option>
                                        <option value="MAP (Breakfast + Dinner)">MAP (Breakfast + Dinner - Recommended)</option>
                                        <option value="AP (All Meals - B/L/D)">AP (All Meals - Breakfast + Lunch + Dinner)</option>
                                        <option value="EP (Room Only - No Meals)">EP (Room Only - No Meals)</option>
                                    </BrandSelect>
                                </div>

                                <div>
                                    <label htmlFor="tf-food-pref" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                        Food Dietary Preference
                                    </label>
                                    <BrandSelect
                                        id="tf-food-pref"
                                        name="food_preference"
                                        value={foodPreference}
                                        onChange={e => setFoodPreference(e.target.value)}
                                        labelText="Food Dietary Preference"
                                        className="trip-tap-target w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                                    >
                                        <option value="Vegetarian">Pure Vegetarian</option>
                                        <option value="Jain (No Onion / Garlic)">Pure Jain (No onion / garlic / tubers)</option>
                                        <option value="Non-Vegetarian">Non-Vegetarian</option>
                                        <option value="Halal">Halal</option>
                                        <option value="Vegan">Vegan</option>
                                        <option value="Special Dietary Requirements">Special Dietary Requirements</option>
                                    </BrandSelect>
                                </div>
                            </div>

                            {/* Sightseeing Pace & Budget */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label htmlFor="tf-pace" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                        Preferred Sightseeing Pace
                                    </label>
                                    <BrandSelect
                                        id="tf-pace"
                                        name="sightseeing_pace"
                                        value={sightseeingPace}
                                        onChange={e => setSightseeingPace(e.target.value)}
                                        labelText="Preferred Sightseeing Pace"
                                        className="trip-tap-target w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                                    >
                                        <option value="Leisure">Leisure (Relaxed, easy mornings, free time)</option>
                                        <option value="Moderate">Moderate (Balanced sightseeing &amp; relaxation)</option>
                                        <option value="Fast">Fast-Paced (Cover maximum temples &amp; attractions)</option>
                                    </BrandSelect>
                                </div>

                                <div>
                                    <label htmlFor="tf-budget" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                        Travel Budget Range
                                    </label>
                                    <input
                                        id="tf-budget"
                                        name="travel_budget"
                                        type="text"
                                        enterKeyHint="next"
                                        value={travelBudget}
                                        onChange={e => setTravelBudget(e.target.value)}
                                        placeholder="e.g. As per best itinerary OR ₹30,000 per person"
                                        className="trip-tap-target w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                                    />
                                </div>
                            </div>

                            {/* Arrival / Travel Mode + Flight/Train details */}
                            <fieldset className="space-y-2.5">
                                <legend className="text-xs font-black text-slate-700 dark:text-slate-300">
                                    How Will You Reach the Starting City?
                                </legend>
                                <div className="flex flex-wrap gap-2">
                                    {TRAVEL_MODES.map(tm => {
                                        const active = transportationMode === tm.id;
                                        return (
                                            <button
                                                key={tm.id}
                                                type="button"
                                                aria-pressed={active}
                                                onClick={() => setTransportationMode(tm.id)}
                                                className={`trip-tap-target px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                                    active
                                                        ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-2xs'
                                                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100'
                                                }`}
                                            >
                                                {tm.label}
                                            </button>
                                        );
                                    })}
                                </div>

                                <div className="pt-1">
                                    <label htmlFor="tf-flight-train" className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1.5">
                                        Flight / Train Details (if already booked, or write &ldquo;Shrawello to book&rdquo;)
                                    </label>
                                    <input
                                        id="tf-flight-train"
                                        name="flight_train_details"
                                        type="text"
                                        enterKeyHint="next"
                                        value={flightTrainDetails}
                                        onChange={e => setFlightTrainDetails(e.target.value)}
                                        placeholder="e.g. Flight 6E-204 arriving Varanasi at 11:30 AM OR Shrawello to book tickets"
                                        className="trip-tap-target w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                                    />
                                </div>
                            </fieldset>
                        </section>
                    )}

                    {/* ─── STEP 4: CO-TRAVELERS & PASSENGER DETAILS ─── */}
                    {currentStep === 4 && (
                        <section className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-8 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-5 animate-in fade-in duration-200">
                            <div className="border-b border-slate-100 dark:border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div>
                                    <span className="text-[11px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-wider block mb-1">
                                        Step 4 of 5 • Co-Traveler Roster
                                    </span>
                                    <h2 ref={stepHeadingRef} tabIndex={-1} className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white focus:outline-none focus-visible:outline-2">
                                        Who is Traveling with You, {firstName}?
                                    </h2>
                                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                                        Add traveler names and ages for room allocations and permits.
                                    </p>
                                </div>

                                <button
                                    type="button"
                                    onClick={handleAutoSyncPassengers}
                                    className="trip-tap-target inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 hover:bg-amber-100 transition-colors shrink-0 cursor-pointer"
                                >
                                    <Sparkles size={14} className="text-amber-600" aria-hidden="true" />
                                    <span>Auto-create {totalPaxTarget} slots</span>
                                </button>
                            </div>

                            {/* Aadhaar Privacy & Flexibility Trust Banner */}
                            <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-800/60 flex items-start gap-2.5 text-xs text-blue-900 dark:text-blue-200">
                                <ShieldCheck size={18} className="text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
                                <span>
                                    <strong>Don&apos;t have everyone&apos;s Aadhaar handy right now?</strong> No stress! Toggle <em>&ldquo;Share ID later&rdquo;</em> on any card, submit now, and update anytime using this same link.
                                </span>
                            </div>

                            {/* Collapsible Co-Traveler Cards */}
                            <div className="space-y-3">
                                {passengers.map((p, idx) => {
                                    const isOpen = expandedPaxIdx === idx || passengers.length === 1;
                                    const summaryBits = [
                                        p.dob_or_age || null,
                                        p.gender || null,
                                        p.relation || null,
                                        p.aadhar_later ? 'ID later' : p.aadhar_no ? 'ID added' : null,
                                    ].filter(Boolean);

                                    return (
                                        <div
                                            key={idx}
                                            className="rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80 overflow-hidden text-left"
                                        >
                                            <div className="px-4 py-3 flex items-center justify-between gap-2">
                                                <button
                                                    type="button"
                                                    aria-expanded={isOpen}
                                                    onClick={() => setExpandedPaxIdx(isOpen && passengers.length > 1 ? -1 : idx)}
                                                    className="trip-tap-target flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer"
                                                >
                                                    <span className="size-7 rounded-lg bg-amber-500 text-slate-950 font-black text-xs flex items-center justify-center shrink-0">
                                                        {idx + 1}
                                                    </span>
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                                                            {p.name.trim() || (idx === 0 ? 'Primary Traveler (Self)' : `Co-Traveler #${idx + 1}`)}
                                                        </p>
                                                        {!isOpen && summaryBits.length > 0 && (
                                                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                                                {summaryBits.join(' · ')}
                                                            </p>
                                                        )}
                                                    </div>
                                                    {passengers.length > 1 && (
                                                        <span className="text-xs font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1 shrink-0">
                                                            {isOpen ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
                                                        </span>
                                                    )}
                                                </button>

                                                {passengers.length > 1 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRemovePassenger(idx)}
                                                        aria-label={`Remove traveler ${idx + 1}`}
                                                        className="trip-tap-target rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                                                    >
                                                        <Trash2 size={15} aria-hidden="true" />
                                                    </button>
                                                )}
                                            </div>

                                            {isOpen && (
                                                <div className="px-4 pb-4 pt-2 border-t border-slate-200/70 dark:border-slate-700/60 space-y-3">
                                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                                        <div className="sm:col-span-2">
                                                            <label htmlFor={`pax-name-${idx}`} className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                                                                Full Name
                                                            </label>
                                                            <input
                                                                id={`pax-name-${idx}`}
                                                                name={`pax_name_${idx}`}
                                                                type="text"
                                                                value={p.name}
                                                                onChange={e => handlePassengerChange(idx, 'name', e.target.value)}
                                                                placeholder="Traveler full legal name"
                                                                className="trip-tap-target w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold"
                                                            />
                                                        </div>

                                                        <div>
                                                            <label htmlFor={`pax-age-${idx}`} className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                                                                Age or Date of Birth
                                                            </label>
                                                            <input
                                                                id={`pax-age-${idx}`}
                                                                name={`pax_age_${idx}`}
                                                                type="text"
                                                                value={p.dob_or_age}
                                                                onChange={e => handlePassengerChange(idx, 'dob_or_age', e.target.value)}
                                                                placeholder="e.g. 34 yrs or 1990-10-15"
                                                                className="trip-tap-target w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold"
                                                            />
                                                        </div>
                                                    </div>

                                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                                        <div>
                                                            <label htmlFor={`pax-gender-${idx}`} className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                                                                Gender
                                                            </label>
                                                            <BrandSelect
                                                                id={`pax-gender-${idx}`}
                                                                name={`pax_gender_${idx}`}
                                                                value={p.gender}
                                                                onChange={e => handlePassengerChange(idx, 'gender', e.target.value)}
                                                                labelText="Passenger Gender"
                                                                className="trip-tap-target w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-900 dark:text-white"
                                                            >
                                                                <option value="Male">Male</option>
                                                                <option value="Female">Female</option>
                                                                <option value="Child">Child</option>
                                                                <option value="Other">Other</option>
                                                            </BrandSelect>
                                                        </div>

                                                        <div>
                                                            <label htmlFor={`pax-relation-${idx}`} className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                                                                Relationship
                                                            </label>
                                                            <BrandSelect
                                                                id={`pax-relation-${idx}`}
                                                                name={`pax_relation_${idx}`}
                                                                value={p.relation}
                                                                onChange={e => handlePassengerChange(idx, 'relation', e.target.value)}
                                                                labelText="Passenger Relationship"
                                                                className="trip-tap-target w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold text-slate-900 dark:text-white"
                                                            >
                                                                <option value="Self / Primary">Self / Primary</option>
                                                                <option value="Spouse">Spouse</option>
                                                                <option value="Child">Child</option>
                                                                <option value="Parent">Parent</option>
                                                                <option value="Friend">Friend</option>
                                                                <option value="Relative">Relative</option>
                                                                <option value="Colleague">Colleague</option>
                                                            </BrandSelect>
                                                        </div>

                                                        <div>
                                                            <label htmlFor={`pax-mobile-${idx}`} className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                                                                Mobile No. (Optional)
                                                            </label>
                                                            <input
                                                                id={`pax-mobile-${idx}`}
                                                                name={`pax_mobile_${idx}`}
                                                                type="tel"
                                                                inputMode="tel"
                                                                value={p.mobile}
                                                                onChange={e => handlePassengerChange(idx, 'mobile', e.target.value)}
                                                                placeholder="10-digit mobile"
                                                                className="trip-tap-target w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold"
                                                            />
                                                        </div>
                                                    </div>

                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                                                        <div>
                                                            <label htmlFor={`pax-aadhar-${idx}`} className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                                                                Aadhaar Card No. (Optional)
                                                            </label>
                                                            <input
                                                                id={`pax-aadhar-${idx}`}
                                                                name={`pax_aadhar_${idx}`}
                                                                type="text"
                                                                inputMode="numeric"
                                                                disabled={Boolean(p.aadhar_later)}
                                                                value={p.aadhar_later ? '' : p.aadhar_no}
                                                                onChange={e => handlePassengerChange(idx, 'aadhar_no', e.target.value)}
                                                                placeholder={p.aadhar_later ? 'Marked as share later' : 'XXXX XXXX XXXX'}
                                                                className="trip-tap-target w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-semibold font-mono disabled:opacity-60"
                                                            />
                                                        </div>

                                                        <label
                                                            htmlFor={`pax-aadhar-later-${idx}`}
                                                            className="trip-tap-target flex items-center gap-2.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer select-none"
                                                        >
                                                            <input
                                                                id={`pax-aadhar-later-${idx}`}
                                                                name={`pax_aadhar_later_${idx}`}
                                                                type="checkbox"
                                                                checked={Boolean(p.aadhar_later)}
                                                                onChange={e => handlePassengerChange(idx, 'aadhar_later', e.target.checked)}
                                                                className="size-5 rounded text-amber-600 focus:ring-amber-500 cursor-pointer shrink-0"
                                                            />
                                                            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                                                I&apos;ll share Aadhaar later
                                                            </span>
                                                        </label>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            <button
                                type="button"
                                onClick={handleAddPassenger}
                                className="trip-tap-target w-full py-3 rounded-2xl border-2 border-dashed border-amber-300 dark:border-amber-700/60 text-amber-800 dark:text-amber-300 font-bold text-sm flex items-center justify-center gap-2 hover:bg-amber-50 dark:hover:bg-amber-950/20 transition-colors cursor-pointer"
                            >
                                <Plus size={16} aria-hidden="true" />
                                <span>Add Another Traveler</span>
                            </button>
                        </section>
                    )}

                    {/* ─── STEP 5: SPECIAL REQUESTS, PERKS & FINAL REVIEW ─── */}
                    {currentStep === 5 && (
                        <section className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-8 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-6 animate-in fade-in duration-200">
                            <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                                <span className="text-[11px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-wider block mb-1">
                                    Step 5 of 5 • Special Requests &amp; Review
                                </span>
                                <h2 ref={stepHeadingRef} tabIndex={-1} className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white focus:outline-none focus-visible:outline-2">
                                    {isEditing ? 'Review & Save Your Updates' : 'Exclusive Perks & Final Review'}
                                </h2>
                                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                                    Pick celebrations or accessibility tags, claim an offer, and double-check your details.
                                </p>
                            </div>

                            {/* Quick Special Requirements */}
                            <fieldset className="space-y-3">
                                <legend className="text-xs font-black text-slate-700 dark:text-slate-300">
                                    Quick Special Requirements (Tap all that apply)
                                </legend>
                                <div className="flex flex-wrap gap-2">
                                    {QUICK_TAGS.map(t => {
                                        const active = selectedTags.includes(t.label);
                                        const Icon = t.icon;
                                        return (
                                            <button
                                                key={t.label}
                                                type="button"
                                                aria-pressed={active}
                                                onClick={() => toggleQuickTag(t.label)}
                                                className={`trip-tap-target px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                                                    active
                                                        ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-xs'
                                                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                                                }`}
                                            >
                                                <Icon size={14} aria-hidden="true" />
                                                <span>{t.label}</span>
                                                {active && <Check size={13} className="stroke-[3]" aria-hidden="true" />}
                                            </button>
                                        );
                                    })}
                                </div>

                                <div>
                                    <label htmlFor="tf-special-req" className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1.5">
                                        Detailed Special Requirements
                                    </label>
                                    <textarea
                                        id="tf-special-req"
                                        name="special_requirements"
                                        rows={3}
                                        value={specialRequirements}
                                        onChange={e => {
                                            setSpecialRequirements(e.target.value);
                                            setSelectedTags(parseSelectedTagsFromRequirements(e.target.value));
                                        }}
                                        placeholder="e.g. Need ground floor room for elderly parents, early morning temple darshan assistance..."
                                        className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                                    />
                                </div>
                            </fieldset>

                            {/* Additional Notes / Dream Wishlist (newly exposed!) */}
                            <div>
                                <label htmlFor="tf-additional-notes" className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                                    Anything Else We Should Know? (Must-visit spots, surprises, or questions)
                                </label>
                                <textarea
                                    id="tf-additional-notes"
                                    name="additional_notes"
                                    rows={2}
                                    enterKeyHint="done"
                                    value={additionalNotes}
                                    onChange={e => setAdditionalNotes(e.target.value)}
                                    placeholder="e.g. We definitely want a boat ride at sunset, or please suggest 2 hotel options..."
                                    className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                                />
                            </div>

                            {/* Exclusive Promotional Perks & Coupons */}
                            {coupons.length > 0 && (
                                <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-amber-50/70 to-emerald-50/50 dark:from-slate-800 dark:to-slate-850 border border-amber-200/70 dark:border-slate-700">
                                    <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                                        <div className="flex items-center gap-2">
                                            <Tag size={16} className="text-amber-600" aria-hidden="true" />
                                            <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200">
                                                Exclusive Seasonal Perks For You
                                            </h3>
                                        </div>
                                        <span className="text-[11px] text-slate-500 font-bold">Tap to apply to your quote</span>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                        {coupons.map((c: any) => {
                                            const isApplied = appliedCoupon?.code === c.code;
                                            return (
                                                <button
                                                    key={c.code}
                                                    type="button"
                                                    aria-pressed={isApplied}
                                                    onClick={() => handleApplyCoupon(c)}
                                                    className={`trip-tap-target p-3.5 rounded-xl text-left border transition-all cursor-pointer ${
                                                        isApplied
                                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-md scale-[1.01]'
                                                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-amber-400'
                                                    }`}
                                                >
                                                    <div className="flex items-center justify-between mb-1">
                                                        <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                                            isApplied ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                                        }`}>
                                                            {c.code}
                                                        </span>
                                                        {isApplied && <CheckCircle2 size={15} className="text-white" aria-hidden="true" />}
                                                    </div>
                                                    <p className={`text-sm font-black mt-1 ${isApplied ? 'text-white' : 'text-emerald-700 dark:text-emerald-400'}`}>
                                                        {formatCouponBenefit(c)}
                                                    </p>
                                                    {Number(c.min_booking_amount || 0) > 0 && (
                                                        <p className={`text-[10px] mt-0.5 ${isApplied ? 'text-emerald-100' : 'text-slate-400'}`}>
                                                            Min booking ₹{Number(c.min_booking_amount).toLocaleString('en-IN')}
                                                        </p>
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* Complete Pre-Submit Summary with 1-Tap Edit Shortcuts */}
                            <div className="trip-card-container p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-4">
                                <div className="flex items-center justify-between border-b border-slate-200/70 dark:border-slate-700 pb-3">
                                    <h3 className="text-xs font-black text-slate-800 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                                        <FileText size={15} className="text-amber-500" aria-hidden="true" />
                                        <span>Summary of Your Preferences</span>
                                    </h3>
                                    <span className="text-xs font-bold text-amber-700 dark:text-amber-400">
                                        {passengers.filter(p => p.name.trim()).length} Traveler(s)
                                    </span>
                                </div>

                                <div className="trip-snapshot-grid text-xs">
                                    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <span className="text-slate-400 block text-[10px] font-bold uppercase">Guest &amp; Contact</span>
                                            <p className="font-black text-slate-900 dark:text-white mt-0.5">{fullNameGreeting}</p>
                                            <p className="text-slate-500 text-xs">{customerPhone}</p>
                                        </div>
                                        <button type="button" onClick={() => handleJumpToStep(1)} className="text-xs font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer">
                                            Edit
                                        </button>
                                    </div>

                                    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <span className="text-slate-400 block text-[10px] font-bold uppercase">Destination &amp; Rooms</span>
                                            <p className="font-black text-slate-900 dark:text-white mt-0.5">{destination || 'Custom Tour'}</p>
                                            <p className="text-slate-500 text-xs">
                                                {startDate ? `${startDate} to ${endDate || 'Flexible'}` : 'Flexible Dates'} · {roomsCount} Room(s)
                                            </p>
                                        </div>
                                        <button type="button" onClick={() => handleJumpToStep(2)} className="text-xs font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer">
                                            Edit
                                        </button>
                                    </div>

                                    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <span className="text-slate-400 block text-[10px] font-bold uppercase">Stay &amp; Fleet</span>
                                            <p className="font-black text-slate-900 dark:text-white mt-0.5">{hotelPreference} Hotel</p>
                                            <p className="text-slate-500 text-xs">{vehiclePreference}</p>
                                        </div>
                                        <button type="button" onClick={() => handleJumpToStep(3)} className="text-xs font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer">
                                            Edit
                                        </button>
                                    </div>

                                    <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <span className="text-slate-400 block text-[10px] font-bold uppercase">Co-Travelers &amp; Dining</span>
                                            <p className="font-black text-slate-900 dark:text-white mt-0.5">
                                                <Users size={12} className="inline mr-1 text-amber-500" aria-hidden="true" />
                                                {passengers.filter(p => p.name.trim()).length} Listed · {foodPreference}
                                            </p>
                                            <p className="text-slate-500 text-xs">{mealPlanPreference}</p>
                                        </div>
                                        <button type="button" onClick={() => handleJumpToStep(4)} className="text-xs font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer">
                                            Edit
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </section>
                    )}

                    {/* ─── STICKY SAFE-AREA BOTTOM NAVIGATION BAR ─── */}
                    <div className="trip-sticky-bar fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 shadow-2xl">
                        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
                            {currentStep > 1 ? (
                                <button
                                    type="button"
                                    onClick={handlePrevStep}
                                    className="trip-tap-target inline-flex items-center gap-1.5 px-4 sm:px-5 py-2.5 rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                                >
                                    <ArrowLeft size={16} aria-hidden="true" />
                                    <span>Back</span>
                                </button>
                            ) : (
                                <div className="text-xs text-slate-500 font-bold hidden sm:block">
                                    Step 1 of 5
                                </div>
                            )}

                            {/* Step Dots */}
                            <div className="hidden xs:flex sm:flex items-center gap-1.5" aria-hidden="true">
                                {[1, 2, 3, 4, 5].map(step => (
                                    <span
                                        key={step}
                                        className={`h-2 rounded-full transition-all ${
                                            step === currentStep
                                                ? 'bg-amber-500 w-6'
                                                : step < currentStep
                                                    ? 'bg-emerald-500 w-2'
                                                    : 'bg-slate-300 dark:bg-slate-700 w-2'
                                        }`}
                                    />
                                ))}
                            </div>

                            {/* Quick Save in Edit Mode OR Forward / Submit */}
                            <div className="flex items-center gap-2 ml-auto">
                                {isEditing && currentStep < 5 && (
                                    <button
                                        type="button"
                                        disabled={submitting}
                                        onClick={() => handleSubmit()}
                                        className="trip-tap-target inline-flex items-center gap-1.5 px-3.5 sm:px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm shadow-md transition-all cursor-pointer"
                                    >
                                        <Check size={15} aria-hidden="true" />
                                        <span className="hidden sm:inline">Save Updates</span>
                                        <span className="sm:hidden">Save</span>
                                    </button>
                                )}

                                {currentStep < 5 ? (
                                    <button
                                        type="button"
                                        onClick={handleNextStep}
                                        className="trip-tap-target inline-flex items-center gap-1.5 px-4 sm:px-7 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs sm:text-sm shadow-md transition-all cursor-pointer"
                                    >
                                        <span>
                                            {currentStep === 1 && 'Next: Dates'}
                                            {currentStep === 2 && 'Next: Preferences'}
                                            {currentStep === 3 && 'Next: Travelers'}
                                            {currentStep === 4 && 'Next: Review'}
                                        </span>
                                        <ArrowRight size={16} aria-hidden="true" />
                                    </button>
                                ) : (
                                    <button
                                        type="submit"
                                        disabled={submitting}
                                        className="trip-tap-target inline-flex items-center gap-2 px-5 sm:px-8 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm shadow-lg transition-all cursor-pointer disabled:opacity-60"
                                    >
                                        {submitting ? (
                                            <>
                                                <div className="size-4 border-2 border-white/40 border-t-white rounded-full animate-spin" aria-hidden="true" />
                                                <span>{isEditing ? 'Saving Changes...' : 'Submitting Details...'}</span>
                                            </>
                                        ) : (
                                            <>
                                                <Send size={16} aria-hidden="true" />
                                                <span>{isEditing ? 'Save Updated Details' : 'Submit Trip Details'}</span>
                                            </>
                                        )}
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                </form>
            </main>
        </div>
    );
};
