"use client"

import { PhoneMessages } from "@/components/jigsaw/message-conversations"
import "@/app/dashboard/ai-jigsaw/jigsaw.css"
import React, { useState, useEffect, useRef, useCallback } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { apiRequest, type Contact } from "@/services/jigsaw-service"
import { normalizeBusinessPhoneNumber } from "@/components/jigsaw/business-phone-link"
import { BASE_URL } from "@/lib/baseUrl"
import { callFailureMessage, rtcFailureMessage } from "@/lib/voice-failures"
import { createAuthorizedCall, fetchTelnyxToken, getVoiceRegistration, loadTelnyxSdk } from "@/lib/voip-connection"
import { createJobAdderCallOpener, jobAdderProfiles, type JobAdderProfile } from "@/lib/jobadder-call-profiles"
import { cookieUtils } from "@/services/auth-service"
import { profileService } from "@/services/profile-service"
import { useWhatsAppCalling } from "@/hooks/use-whatsapp-calling"
import { callChannelLabel, isWhatsAppNumber, rtcCallChannel, whatsAppCalling, whatsAppPermissionAllowsCall } from "@/services/whatsapp-calling-service"
import {
    ArrowLeft,
    Phone,
    PhoneIncoming,
    PhoneOutgoing,
    PhoneMissed,
    PhoneOff,
    Mic,
    MicOff,
    Pause,
    Play,
    ArrowRightLeft,
    Clock,
    Loader2,
    Voicemail,
    Radio,
    Volume2,
    Building2,
    Mail,
    Users,
    RefreshCw,
    ExternalLink
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"

interface CallItem {
    uid?: string;
    id?: string | number;
    direction: "inbound" | "outbound";
    channel?: "phone" | "whatsapp";
    business_number?: string;
    status: string;
    number: string;
    contact_uid?: string | null;
    match_state?: "matched" | "ambiguous" | "unknown";
    contact_name?: string | null;
    started_at: string;
    duration: number;
    handled_by?: string | null;
    has_voicemail?: boolean;
    hangup_cause?: string;
    failure_reason?: string;
    provider_error_code?: string;
}

interface PhoneSetup {
    local_checks_ok: boolean;
    organization_name: string;
    main_number: string | null;
    checks: { code: string; ok: boolean; message: string }[];
    configuration: { credential_connection_id: string; call_control_app_id: string; public_base_url: string; voice_webhook_url: string };
}

interface VoicemailItem {
    uid?: string;
    id?: string | number;
    from: string;
    contact_uid?: string | null;
    contact_name?: string | null;
    match_state?: "matched" | "ambiguous" | "unknown";
    created_at: string;
    duration: number;
    is_read: boolean;
    ready: boolean;
    audio_url: string;
    read_url?: string;
}

interface TransferSession {
    uid: string; call_uid: string; mode: 'blind' | 'consult'; status: string;
    target: string; can_complete: boolean; can_cancel: boolean; detail: string;
}
interface Colleague {
    uid: string;
    name: string;
    extension: string;
}

interface VoiceConfig {
    sdkUrl: string;
    tokenUrl: string;
    colleaguesUrl: string;
    transferUrl: string;
    voicemailsUrl: string;
    callsUrl: string;
    callerLookupUrl: string;
    callerId?: string;
}

interface ContactLookupResponse {
    source: "AI Jigsaw";
    found: boolean;
    match_state: "matched" | "ambiguous" | "unknown";
    contact: Contact | null;
    matches: Contact[];
    jobadder_profiles?: JobAdderProfile[];
}

interface CallerLookupState {
    phone: string;
    loading: boolean;
    error: string | null;
    data: ContactLookupResponse | null;
}

export interface PhoneSessionState {
    channel?: "phone" | "whatsapp";
    status: "online" | "offline" | "connecting";
    active: boolean;
    incoming: boolean;
    dialing: boolean;
    label: string;
}
interface VoipDashboardContentProps {
    flowUid?: string;
    embedded?: boolean;
    prefillNumber?: string | null;
    prefillChannel?: "phone" | "whatsapp";
    onPhoneStateChange?: (state: PhoneSessionState) => void;
}

const JIGSAW_CONTACTS_HREF = "/dashboard/ai-jigsaw/workspace/contacts"
const contactRecordHref = (uid: string) => `/dashboard/ai-jigsaw/workspace/record/${encodeURIComponent(uid)}`
const safeAtsUrl = (value?: string) => {
    try { const url = new URL(value || ""); return url.protocol === "https:" ? url.href : "" } catch { return "" }
}

export function VoipDashboardContent({ flowUid, embedded = false, prefillNumber, prefillChannel, onPhoneStateChange }: VoipDashboardContentProps) {
    const router = useRouter()
    const VOICE_BASE = BASE_URL

    // Configuration object mirroring JSON from voice-config script tag
    const cfgRef = useRef<VoiceConfig>({
        sdkUrl: "/js/telnyx-webrtc.js",
        tokenUrl: `${VOICE_BASE}/voice/api/token/`,
        colleaguesUrl: `${VOICE_BASE}/voice/api/colleagues/`,
        transferUrl: `${VOICE_BASE}/voice/api/transfer/`,
        voicemailsUrl: `${VOICE_BASE}/voice/api/voicemails/`,
        callsUrl: `${VOICE_BASE}/voice/api/calls/`,
        callerLookupUrl: `${VOICE_BASE}/voice/api/contact-lookup/`,
        callerId: ""
    })

    // User & Organization meta
    const [orgName, setOrgName] = useState<string>("CallPilot")
    const [userName, setUserName] = useState<string>("User")
    const [extension, setExtension] = useState<string>("—")
    const [mainNumber, setMainNumber] = useState<string>("Checking…")

    // UI and Connection State
    const [status, setStatus] = useState<"online" | "offline" | "connecting">("connecting")
    const [statusDetail, setStatusDetail] = useState<string>("")
    const [soundBannerVisible, setSoundBannerVisible] = useState(false)
    const [callError, setCallError] = useState<string | null>(null)
    const [phoneSetup, setPhoneSetup] = useState<PhoneSetup | null>(null)
    const [phoneSetupError, setPhoneSetupError] = useState("")
    const [phoneSetupBusy, setPhoneSetupBusy] = useState(false)
    const [isDialing, setIsDialing] = useState(false)
    const [dialNumber, setDialNumber] = useState("")
    const [callType, setCallType] = useState<"phone" | "whatsapp">("phone")
    const whatsAppTarget = normalizeBusinessPhoneNumber(dialNumber) || ""
    const whatsApp = useWhatsAppCalling(whatsAppTarget, callType === "whatsapp")
    const [currentTab, setCurrentTab] = useState<"recent" | "missed" | "voicemail">("recent")

    // Active & Incoming Call States
    const [incomingCall, setIncomingCall] = useState<any | null>(null)
    const [incomingCaller, setIncomingCaller] = useState<string>("")
    const [activeCall, setActiveCall] = useState<any | null>(null)
    const [activeWho, setActiveWho] = useState<string>("")
    const [activeStateText, setActiveStateText] = useState<string>("")
    const [isAnswering, setIsAnswering] = useState(false)
    const [held, setHeld] = useState(false)
    const [muted, setMuted] = useState(false)
    const [callerLookup, setCallerLookup] = useState<CallerLookupState | null>(null)
    const [blockedProfileUrls, setBlockedProfileUrls] = useState<string[]>([])
    const profileOpenerRef = useRef<ReturnType<typeof createJobAdderCallOpener> | null>(null)
    if (!profileOpenerRef.current) profileOpenerRef.current = createJobAdderCallOpener(url => {
        const tab = window.open('about:blank', '_blank')
        if (!tab) return false
        // Sever access to CallPilot before loading the external profile.
        try { tab.opener = null; tab.location.replace(url); return true }
        catch { tab.close(); return false }
    })

    // Transfer States
    const [showTransferPanel, setShowTransferPanel] = useState(false)
    const [colleagues, setColleagues] = useState<Colleague[]>([])
    const [selectedColleague, setSelectedColleague] = useState("")
    const [transferNumber, setTransferNumber] = useState("")
    const [transferMsg, setTransferMsg] = useState("")
    const [isTransferring, setIsTransferring] = useState(false)

    const [transferMode, setTransferMode] = useState<'blind' | 'consult'>('consult')
    const [transferSession, setTransferSession] = useState<TransferSession | null>(null)
    const [showMessages, setShowMessages] = useState(false)

    const transferUid = transferSession?.uid, transferStatus = transferSession?.status
    useEffect(() => {
        if (!transferUid || ['completed', 'recalled', 'ended'].includes(transferStatus || '')) return
        let disposed = false, loading = false
        const poll = async () => {
            if (loading) return
            loading = true
            try {
                const next = await apiRequest<TransferSession>(`/voice/api/transfers/${transferUid}/`)
                if (!disposed) { setTransferSession(next); setTransferMsg(next.detail || next.status.replaceAll('_', ' ')) }
            } catch (error) { if (!disposed) setTransferMsg(error instanceof Error ? error.message : 'Check transfer status.') }
            finally { loading = false }
        }
        const timer = window.setInterval(() => { void poll() }, 1500)
        return () => { disposed = true; window.clearInterval(timer) }
    }, [transferUid, transferStatus])

    const [sharedCall, setSharedCall] = useState<{ uid: string; number: string } | null>(null)
    const [endingSharedCall, setEndingSharedCall] = useState(false)
    useEffect(() => {
        let disposed = false, busy = false
        const load = async () => {
            if (busy) return
            busy = true
            try { const value = await apiRequest<{ call: { uid: string; number: string } | null }>('/voice/api/active/'); if (!disposed) setSharedCall(value.call) }
            catch { /* Keep the last confirmed call on transient network loss. */ }
            finally { busy = false }
        }
        void load()
        const timer = window.setInterval(() => { void load() }, 3000)
        return () => { disposed = true; window.clearInterval(timer) }
    }, [])
    const endSharedCall = async () => {
        if (!sharedCall || endingSharedCall) return
        setEndingSharedCall(true)
        try { await apiRequest('/voice/api/active/', { method: 'POST', body: JSON.stringify({ call_uid: sharedCall.uid }) }); setSharedCall(null) }
        catch (error) { setCallError(error instanceof Error ? error.message : 'Call ending was not confirmed.') }
        finally { setEndingSharedCall(false) }
    }

    // List Data
    const [callsList, setCallsList] = useState<CallItem[]>([])
    const [voicemailsList, setVoicemailsList] = useState<VoicemailItem[]>([])
    const [unreadVoicemails, setUnreadVoicemails] = useState<number>(0)
    const [listErrorMessage, setListErrorMessage] = useState<string | null>(null)

    // Refs for SDK and Audio lifecycle
    const clientRef = useRef<any>(null)
    const activeCallRef = useRef<any>(null)
    const incomingCallRef = useRef<any>(null)
    const timerIdRef = useRef<any>(null)
    const reconnectTimerRef = useRef<any>(null)
    const readyWatchdogRef = useRef<any>(null)
    const rtcSyncTimerRef = useRef<any>(null)
    const answerWatchdogRef = useRef<any>(null)
    const callStartRef = useRef<number>(0)
    const audioCtxRef = useRef<AudioContext | null>(null)
    const ringBufferRef = useRef<AudioBuffer | null>(null)
    const ringSourceRef = useRef<AudioBufferSourceNode | null>(null)
    const ringRequestedRef = useRef<boolean>(false)
    const ringingCallIdRef = useRef<string>("")
    const suppressRingForCallIdsRef = useRef<Set<string>>(new Set())
    const currentTabRef = useRef<"recent" | "missed" | "voicemail">("recent")
    const isConnectingRef = useRef<boolean>(false)
    const clientReadyRef = useRef<boolean>(false)
    const connectionLifecycleRef = useRef<AbortController | null>(null)
    const clientDisconnectRef = useRef<Promise<void>>(Promise.resolve())
    const userEndedCallsRef = useRef<Set<string>>(new Set())
    const dialedNumberRef = useRef<string>("")
    const whatsAppCallIdsRef = useRef<Set<string>>(new Set())
    const isDialingRef = useRef<boolean>(false)
    const callerLookupPhoneRef = useRef<string>("")
    const callerLookupRequestRef = useRef<number>(0)
    const callerLookupAbortRef = useRef<AbortController | null>(null)
    const baseTitleRef = useRef<string>(typeof document !== "undefined" ? document.title : "")

    const loadPhoneSetup = useCallback(async (signal?: AbortSignal) => {
        setPhoneSetupBusy(true)
        setPhoneSetupError("")
        try {
            const data = await apiRequest<PhoneSetup>("/voice/api/setup/", { signal })
            if (signal?.aborted) return
            setPhoneSetup(data)
            setMainNumber(data.main_number || "Not configured")
            setOrgName(data.organization_name)
            cfgRef.current.callerId = data.main_number || ""
        } catch (error: any) {
            if (!signal?.aborted) setPhoneSetupError(error.message || "Unable to check the backend phone setup.")
        } finally {
            if (!signal?.aborted) setPhoneSetupBusy(false)
        }
    }, [])

    // Same-tab navigation fills the existing phone without recreating its RTC client.
    useEffect(() => {
        const requested = normalizeBusinessPhoneNumber(prefillNumber);
        if (requested && !activeCallRef.current && !incomingCallRef.current && !isDialingRef.current) {
            setDialNumber(requested);
        }
        if (prefillChannel && !activeCallRef.current && !incomingCallRef.current && !isDialingRef.current) setCallType(prefillChannel);
    }, [prefillNumber, prefillChannel]);

    // Keep refs synchronized
    useEffect(() => {
        activeCallRef.current = activeCall
    }, [activeCall])

    useEffect(() => {
        incomingCallRef.current = incomingCall
    }, [incomingCall])

    useEffect(() => {
        currentTabRef.current = currentTab
    }, [currentTab])

    // Format mm:ss
    const mmss = (s: number) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0")

    const isPlaceholder = (s: any) => {
        if (!s || typeof s !== "string") return true
        const lower = s.trim().toLowerCase()
        return (
            lower === "outbound call" ||
            lower === "outbound" ||
            lower === "unknown" ||
            lower === "active call" ||
            lower === "incoming call"
        )
    }

    const normalizeLookupPhone = (value: any): string => {
        if (!value || typeof value !== "string" || isPlaceholder(value)) return ""
        const trimmed = value.trim()
        const digits = trimmed.replace(/\D/g, "")
        if (digits.length < 5) return ""

        const compact = trimmed.replace(/[^\d+]/g, "")
        if (!compact) return ""

        if (compact.startsWith("+")) {
            return `+${compact.slice(1).replace(/\+/g, "")}`
        }

        return compact.replace(/\+/g, "")
    }

    const sanitizeCallableNumber = (value: any): string => {
        if (!value || typeof value !== "string" || isPlaceholder(value)) return ""
        const trimmed = value.trim()
        if (!trimmed) return ""

        const digits = trimmed.replace(/\D/g, "")
        if (!digits) return ""

        return trimmed.startsWith("+") ? `+${digits}` : digits
    }

    // Helper: callerOf(call)
    const callerOf = (call: any) => {
        if (!call) return dialedNumberRef.current || "Unknown"
        if (typeof call === "string") return isPlaceholder(call) ? (dialedNumberRef.current || "Unknown") : call
        const o = call.options || {}

        // For outbound calls, prioritize destination number
        if (call.direction === "outbound" || o.direction === "outbound" || dialedNumberRef.current) {
            const dest = o.destinationNumber || call.destinationNumber || dialedNumberRef.current || o.remoteCallerNumber || call.number
            if (dest && !isPlaceholder(dest)) return dest
        }

        const candidates = [
            o.remoteCallerName,
            o.remoteCallerNumber,
            o.destinationNumber,
            call.destinationNumber,
            call.number,
            call.callerName,
            call.callerNumber,
            dialedNumberRef.current
        ]
        for (const c of candidates) {
            if (c && typeof c === "string" && !isPlaceholder(c)) {
                return c
            }
        }
        return dialedNumberRef.current || "Unknown"
    }

    // Helper to get cookie by name
    const getCookie = (name: string): string => {
        if (typeof document === "undefined") return ""
        const value = `; ${document.cookie}`
        const parts = value.split(`; ${name}=`)
        if (parts.length === 2) return parts.pop()?.split(";").shift() || ""
        return ""
    }

    const stopMediaStream = (stream?: MediaStream | null) => {
        stream?.getTracks().forEach(track => {
            try { track.stop() } catch { }
        })
    }

    const friendlyMediaError = (error: any): string => {
        const name = String(error?.name || "")
        const message = String(error?.message || error || "")

        if (message) {
            const lower = message.toLowerCase()
            if (
                lower.includes("microphone access is blocked") ||
                lower.includes("microphone permission") ||
                lower.includes("secure context") ||
                lower.includes("https")
            ) {
                return message
            }
        }

        switch (name) {
            case "NotAllowedError":
            case "PermissionDeniedError":
            case "SecurityError":
                return "Microphone access is blocked. Allow microphone access in Chrome site settings and Windows privacy settings, then try again."
            case "NotFoundError":
            case "DevicesNotFoundError":
                return "No microphone was found. Connect or enable a microphone, then try again."
            case "NotReadableError":
            case "TrackStartError":
                return "Chrome could not start the microphone. Close other apps using it, check Windows microphone privacy settings, then try again."
            case "OverconstrainedError":
            case "ConstraintNotSatisfiedError":
                return "The selected microphone could not be used. Choose the system default microphone in Chrome, then try again."
            case "AbortError":
                return "The microphone stopped while the call was starting. Try again after reconnecting the microphone."
            case "TypeError":
                return "This browser context cannot access the microphone. Use Chrome on HTTPS or localhost."
            default:
                return message || "Could not start the call. Check microphone permission and try again."
        }
    }

    const telnyxErrorMessage = (error: any): string => {
        const code = Number(error?.code)
        switch (code) {
            case 40001:
                return "Chrome could not create the WebRTC offer. Refresh the page and try the call again."
            case 40005:
                return "Could not send the call request to Telnyx. Check the connection and try again."
            case 42001:
                return "Microphone access is blocked. Allow microphone access in Chrome site settings and Windows privacy settings, then try again."
            case 42002:
                return "No microphone was found. Connect or enable a microphone, then try again."
            case 42003:
                return "Chrome could not access the microphone. Close other apps using it, then try again."
            case 44002:
                return "The phone number is missing or invalid. Enter a valid destination number and try again."
            case 45001:
            case 45002:
                return "The Telnyx signaling connection was interrupted. Check the network and try again."
            case 46003:
                return "The phone registration expired. Reconnecting now; try again when the badge is Online."
            case 48001:
                return "This device is offline. Reconnect to the internet and try again."
            default:
                return error?.message || "Call setup failed. Check the console for details and try again."
        }
    }

    const ensureMicrophoneReady = async (): Promise<MediaStream> => {
        if (typeof window === "undefined" || typeof navigator === "undefined") {
            throw new Error("Calls can only start in a browser.")
        }

        if (!window.isSecureContext) {
            throw new Error("Voice calling needs HTTPS or localhost so Chrome can use the microphone.")
        }

        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
            throw new Error("This browser does not support microphone access required for calls.")
        }

        try {
            const permission = await navigator.permissions?.query?.({ name: "microphone" as PermissionName })
            if (permission?.state === "denied") {
                throw new Error("Microphone access is blocked. Allow microphone access in Chrome site settings and Windows privacy settings, then try again.")
            }
        } catch (error: any) {
            if (String(error?.message || "").toLowerCase().includes("microphone access is blocked")) {
                throw error
            }
        }

        let stream: MediaStream | null = null
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true
                },
                video: false
            })
        } catch {
            try {
                stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
            } catch (secondError) {
                throw secondError
            }
        }

        if (!stream) {
            throw new Error("Chrome could not open the microphone.")
        }

        const hasLiveAudio = stream.getAudioTracks().some(track => track.readyState === "live")
        if (!hasLiveAudio) {
            stopMediaStream(stream)
            throw new Error("Chrome opened the microphone, but no live audio track was available.")
        }

        return stream
    }

    // API fetch wrapper matching portal.js
    const api = async (url: string, opts: RequestInit = {}) => {
        const token = cookieUtils.get("access")
        const csrfToken = getCookie("csrftoken")
        const headers: Record<string, string> = {
            "Content-Type": "application/json",
            ...(token ? { "Authorization": `Bearer ${token}` } : {}),
            ...(csrfToken ? { "X-CSRFToken": csrfToken } : {}),
            ...((opts.headers as Record<string, string>) || {})
        }

        const fullUrl = url.startsWith("http")
            ? url
            : `${VOICE_BASE}${url.startsWith("/") ? "" : "/"}${url}`

        const res = await fetch(fullUrl, {
            credentials: "include",
            ...opts,
            headers
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
            throw new Error(data.error || data.detail || `HTTP ${res.status}`)
        }
        return data
    }

    const resetCallerLookup = () => {
        callerLookupRequestRef.current += 1
        callerLookupPhoneRef.current = ""
        if (callerLookupAbortRef.current) {
            callerLookupAbortRef.current.abort()
            callerLookupAbortRef.current = null
        }
        setCallerLookup(null)
        setBlockedProfileUrls([])
    }

    const startCallerLookup = (rawPhone: any) => {
        const phone = normalizeLookupPhone(rawPhone)
        if (!phone || callerLookupPhoneRef.current === phone) return

        callerLookupPhoneRef.current = phone
        setBlockedProfileUrls([])
        callerLookupRequestRef.current += 1
        const requestId = callerLookupRequestRef.current

        if (callerLookupAbortRef.current) {
            callerLookupAbortRef.current.abort()
        }

        const controller = new AbortController()
        callerLookupAbortRef.current = controller
        setCallerLookup({ phone, loading: true, error: null, data: null })

        const separator = cfgRef.current.callerLookupUrl.includes("?") ? "&" : "?"
        const lookupUrl = `${cfgRef.current.callerLookupUrl}${separator}phone=${encodeURIComponent(phone)}`

        api(lookupUrl, { signal: controller.signal })
            .then((data: ContactLookupResponse) => {
                if (controller.signal.aborted || callerLookupRequestRef.current !== requestId) return

                const normalizedData: ContactLookupResponse = {
                    ...data,
                    contact: data?.match_state === "matched" ? data.contact : null,
                    matches: Array.isArray(data?.matches) ? data.matches : []
                }

                setCallerLookup({
                    phone,
                    loading: false,
                    error: null,
                    data: normalizedData
                })
            })
            .catch((e: any) => {
                if (controller.signal.aborted || callerLookupRequestRef.current !== requestId) return

                setCallerLookup({
                    phone,
                    loading: false,
                    error: e?.message || "Could not load AI Jigsaw caller details",
                    data: null
                })
                    })
    }

    // Reliable Web Audio ringtone. A looping AudioBuffer is used instead of
    // setInterval/oscillator bursts because browsers can throttle timers and Telnyx
    // may emit repeated "ringing" notifications for the same call.
    const callId = (call: any): string => {
        if (!call || call.id == null) return ""
        return String(call.id)
    }

    const recoveredCallId = (call: any): string => {
        if (!call || call.recoveredCallId == null) return ""
        return String(call.recoveredCallId)
    }

    const sameCall = (a: any, b: any): boolean => {
        const aId = callId(a)
        const bId = callId(b)
        if (!aId || !bId) return false
        return aId === bId || recoveredCallId(a) === bId || recoveredCallId(b) === aId
    }

    const callDirection = (call: any): string => {
        return String(call?.direction || call?.options?.direction || "").toLowerCase()
    }

    const callState = (call: any): string => {
        return String(call?.state || "").toLowerCase()
    }

    const isDefinitelyOutbound = (call: any): boolean => {
        if (callDirection(call) === "outbound") return true
        // If this is the same object/call we created with newCall(), it is outbound
        // even if an older SDK build temporarily omits the direction field.
        return !!(activeCallRef.current && sameCall(activeCallRef.current, call) && dialedNumberRef.current)
    }

    const phoneOfCall = (call: any): string => {
        if (!call) return normalizeLookupPhone(dialedNumberRef.current)
        if (typeof call === "string") return normalizeLookupPhone(call)

        const o = call.options || {}
        const candidates = isDefinitelyOutbound(call)
            ? [
                o.destinationNumber,
                call.destinationNumber,
                dialedNumberRef.current,
                o.remoteCallerNumber,
                call.number,
                call.callerNumber,
                o.remoteCallerName
            ]
            : [
                o.remoteCallerNumber,
                call.callerNumber,
                call.number,
                o.callerNumber,
                o.from,
                o.remoteCallerName,
                dialedNumberRef.current
            ]

        for (const candidate of candidates) {
            const phone = normalizeLookupPhone(candidate)
            if (phone) return phone
        }

        return normalizeLookupPhone(callerOf(call))
    }

    // Answer the freshest live Telnyx Call object.
    //
    // Telnyx fixed the "distinct second inbound call cannot be answered" bug in
    // WebRTC 2.27.4+ (VSUP-122). We still keep the attach=true compatibility guard
    // for an older locally-vendored bundle, but the pinned 2.27.10 bundle is loaded
    // first below so normal calls do not depend on this internal workaround.
    const answerIncomingCall = async (originalCall: any) => {
        const client = clientRef.current
        let call = originalCall

        // React may hold a stale Call object after recovery/reconnect. Always prefer
        // the current object from the SDK cache if one with the same ID exists.
        if (client && typeof client.getActiveCalls === "function") {
            try {
                const liveCalls = client.getActiveCalls() || []
                const fresh = liveCalls.find((candidate: any) => sameCall(candidate, originalCall))
                if (fresh) call = fresh
            } catch (e) {
                console.warn("Could not refresh incoming Telnyx Call object before answer", e)
            }
        }

        if (!call || typeof call.answer !== "function") {
            throw new Error("Incoming Telnyx call cannot be answered")
        }

        // Keep the actual object used for answering in React/ref state so subsequent
        // callUpdate events and Answer/Decline actions refer to the same instance.
        if (rtcCallChannel(call) === "whatsapp") whatsAppCallIdsRef.current.add(callId(call))
        incomingCallRef.current = call
        setIncomingCall(call)

        const options = call.options || {}
        if (!call.options) call.options = options

        const hadAttach = Object.prototype.hasOwnProperty.call(options, "attach")
        const previousAttach = options.attach

        // Session-level client.remoteElement is already "remoteAudio". Setting it on
        // the call as well makes the destination explicit without delaying answer().
        options.remoteElement = "remoteAudio"
        options.attach = true

        try {
            console.info("[TELNYX] Answer button pressed", {
                id: callId(call),
                state: callState(call),
                direction: callDirection(call),
                hasPeer: !!call?.peer,
                attachWorkaround: true
            })

            // IMPORTANT: do not await an extra permissions probe before this call.
            // answer() must run immediately from the user's click. The Telnyx SDK will
            // request microphone access itself when needed.
            const result = call.answer()
            await Promise.resolve(result)
        } finally {
            // The old 2.27.0-2.27.3 workaround only needs attach=true while answer()
            // performs its duplicate-answer guard. Restore the previous value after.
            if (hadAttach) options.attach = previousAttach
            else delete options.attach
        }

        return call
    }

    const getAudioContext = (): AudioContext | null => {
        if (audioCtxRef.current) return audioCtxRef.current
        if (typeof window === "undefined") return null
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext
        if (!AudioContextClass) return null
        audioCtxRef.current = new AudioContextClass()
        return audioCtxRef.current
    }

    const getRingtoneBuffer = (ctx: AudioContext): AudioBuffer => {
        if (ringBufferRef.current && ringBufferRef.current.sampleRate === ctx.sampleRate) {
            return ringBufferRef.current
        }

        // Two short tones followed by silence. The whole buffer loops continuously.
        const durationSeconds = 2.5
        const frameCount = Math.floor(durationSeconds * ctx.sampleRate)
        const buffer = ctx.createBuffer(1, frameCount, ctx.sampleRate)
        const data = buffer.getChannelData(0)

        const writeTone = (startSeconds: number, toneSeconds: number, frequency: number) => {
            const startFrame = Math.floor(startSeconds * ctx.sampleRate)
            const toneFrames = Math.floor(toneSeconds * ctx.sampleRate)
            const fadeFrames = Math.max(1, Math.floor(0.015 * ctx.sampleRate))

            for (let i = 0; i < toneFrames && startFrame + i < frameCount; i++) {
                let envelope = 1
                if (i < fadeFrames) envelope = i / fadeFrames
                if (i > toneFrames - fadeFrames) {
                    envelope = Math.max(0, (toneFrames - i) / fadeFrames)
                }
                data[startFrame + i] =
                    0.16 * envelope * Math.sin((2 * Math.PI * frequency * i) / ctx.sampleRate)
            }
        }

        writeTone(0, 0.4, 440)
        writeTone(0.45, 0.4, 480)
        ringBufferRef.current = buffer
        return buffer
    }

    const startRingSource = () => {
        const ctx = audioCtxRef.current
        if (!ringRequestedRef.current || ringSourceRef.current || !ctx || ctx.state !== "running") return

        const source = ctx.createBufferSource()
        source.buffer = getRingtoneBuffer(ctx)
        source.loop = true
        source.connect(ctx.destination)
        source.onended = () => {
            if (ringSourceRef.current === source) ringSourceRef.current = null
        }
        source.start()
        ringSourceRef.current = source
    }

    const unlockAudio = async () => {
        try {
            const ctx = getAudioContext()
            if (!ctx) return
            if (ctx.state !== "running") await ctx.resume()
            const running = ctx.state === "running"
            setSoundBannerVisible(!running)
            if (running && ringRequestedRef.current) startRingSource()
        } catch (e) {
            console.warn("Could not unlock ringtone audio", e)
            setSoundBannerVisible(true)
        }
    }

    const stopRinger = (call?: any) => {
        // Only the call that owns the ringtone is allowed to stop it. This prevents an
        // unrelated/outbound Telnyx callUpdate from silencing a valid incoming call.
        if (call && ringingCallIdRef.current) {
            const id = callId(call)
            const recovered = recoveredCallId(call)
            if (id !== ringingCallIdRef.current && recovered !== ringingCallIdRef.current) return
        }

        ringRequestedRef.current = false
        ringingCallIdRef.current = ""

        const source = ringSourceRef.current
        ringSourceRef.current = null
        if (source) {
            try { source.stop() } catch { }
            try { source.disconnect() } catch { }
        }
    }

    const startRinger = (call: any) => {
        const id = callId(call)
        if (!id) return

        // Repeated "ringing" events for the same call must be idempotent.
        if (ringRequestedRef.current && ringingCallIdRef.current === id) {
            startRingSource()
            return
        }

        stopRinger()
        ringRequestedRef.current = true
        ringingCallIdRef.current = id

        const ctx = getAudioContext()
        if (!ctx) return

        if (ctx.state === "running") {
            setSoundBannerVisible(false)
            startRingSource()
            return
        }

        // Browser autoplay policy may require one click/tap first. Keep the ring request
        // alive so the sound starts immediately after the user unlocks audio.
        setSoundBannerVisible(true)
        void ctx.resume().then(() => {
            if (ringRequestedRef.current && ringingCallIdRef.current === id && ctx.state === "running") {
                setSoundBannerVisible(false)
                startRingSource()
            }
        }).catch(() => setSoundBannerVisible(true))
    }

    // Refresh list of calls or voicemail from API
    const refreshList = useCallback(async () => {
        setListErrorMessage(null)
        try {
            if (currentTabRef.current === "voicemail") {
                const res = await api(cfgRef.current.voicemailsUrl)
                const vms: VoicemailItem[] = Array.isArray(res?.voicemails) ? res.voicemails : []
                setVoicemailsList(vms)
                const unread = vms.filter(v => !v.is_read).length
                setUnreadVoicemails(unread)
            } else {
                const url = cfgRef.current.callsUrl + (currentTabRef.current === "missed" ? "?filter=missed" : "")
                const res = await api(url)
                const calls: CallItem[] = Array.isArray(res?.calls) ? res.calls : []
                setCallsList(calls)
            }
        } catch (e: any) {
            setListErrorMessage(e.message || "Failed to load calls")
        }
    }, [VOICE_BASE])

    const channelOfCall = (call: any) => rtcCallChannel(call) === "whatsapp" || (call && whatsAppCallIdsRef.current.has(callId(call))) ? "whatsapp" : "phone"

    // Incoming Call UI handling
    const showIncoming = (call: any) => {
        const id = callId(call)
        setCallError(null)

        if (incomingCallRef.current && !sameCall(incomingCallRef.current, call)) {
            stopRinger(incomingCallRef.current)
        }

        incomingCallRef.current = call
        setIncomingCall(call)
        setIncomingCaller(callerOf(call))
        startCallerLookup(phoneOfCall(call))

        // After Answer/Decline is clicked Telnyx can emit one final ringing update.
        // Do not let that stale update restart the ringtone.
        if (!suppressRingForCallIdsRef.current.has(id)) {
            startRinger(call)
        }

        if (typeof document !== "undefined") {
            document.title = `Incoming call - ${baseTitleRef.current || "Phone"}`
        }
    }

    // Active Call UI handling
    const showActive = (call: any, stateText: string) => {
        setCallError(null)
        setIsAnswering(false)
        if (answerWatchdogRef.current) {
            clearTimeout(answerWatchdogRef.current)
            answerWatchdogRef.current = null
        }

        if (incomingCallRef.current && sameCall(incomingCallRef.current, call)) {
            setIncomingCall(null)
            incomingCallRef.current = null
            stopRinger(call)
        }

        suppressRingForCallIdsRef.current.delete(callId(call))

        const first = !activeCallRef.current
        activeCallRef.current = call
        setActiveCall(call)
        setActiveWho(callerOf(call))
        startCallerLookup(phoneOfCall(call))

        if (stateText === "Connected" && (first || !callStartRef.current)) {
            callStartRef.current = Date.now()
            clearInterval(timerIdRef.current)
            setActiveStateText("Connected " + mmss(0))
            timerIdRef.current = setInterval(() => {
                const elapsed = Math.floor((Date.now() - callStartRef.current) / 1000)
                setActiveStateText("Connected " + mmss(elapsed))
            }, 1000)
        } else if (stateText !== "Connected") {
            clearInterval(timerIdRef.current)
            setActiveStateText(stateText)
        }
    }

    // End call cleanup
    const endCall = useCallback((call?: any) => {
        setIsAnswering(false)
        if (answerWatchdogRef.current) {
            clearTimeout(answerWatchdogRef.current)
            answerWatchdogRef.current = null
        }
        if (call) suppressRingForCallIdsRef.current.delete(callId(call))

        if (incomingCallRef.current && (!call || sameCall(incomingCallRef.current, call))) {
            const endingIncoming = incomingCallRef.current
            whatsAppCallIdsRef.current.delete(callId(endingIncoming))
            setIncomingCall(null)
            incomingCallRef.current = null
            stopRinger(call || endingIncoming)
            resetCallerLookup()
            if (typeof document !== "undefined") {
                document.title = baseTitleRef.current || document.title
            }
        }

        if (activeCallRef.current && (!call || sameCall(activeCallRef.current, call))) {
            whatsAppCallIdsRef.current.delete(callId(activeCallRef.current))
            setActiveCall(null)
            activeCallRef.current = null
            clearInterval(timerIdRef.current)
            timerIdRef.current = null
            setShowTransferPanel(false)
            setTransferMsg("")
            setIsTransferring(false)
            setHeld(false)
            setMuted(false)
            callStartRef.current = 0
            dialedNumberRef.current = ""
            resetCallerLookup()
            if (typeof document !== "undefined") {
                document.title = baseTitleRef.current || document.title
            }
            setTimeout(refreshList, 1500)
        }
    }, [refreshList])

    // Event notification handler from Telnyx RTC SDK
    const onNotification = (n: any) => {
        // Some older bundle builds omit `type` on a call notification. The call
        // object/state is the authoritative part we need, so only reject a
        // notification when it explicitly says it is a different type.
        if (!n?.call) return
        if (n.type && n.type !== "callUpdate") return

        const call = n.call
        const state = callState(call)
        const direction = callDirection(call)

        console.debug("Telnyx callUpdate", {
            id: callId(call),
            recoveredCallId: recoveredCallId(call),
            direction,
            state,
            telnyxIDs: call?.telnyxIDs
        })

        // IMPORTANT: never globally stop the ringtone because another Telnyx
        // leg changed state. Only the matching incoming call can stop its ring.
        switch (state) {
            case "ringing":
            case "early":
                // Telnyx documents `ringing` as an incoming-call state. Keep the
                // explicit outbound check for compatibility with older SDK builds,
                // but if direction is missing treat a new ringing call as inbound.
                if (isDefinitelyOutbound(call)) showActive(call, "Ringing…")
                else showIncoming(call)
                break

            case "requesting":
            case "trying":
                if (direction === "outbound" || isDefinitelyOutbound(call)) {
                    showActive(call, "Calling…")
                }
                break

            case "answering":
                stopRinger(call)
                showActive(call, "Connecting…")
                break

            case "recovering":
                stopRinger(call)
                showActive(call, "Reconnecting…")
                break

            case "active":
                stopRinger(call)
                showActive(call, "Connected")
                break

            case "held":
                stopRinger(call)
                showActive(call, "On hold")
                break

            case "hangup":
            case "destroy":
            case "purge":
                if (activeCallRef.current && sameCall(activeCallRef.current, call) && isDefinitelyOutbound(call)
                    && !callStartRef.current && !userEndedCallsRef.current.has(callId(call))) {
                    setCallError(rtcFailureMessage(call))
                }
                userEndedCallsRef.current.delete(callId(call))
                endCall(call)
                break
        }
    }

    // Recovery path for missed/stale React event callbacks. Current Telnyx SDK
    // exposes getActiveCalls(); polling this is cheap and gives us the actual Call
    // object, so Answer/Decline still work even if one callUpdate notification was
    // missed while the component was mounting/reconnecting.
    const reconcileRtcCalls = () => {
        const client = clientRef.current
        if (!clientReadyRef.current || !client || typeof client.getActiveCalls !== "function") return

        let rtcCalls: any[] = []
        try {
            rtcCalls = client.getActiveCalls() || []
        } catch (e) {
            console.warn("Could not inspect Telnyx active calls", e)
            return
        }

        const inboundRinging = rtcCalls.find((c: any) => {
            const state = callState(c)
            return (state === "ringing" || state === "early") && !isDefinitelyOutbound(c)
        })

        if (inboundRinging) {
            if (!incomingCallRef.current || !sameCall(incomingCallRef.current, inboundRinging)) {
                console.info("Recovered incoming Telnyx call from getActiveCalls()", {
                    id: callId(inboundRinging),
                    direction: callDirection(inboundRinging),
                    state: callState(inboundRinging)
                })
                showIncoming(inboundRinging)
            } else if (!ringRequestedRef.current) {
                startRinger(inboundRinging)
            }
            return
        }

        // Also recover an answered/active call after a short network reconnect.
        const connected = rtcCalls.find((c: any) => {
            const state = callState(c)
            return state === "answering" || state === "active" || state === "held" || state === "recovering"
        })

        if (connected && (!activeCallRef.current || !sameCall(activeCallRef.current, connected))) {
            const state = callState(connected)
            showActive(
                connected,
                state === "active" ? "Connected" : state === "held" ? "On hold" : state === "recovering" ? "Reconnecting…" : "Connecting…"
            )
        }
    }

    const scheduleReconnect = (delay = 5000) => {
        clearTimeout(reconnectTimerRef.current)
        if (!connectionLifecycleRef.current || connectionLifecycleRef.current.signal.aborted) return
        reconnectTimerRef.current = setTimeout(() => void connect(), delay)
    }

    // Connect WebRTC SDK
    const connect = async () => {
        const lifecycle = connectionLifecycleRef.current
        if (!lifecycle || lifecycle.signal.aborted) return
        if (activeCallRef.current || incomingCallRef.current || isDialingRef.current) {
            scheduleReconnect(15000)
            return
        }
        if (isConnectingRef.current) return
        isConnectingRef.current = true
        clearTimeout(reconnectTimerRef.current)
        clearTimeout(readyWatchdogRef.current)

        setStatus((prev) => (prev === "online" ? "online" : "connecting"))
        setStatusDetail("Connecting phone…")
        try {
            const RTC = await loadTelnyxSdk(cfgRef.current.sdkUrl)
            if (lifecycle.signal.aborted) return
            const accessToken = cookieUtils.get("access")
            const csrfToken = getCookie("csrftoken")
            const token = await fetchTelnyxToken(cfgRef.current.tokenUrl, {
                credentials: "include",
                signal: lifecycle.signal,
                headers: {
                    "Content-Type": "application/json",
                    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
                    ...(csrfToken ? { "X-CSRFToken": csrfToken } : {})
                }
            })
            if (lifecycle.signal.aborted) return
            setExtension(getVoiceRegistration().extension || "—")

            // A call may have arrived while fetching the replacement token.
            if (activeCallRef.current || incomingCallRef.current || isDialingRef.current) {
                scheduleReconnect(15000)
                return
            }

            clientReadyRef.current = false
            setStatus("connecting")
            if (clientRef.current) {
                try {
                    const oldClient = clientRef.current
                    clientRef.current = null
                    if (typeof oldClient.off === "function") {
                        oldClient.off("telnyx.ready")
                        oldClient.off("telnyx.socket.open")
                        oldClient.off("telnyx.socket.close")
                        oldClient.off("telnyx.socket.error")
                        oldClient.off("telnyx.error")
                        oldClient.off("telnyx.warning")
                        oldClient.off("telnyx.notification")
                    }
                    clientDisconnectRef.current = Promise.resolve(oldClient.disconnect()).catch(() => {})
                } catch (e) { }
            }
            await clientDisconnectRef.current
            if (lifecycle.signal.aborted) return

            const client = new RTC({
                login_token: token,
                enableCallReports: true,
                disableCallReport: false,
                enableCallRecording: false,
                autoReconnect: true,
                maxReconnectAttempts: 10
            })

            try {
                client.remoteElement = "remoteAudio"
            } catch (e) { }

            const startReadyWatchdog = () => {
                clearTimeout(readyWatchdogRef.current)
                readyWatchdogRef.current = setTimeout(() => {
                    if (clientRef.current !== client || clientReadyRef.current) return
                    if (activeCallRef.current || incomingCallRef.current) return
                    setStatus("offline")
                    setStatusDetail("Phone registration timed out. Retrying…")
                    scheduleReconnect()
                }, 30000)
            }

            client.on("telnyx.ready", () => {
                if (clientRef.current !== client) return
                clientReadyRef.current = true
                clearTimeout(reconnectTimerRef.current)
                reconnectTimerRef.current = null
                if (readyWatchdogRef.current) {
                    clearTimeout(readyWatchdogRef.current)
                    readyWatchdogRef.current = null
                }
                setStatus("online")
                setStatusDetail("Online - ready for incoming calls")
                // If the invite arrived during registration/mount, recover it now.
                setTimeout(reconcileRtcCalls, 0)
            })

            client.on("telnyx.socket.open", () => {
                if (clientRef.current !== client) return
                // Socket open only means signaling transport is up. Wait for
                // telnyx.ready before advertising that the phone can receive calls.
                clientReadyRef.current = false
                setStatus("connecting")
                setStatusDetail("Registering phone…")
                startReadyWatchdog()
            })

            client.on("telnyx.error", (e: any) => {
                if (clientRef.current !== client) return
                console.error("telnyx.error", e)
                const telnyxError = e?.error || e
                const code = Number(telnyxError?.code || e?.code)
                const message = telnyxErrorMessage(telnyxError)
                const eventCallId = String(e?.callId || telnyxError?.callId || "")
                const currentActive = activeCallRef.current
                const currentIncoming = incomingCallRef.current
                const setupFailureCodes = [40001, 40005, 42001, 42002, 42003, 44002]

                if (
                    eventCallId ||
                    currentActive ||
                    setupFailureCodes.includes(code)
                ) {
                    setCallError(message)
                    setStatusDetail(message)
                }

                const matchesActiveCall =
                    currentActive &&
                    (!eventCallId || callId(currentActive) === eventCallId || recoveredCallId(currentActive) === eventCallId)
                const matchesIncomingCall =
                    currentIncoming &&
                    (!eventCallId || callId(currentIncoming) === eventCallId || recoveredCallId(currentIncoming) === eventCallId)

                if ((matchesActiveCall || matchesIncomingCall) && setupFailureCodes.includes(code)) {
                    endCall(matchesActiveCall ? currentActive : currentIncoming)
                }

                const isFatal = telnyxError?.fatal === true || e?.fatal === true || code === 46001 || code === 46002 || code === 45003 || code === 48001
                if (isFatal && !activeCallRef.current && !incomingCallRef.current) {
                    clientReadyRef.current = false
                    setStatus("offline")
                    setStatusDetail(message || "Offline")
                    scheduleReconnect()
                }
            })

            client.on("telnyx.socket.close", () => {
                if (clientRef.current !== client) return
                clientReadyRef.current = false
                clearTimeout(readyWatchdogRef.current)
                setStatus("connecting")
                setStatusDetail("Reconnecting…")
                // Give the SDK time to recover before replacing the client.
                scheduleReconnect(12000)
            })

            client.on("telnyx.socket.error", () => {
                if (clientRef.current !== client) return
                clientReadyRef.current = false
                setStatus("offline")
                setStatusDetail("Could not reach the phone service. Check your connection; retrying…")
                scheduleReconnect(12000)
            })

            client.on("telnyx.warning", (warning: any) => {
                if (clientRef.current !== client) return
                console.warn("[TELNYX WARNING]", warning)
                if (warning?.code === 33007 || String(warning?.code) === "33007") {
                    setStatusDetail("Telnyx blocked a duplicate inbound answer (33007)")
                }
            })

            client.on("telnyx.notification", (notification: any) => {
                if (clientRef.current === client) onNotification(notification)
            })
            clientRef.current = client

            startReadyWatchdog()
            await client.connect()
        } catch (e: any) {
            if (lifecycle.signal.aborted) return
            console.error("Telnyx connection error:", e)
            clientReadyRef.current = false
            setStatus("offline")
            setStatusDetail(e?.message || "Offline")
            scheduleReconnect()
        } finally {
            if (!lifecycle.signal.aborted) isConnectingRef.current = false
        }
    }

    // Button actions: Answer, Decline, Hangup, Hold, Mute
    const handleAnswer = async () => {
        const call = incomingCallRef.current || incomingCall
        if (!call || isAnswering) return

        const id = callId(call)
        setIsAnswering(true)
        suppressRingForCallIdsRef.current.add(id)
        stopRinger(call)
        setStatusDetail("Answering incoming call…")

        try {
            const answeredCall = await answerIncomingCall(call)

            // Do not fake Connected. Wait for Telnyx to emit answering/active. If a
            // stale/old SDK silently ignores answer(), make that visible quickly.
            if (answerWatchdogRef.current) clearTimeout(answerWatchdogRef.current)
            answerWatchdogRef.current = setTimeout(() => {
                answerWatchdogRef.current = null

                let currentIncoming = incomingCallRef.current
                const client = clientRef.current
                if (client && typeof client.getActiveCalls === "function") {
                    try {
                        const liveCalls = client.getActiveCalls() || []
                        const fresh = liveCalls.find((candidate: any) => sameCall(candidate, answeredCall))
                        if (fresh) currentIncoming = fresh
                    } catch { }
                }

                if (!currentIncoming || !sameCall(currentIncoming, answeredCall)) {
                    setIsAnswering(false)
                    return
                }

                const state = callState(currentIncoming)
                if (state === "ringing" || state === "early" || !state) {
                    console.error("[TELNYX] answer() returned but call is still ringing", {
                        id, state, call: currentIncoming
                    })
                    suppressRingForCallIdsRef.current.delete(id)
                    setStatusDetail("Answer was not accepted by Telnyx - check console warning/code")
                    setIsAnswering(false)
                    startRinger(currentIncoming)
                }
            }, 4000)
        } catch (e: any) {
            console.error("Could not answer incoming call", e)
            const message = friendlyMediaError(e)
            suppressRingForCallIdsRef.current.delete(id)
            setCallError(message)
            setStatusDetail(message || "Could not answer incoming call")
            setIsAnswering(false)
            if (incomingCallRef.current && sameCall(incomingCallRef.current, call)) {
                startRinger(incomingCallRef.current)
            }
        }
    }

    const handleDecline = async () => {
        setIsAnswering(false)
        const call = incomingCallRef.current || incomingCall
        if (!call) return

        if (answerWatchdogRef.current) {
            clearTimeout(answerWatchdogRef.current)
            answerWatchdogRef.current = null
        }

        const id = callId(call)
        suppressRingForCallIdsRef.current.add(id)
        stopRinger(call)

        try {
            if (typeof call.hangup === "function") {
                await Promise.resolve(call.hangup())
            }
        } catch (e) {
            console.error("Could not decline incoming call", e)
            suppressRingForCallIdsRef.current.delete(id)
            if (incomingCallRef.current && sameCall(incomingCallRef.current, call)) {
                startRinger(call)
            }
            return
        }

        setIncomingCall(null)
        incomingCallRef.current = null
        resetCallerLookup()
        if (typeof document !== "undefined") {
            document.title = baseTitleRef.current || document.title
        }
    }

    const handleHangup = () => {
        if (activeCall) {
            void apiRequest<{ call: { uid: string } | null }>('/voice/api/active/').then(result => {
                if (result.call) return apiRequest('/voice/api/active/', { method: 'POST', body: JSON.stringify({ call_uid: result.call.uid }) })
            }).catch(() => { /* The SDK hangup webhook also closes the paired call. */ })
            userEndedCallsRef.current.add(callId(activeCall))
            if (typeof activeCall.hangup === "function") {
                activeCall.hangup()
            }
            endCall(activeCall)
        }
    }

    const handleHold = () => {
        if (!activeCall) return
        const next = !held
        setHeld(next)
        if (typeof activeCall.hold === "function") {
            next ? activeCall.hold() : activeCall.unhold()
        }
    }

    const handleMute = () => {
        if (!activeCall) return
        const next = !muted
        setMuted(next)
        if (typeof activeCall.muteAudio === "function") {
            next ? activeCall.muteAudio() : activeCall.unmuteAudio()
        }
    }

    // Dial action matching portal.js
    const dial = async (number?: string) => {
        const rawTarget = (number || dialNumber || "").trim()
        const target = sanitizeCallableNumber(rawTarget)
        if (!target) {
            const message = rawTarget ? "Enter a valid telephone number." : ""
            if (message) {
                setCallError(message)
                setStatusDetail(message)
            }
            return
        }
        if (isDialingRef.current) return
        if (phoneSetup && !phoneSetup.local_checks_ok) {
            const message = "Your backend phone setup is incomplete. Open Phone setup and ask your administrator to complete the failed checks."
            setCallError(message)
            return
        }

        if (!clientRef.current || !clientReadyRef.current) {
            const message = "Phone is not ready yet. Wait for the Online badge, then try again."
            setCallError(message)
            setStatusDetail(message)
            return
        }

        if (activeCallRef.current || incomingCallRef.current) {
            const message = "Finish the current call before starting another one."
            setCallError(message)
            setStatusDetail(message)
            return
        }

        isDialingRef.current = true
        setIsDialing(true)
        setCallError(null)
        setStatusDetail("Checking microphone...")

        let localStream: MediaStream | null = null

        try {
            localStream = await ensureMicrophoneReady()
            const client = clientRef.current
            if (!client || !clientReadyRef.current || typeof client.newCall !== "function") {
                throw new Error("Phone is not ready yet. Wait for the Online badge, then try again.")
            }

            dialedNumberRef.current = target
            setStatusDetail("Starting call...")

            const call = await createAuthorizedCall(client, {
                destinationNumber: target,
                remoteCallerName: target,
                callerNumber: cfgRef.current.callerId || undefined,
                remoteElement: "remoteAudio",
                audio: true,
                localStream
            }, {
                requestSession: () => apiRequest("/voice/api/token/", { method: "POST" }),
                currentClient: () => clientRef.current,
                isReady: () => clientReadyRef.current,
                hasPendingCall: () => !!(activeCallRef.current || incomingCallRef.current),
                isDisposed: () => !connectionLifecycleRef.current || connectionLifecycleRef.current.signal.aborted
            })

            // The Telnyx Call now owns this stream and will stop it when the call is finalized.
            localStream = null
            activeCallRef.current = call
            showActive(call, "Calling…")
            setDialNumber("")
        } catch (err: any) {
            console.warn("newCall error:", err)
            stopMediaStream(localStream)
            dialedNumberRef.current = ""
            const message = friendlyMediaError(err)
            setCallError(message)
            setStatusDetail(message)
        } finally {
            isDialingRef.current = false
            setIsDialing(false)
        }
    }

    const dialWhatsApp = async (number?: string) => {
        const target = normalizeBusinessPhoneNumber(number || dialNumber) || ""
        if (!isWhatsAppNumber(target)) { setCallError("Use an international WhatsApp number, for example +44…"); return }
        if (isDialingRef.current) return
        if (!whatsApp.setup?.outbound_ready) { setCallError("WhatsApp calling is unavailable. Check WhatsApp calling setup with your administrator."); return }
        if (!whatsAppPermissionAllowsCall(whatsApp.permission, target)) { setCallError("Check the recipient’s WhatsApp call permission before calling."); return }
        if (!clientRef.current || !clientReadyRef.current) { setCallError("Phone is not ready yet. Wait for Online, then try again."); return }
        if (activeCallRef.current || incomingCallRef.current) { setCallError("Finish the current call before starting another one."); return }
        isDialingRef.current = true
        setIsDialing(true); setCallError(null); setStatusDetail("Checking microphone…")
        let localStream: MediaStream | null = null
        try {
            localStream = await ensureMicrophoneReady()
            const client = clientRef.current
            if (!client || !clientReadyRef.current || typeof client.newCall !== "function") throw new Error("Phone is not ready yet. Wait for Online, then try again.")
            dialedNumberRef.current = target
            setStatusDetail("Starting WhatsApp call…")
            const call = await createAuthorizedCall(client, {
                destinationNumber: target,
                remoteCallerName: target,
                remoteElement: "remoteAudio",
                audio: true,
                localStream
            }, {
                requestSession: () => whatsAppCalling.session(target),
                currentClient: () => clientRef.current,
                isReady: () => clientReadyRef.current,
                hasPendingCall: () => !!(activeCallRef.current || incomingCallRef.current),
                isDisposed: () => !connectionLifecycleRef.current || connectionLifecycleRef.current.signal.aborted
            })
            call.callpilotChannel = "whatsapp"
            whatsAppCallIdsRef.current.add(callId(call))
            localStream = null
            activeCallRef.current = call
            showActive(call, "Calling on WhatsApp…")
            setDialNumber("")
        } catch (error: any) {
            stopMediaStream(localStream)
            dialedNumberRef.current = ""
            const message = friendlyMediaError(error)
            setCallError(message); setStatusDetail(message)
            whatsApp.refresh()
        } finally { isDialingRef.current = false; setIsDialing(false) }
    }

    const startSelectedCall = (number?: string) => callType === "whatsapp" ? dialWhatsApp(number) : dial(number)

    // Transfer toggle & doTransfer matching portal.js
    const handleTransferToggle = async () => {
        const nextState = !showTransferPanel
        setShowTransferPanel(nextState)
        setTransferMsg("")
        if (nextState) {
            try {
                const res = await api(cfgRef.current.colleaguesUrl)
                if (res && res.colleagues) {
                    setColleagues(res.colleagues)
                }
            } catch (e: any) {
                setTransferMsg(e.message || "Failed to load colleagues")
            }
        }
    }

    const doTransfer = async (body: { extension_uid?: string; number?: string }) => {
        const cleanBody = body.number
            ? { ...body, number: sanitizeCallableNumber(body.number) }
            : body

        if (body.number && !cleanBody.number) {
            setTransferMsg("Enter a valid outside number.")
            return
        }

        setTransferMsg("Transferring…")
        setIsTransferring(true)
        try {
            const active = await apiRequest<{ call: { uid: string; channel?: string } | null }>('/voice/api/active/')
            if (!active.call) throw new Error('Wait for your call to connect before transferring.')
            if (active.call.channel === 'whatsapp') {
                if (transferMode !== 'blind' || !cleanBody.extension_uid) throw new Error('For a WhatsApp voice call, select Blind transfer and a colleague extension.')
                await apiRequest('/voice/api/transfer/', { method: 'POST', body: JSON.stringify(cleanBody) })
                setTransferMsg('Colleague transfer requested. Keep this call connected until the destination answers.')
                return
            }
            const next = await apiRequest<TransferSession>('/voice/api/transfers/', {
                method: 'POST', body: JSON.stringify({ ...cleanBody, mode: transferMode, call_uid: active.call.uid, request_key: crypto.randomUUID() })
            })
            setTransferSession(next)
            if (cleanBody.number) setTransferNumber(cleanBody.number)
            setTransferMsg('Calling the destination. You remain connected until the transfer completes.')
        } catch (e: any) {
            setTransferMsg(e.message || "Transfer failed")
        } finally {
            setIsTransferring(false)
        }
    }

    const controlTransfer = async (action: 'complete' | 'cancel') => {
        if (!transferSession || isTransferring) return
        setIsTransferring(true)
        try {
            const next = await apiRequest<TransferSession>(`/voice/api/transfers/${transferSession.uid}/`, { method: 'POST', body: JSON.stringify({ action }) })
            setTransferSession(next); setTransferMsg(next.detail || next.status.replaceAll('_', ' '))
        } catch (error) { setTransferMsg(error instanceof Error ? error.message : 'Check transfer status.') }
        finally { setIsTransferring(false) }
    }
    const transferPending = !!transferSession && !['completed', 'recalled', 'ended'].includes(transferSession.status)

    // Helper to format audio URL
    const formatAudioUrl = (url: string) => {
        if (!url) return ""
        if (url.startsWith("http")) return url
        return `${VOICE_BASE}${url.startsWith("/") ? "" : "/"}${url}`
    }

    // Initial lifecycle, audio unlock & polling intervals
    useEffect(() => {
        const lifecycle = new AbortController()
        connectionLifecycleRef.current = lifecycle
        isConnectingRef.current = false
        if (typeof document !== "undefined" && !baseTitleRef.current) {
            baseTitleRef.current = document.title
        }

        // Fetch user & organization details
        profileService.getProfile()
            .then(res => {
                if (res.data) {
                    const fullName = `${res.data.first_name || ""} ${res.data.last_name || ""}`.trim() || res.data.username || "User"
                    setUserName(fullName)
                }
            })
            .catch(() => { })

        void loadPhoneSetup(lifecycle.signal)

        if (flowUid) {
            const token = cookieUtils.get("access")
            fetch(`${BASE_URL}/flows/available-flow/my_flows`, {
                headers: { 'Authorization': `Bearer ${token}` }
            })
                .then(res => res.json())
                .then(data => {
                    const match = (data.results || []).find((f: any) => f.uid === flowUid)
                    if (match && match.flow?.name) {
                        setOrgName(match.flow.name)
                    }
                })
                .catch(() => { })
        }

        // Browsers normally require one user gesture before WebAudio can play.
        // If an incoming call is already waiting, unlockAudio() also starts its
        // pending ringtone immediately after the gesture.
        const handleUnlock = () => {
            void unlockAudio()
        }
        window.addEventListener("pointerdown", handleUnlock, { passive: true })
        window.addEventListener("keydown", handleUnlock)

        const visibilityHandler = () => {
            if (!document.hidden && ringRequestedRef.current) {
                void unlockAudio()
            }
        }
        document.addEventListener("visibilitychange", visibilityHandler)

        const audioUnlockTimer = setTimeout(() => {
            try {
                const ctx = getAudioContext()
                if (ctx) setSoundBannerVisible(ctx.state !== "running")
            } catch (e) { }
        }, 500)

        // Connect WebRTC and fetch initial list
        connect()
        refreshList()

        // 15s refresh interval
        const listInterval = setInterval(refreshList, 15000)

        // Reconcile the SDK's own active-call registry frequently. This recovers
        // the incoming Call object if a single telnyx.notification was missed and
        // is what makes the Answer/Decline UI self-healing.
        rtcSyncTimerRef.current = setInterval(reconcileRtcCalls, 500)

        // 8h token refresh interval
        const tokenInterval = setInterval(() => {
            if (!activeCallRef.current && !incomingCallRef.current && !isDialingRef.current) {
                connect()
            }
        }, 8 * 3600 * 1000)

        return () => {
            lifecycle.abort()
            isConnectingRef.current = false
            window.removeEventListener("pointerdown", handleUnlock)
            window.removeEventListener("keydown", handleUnlock)
            document.removeEventListener("visibilitychange", visibilityHandler)
            clearInterval(listInterval)
            clearInterval(tokenInterval)
            clearTimeout(audioUnlockTimer)
            stopRinger()
            callerLookupRequestRef.current += 1
            if (callerLookupAbortRef.current) {
                callerLookupAbortRef.current.abort()
                callerLookupAbortRef.current = null
            }
            if (rtcSyncTimerRef.current) {
                clearInterval(rtcSyncTimerRef.current)
                rtcSyncTimerRef.current = null
            }
            if (readyWatchdogRef.current) {
                clearTimeout(readyWatchdogRef.current)
                readyWatchdogRef.current = null
            }
            if (timerIdRef.current) clearInterval(timerIdRef.current)
            if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current)

            const client = clientRef.current
            clientRef.current = null
            clientReadyRef.current = false
            if (client) {
                try {
                    if (typeof client.off === "function") {
                        client.off("telnyx.ready")
                        client.off("telnyx.socket.open")
                        client.off("telnyx.socket.close")
                        client.off("telnyx.socket.error")
                        client.off("telnyx.error")
                        client.off("telnyx.warning")
                        client.off("telnyx.notification")
                    }
                    clientDisconnectRef.current = Promise.resolve(client.disconnect()).catch(() => {})
                } catch (e) { }
            }
        }
    }, [flowUid, refreshList, loadPhoneSetup])

    // Re-fetch list on tab change
    useEffect(() => {
        refreshList()
    }, [currentTab, refreshList])

    const filteredCalls = currentTab === "missed"
        ? callsList.filter(c => c.direction === "inbound" && c.status === "missed")
        : callsList

    const matchedCaller = callerLookup?.data?.match_state === "matched" ? callerLookup.data.contact : null
    const matchedIncomingCaller = callerLookup?.phone === phoneOfCall(incomingCall) ? matchedCaller : null
    const matchedActiveCaller = callerLookup?.phone === phoneOfCall(activeCall) ? matchedCaller : null
    const currentCallChannel = channelOfCall(incomingCall || activeCall)

    useEffect(() => {
        const call = incomingCall || activeCall
        if (!call || callerLookup?.loading || callerLookup?.phone !== phoneOfCall(call)
            || callerLookup?.data?.match_state !== 'matched') return
        const profiles = jobAdderProfiles(callerLookup.data.jobadder_profiles)
        const key = recoveredCallId(call) || callId(call) || call
        const blocked = profileOpenerRef.current?.(key, profiles) || []
        if (blocked.length) setBlockedProfileUrls(previous => Array.from(new Set([...previous, ...blocked.map(profile => profile.url)])))
    }, [incomingCall, activeCall, callerLookup]);

    useEffect(() => {
        onPhoneStateChange?.({ channel: isDialing ? callType : currentCallChannel, status, active: !!activeCall, incoming: !!incomingCall, dialing: isDialing,
            label: incomingCall ? matchedIncomingCaller?.name || incomingCaller || "Incoming call"
                : activeCall ? matchedActiveCaller?.name || activeWho || "Active call" : isDialing ? "Starting call" : status });
    }, [status, activeCall, incomingCall, isDialing, callType, currentCallChannel, matchedIncomingCaller?.name, matchedActiveCaller?.name, incomingCaller, activeWho, onPhoneStateChange]);

    const arrow = { inbound: "↙", outbound: "↗" }

    const renderLookupDetail = (label: string, value?: React.ReactNode, icon?: React.ReactNode) => {
        if (!value) return null
        return (
            <div className="min-w-0 rounded-lg border border-border/60 bg-background/60 p-2.5">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {icon}
                    <span>{label}</span>
                </div>
                <div className="mt-1 text-xs font-medium text-foreground break-words">{value}</div>
            </div>
        )
    }

    const renderCallerLookupPanel = (call: any) => {
        if (!callerLookup || callerLookup.phone !== phoneOfCall(call)) return null
        const data = callerLookup.data
        const contact = data?.match_state === "matched" ? data.contact : null
        const atsUrl = safeAtsUrl(contact?.ats_url)
        const profiles = jobAdderProfiles(data?.jobadder_profiles)
        const company = contact?.metadata?.company_name || contact?.metadata?.company?.name

        return (
            <div className="rounded-xl border border-border/70 bg-muted/35 p-3 space-y-3">
                <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                        <div className="text-xs font-semibold uppercase tracking-wider">AI Jigsaw contact</div>
                        <div className="text-xs text-muted-foreground">{callerLookup.phone}</div>
                    </div>
                    {callerLookup.loading && <Loader2 className="w-4 h-4 animate-spin" />}
                </div>
                {callerLookup.error ? <p className="text-xs text-rose-600">{callerLookup.error}</p>
                    : callerLookup.loading ? <p className="text-xs text-muted-foreground">Checking AI Jigsaw contacts…</p>
                    : data?.match_state === "ambiguous" ? (
                        <div className="space-y-2">
                            <p className="text-xs font-medium text-amber-700 dark:text-amber-400">Multiple contacts use this number. The caller has not been matched.</p>
                            {data.matches.map(match => (
                                <Link key={match.uid} href={contactRecordHref(match.uid)} className="block text-xs text-primary hover:underline">
                                    {match.name} · {match.kind}{match.email ? ` · ${match.email}` : ""}
                                </Link>
                            ))}
                        </div>
                    ) : contact ? (
                        <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <strong className="text-sm">{contact.name}</strong>
                                <Badge variant="outline" className="capitalize text-[10px]">{contact.kind}</Badge>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {renderLookupDetail("Phone", contact.phone, <Phone className="w-3 h-3" />)}
                                {renderLookupDetail("Email", contact.email, <Mail className="w-3 h-3" />)}
                                {renderLookupDetail("Company", typeof company === "string" ? company : undefined, <Building2 className="w-3 h-3" />)}
                                {renderLookupDetail("Status", contact.status)}
                                {renderLookupDetail("ATS record", contact.ats_id)}
                                {renderLookupDetail("Skills", Array.isArray(contact.skills) ? contact.skills.join(", ") : undefined)}
                            </div>
                            {blockedProfileUrls.length > 0 && <p role="status" className="text-xs text-amber-700 dark:text-amber-400">Your browser blocked automatic JobAdder tabs. Allow pop-ups for CallPilot, or open the profiles below.</p>}
                            {!profiles.length && (contact.ats_id || contact.ats_records?.length) && <p className="text-xs text-muted-foreground">JobAdder profile links are unavailable. Ask an owner to set the candidate and client contact profile URL formats in ATS → JobAdder workflow settings.</p>}
                            <div className="flex flex-wrap gap-3 text-xs font-medium text-primary">
                                <Link href={contactRecordHref(contact.uid)} className="hover:underline">Open AI Jigsaw record</Link>
                                {profiles.map(profile => <a key={profile.url} href={profile.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">Open JobAdder {profile.kind === 'candidate' ? 'candidate' : 'client'} <ExternalLink className="w-3 h-3" /></a>)}
                                {!profiles.length && atsUrl && <a href={atsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline">Open ATS record <ExternalLink className="w-3 h-3" /></a>}
                            </div>
                        </div>
                    ) : <p className="text-xs text-muted-foreground">No AI Jigsaw contact matches this number.</p>}
            </div>
        )
    }

    return (
        <div className={`flex-1 bg-background text-foreground font-sans ${embedded ? "p-4 md:p-6" : "overflow-y-auto p-4 md:p-8 min-h-screen"}`}>
            <div className="w-full max-w-4xl mx-auto space-y-4">
                {sharedCall && !activeCall && <Card><CardContent className="p-4 flex items-center justify-between gap-3"><p className="text-sm">Call in progress on another device · {sharedCall.number}</p><Button variant="destructive" size="sm" disabled={endingSharedCall} onClick={() => void endSharedCall()}>{endingSharedCall ? 'Ending…' : 'End call on all devices'}</Button></CardContent></Card>}
                {/* The parent Jigsaw layout preserves this phone across workspace navigation. */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={JIGSAW_CONTACTS_HREF} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"><Users className="w-4 h-4" /> AI Jigsaw contacts</Link>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => router.push("/dashboard/ai-jigsaw/workspace/calls")}
                        className="text-muted-foreground hover:text-foreground -ml-2 h-8 px-2 gap-1.5 text-xs font-medium"
                    >
                        <ArrowLeft className="w-4 h-4" />
                        Recent calls
                    </Button>
                </div>

                <div className="space-y-4">
                    <div className="min-w-0 space-y-4">
                {/* Header matching HTML template */}
                <div className="p-4 rounded-2xl border border-border/70 bg-card shadow-sm space-y-2">
                    <div className="flex items-center justify-between">
                        <h1 className={`text-xl font-bold tracking-tight text-foreground${embedded ? "" : " uppercase"}`}>
                            {embedded ? "VoIP Business Lines" : "VOIP Business Phone"}
                        </h1>
                        <Badge
                            id="status"
                            variant="outline"
                            title={statusDetail}
                            className={`font-mono text-xs px-2.5 py-0.5 font-semibold transition-all ${
                                status === "online"
                                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                                    : status === "connecting"
                                    ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30 animate-pulse"
                                    : "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30"
                            }`}
                        >
                            {status === "online" ? "Online" : status === "connecting" ? "Connecting…" : "Offline"}
                        </Badge>
                    </div>

                    <p className="text-xs text-muted-foreground leading-relaxed">
                        Logged in: <strong className="text-foreground">{userName}</strong> (ext {extension})<br />
                        Main Number: <strong className="text-foreground">{mainNumber}</strong>
                    </p>
                    {status !== "online" && statusDetail && (
                        <div className="flex items-center justify-between gap-3" role="status" aria-live="polite">
                            <p className={`text-xs ${status === "offline" ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground"}`}>
                                {statusDetail}
                            </p>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void connect()}
                                disabled={status === "connecting" || isDialing || !!activeCall || !!incomingCall}
                                className="shrink-0 gap-1.5"
                            >
                                <RefreshCw className="w-3.5 h-3.5" />
                                Retry
                            </Button>
                        </div>
                    )}
                </div>

                <details className="p-4 rounded-xl border border-border/70 bg-card text-xs space-y-3">
                    <summary className="cursor-pointer font-semibold">Phone setup{phoneSetup && !phoneSetup.local_checks_ok ? " · Action needed" : " and webhook"}</summary>
                    <p className="text-muted-foreground">Browser registration and contact matching do not confirm that the destination call can be placed. These checks read this backend's local settings.</p>
                    <dl className="space-y-2 break-all">
                        <div><dt className="font-semibold">API used by this phone</dt><dd>{VOICE_BASE}</dd></div>
                        <div><dt className="font-semibold">Voice webhook for this phone</dt><dd>{`${VOICE_BASE.replace(/\/$/, "")}/voice/webhooks/telnyx/`}</dd></div>
                        {phoneSetup && <>
                            <div><dt className="font-semibold">SIP credential connection ID</dt><dd>{phoneSetup.configuration.credential_connection_id || "Missing"}</dd></div>
                            <div><dt className="font-semibold">Voice API application ID</dt><dd>{phoneSetup.configuration.call_control_app_id || "Missing"}</dd></div>
                        </>}
                    </dl>
                    {phoneSetup?.configuration.voice_webhook_url && phoneSetup.configuration.voice_webhook_url !== `${VOICE_BASE.replace(/\/$/, "")}/voice/webhooks/telnyx/` && <p role="alert" className="text-amber-700 dark:text-amber-400 break-all">The backend public URL points to {phoneSetup.configuration.voice_webhook_url}. Ask your administrator to check PUBLIC_BASE_URL. Telnyx voice webhooks must reach the same backend and database as this phone.</p>}
                    {phoneSetup && <ul className="space-y-1">{phoneSetup.checks.map(check => <li key={check.code} className={check.ok ? "text-muted-foreground" : "text-rose-600 dark:text-rose-400"}>{check.ok ? "✓" : "Missing:"} {check.message}</li>)}</ul>}
                    {phoneSetupError && <p role="alert" className="text-rose-600">{phoneSetupError}</p>}
                    <p className="text-muted-foreground">Set this voice webhook on both the Telnyx SIP connection and Voice API application. Telnyx account balance, outbound profile and country permissions still need checking in Telnyx. Keep API keys on the backend.</p>
                    <Button variant="outline" size="sm" disabled={phoneSetupBusy} onClick={() => void loadPhoneSetup()}>{phoneSetupBusy ? "Checking…" : "Check again"}</Button>
                </details>

                {/* Sound Banner */}
                {soundBannerVisible && (
                    <div
                        id="sound-banner"
                        className="p-3 text-xs rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 flex items-center gap-2 cursor-pointer shadow-sm transition-all"
                        onClick={() => {
                            void unlockAudio()
                        }}
                    >
                        <Volume2 className="w-4 h-4 shrink-0 text-amber-600 animate-bounce" />
                        <span>Click anywhere on this page to enable ringing sound.</span>
                    </div>
                )}

                {callError && (
                    <div className="p-3 text-xs rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 flex items-start gap-2 shadow-sm">
                        <PhoneOff className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{callError}</span>
                    </div>
                )}

                {/* Section: Incoming Call */}
                {incomingCall && (
                    <Card id="incoming" className="border-2 border-emerald-500 bg-emerald-500/5 dark:bg-emerald-950/20 shadow-md animate-pulse">
                        <CardContent className="p-4 space-y-3">
                            <div className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                                {channelOfCall(incomingCall) === "whatsapp" ? "Incoming WhatsApp call" : "Incoming call"}
                            </div>
                            <div id="incoming-from" className="text-xl font-bold text-foreground truncate">
                                {channelOfCall(incomingCall) === "whatsapp" ? "WhatsApp call" : "Incoming call"}: {matchedIncomingCaller?.name || incomingCaller || "Unknown"}
                            </div>
                            {renderCallerLookupPanel(incomingCall)}
                            <div className="flex gap-2.5 pt-1">
                                <Button
                                    id="btn-answer"
                                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-11 rounded-xl gap-2 shadow-sm"
                                    onClick={handleAnswer}
                                    disabled={isAnswering}
                                >
                                    {isAnswering ? <Loader2 className="w-4 h-4 animate-spin" /> : <PhoneIncoming className="w-4 h-4" />}
                                    {isAnswering ? "Answering…" : "Answer"}
                                </Button>
                                <Button
                                    id="btn-decline"
                                    variant="destructive"
                                    className="flex-1 font-bold h-11 rounded-xl gap-2 shadow-sm"
                                    onClick={handleDecline}
                                >
                                    <PhoneOff className="w-4 h-4" />
                                    Decline
                                </Button>
                            </div>
                        </CardContent>
                    </Card>
                )}

                {/* Section: Active Call */}
                {activeCall && (
                    <Card id="active" className="border-2 border-primary/40 bg-card shadow-md">
                        <CardContent className="p-4 space-y-3">
                            <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                        {channelOfCall(activeCall) === "whatsapp" ? "WhatsApp call in progress" : "Call In Progress"}
                                    </div>
                                    <div id="active-who" className="text-xl font-bold text-foreground truncate mt-0.5">
                                        {matchedActiveCaller?.name || activeWho}
                                    </div>
                                </div>
                                <Badge
                                    id="active-state"
                                    variant="secondary"
                                    className="font-mono text-xs px-2.5 py-1 gap-1.5 bg-primary/10 text-primary border border-primary/20 shrink-0"
                                >
                                    <Radio className="w-3 h-3 animate-pulse text-primary shrink-0" />
                                    {activeStateText}
                                </Badge>
                            </div>
                            {renderCallerLookupPanel(activeCall)}

                            {/* Action Buttons Grid */}
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                                <Button
                                    id="btn-hold"
                                    variant={held ? "default" : "outline"}
                                    className={`gap-1.5 h-10 font-medium ${held ? "bg-amber-600 hover:bg-amber-700 text-white" : "border-border/80"}`}
                                    onClick={handleHold}
                                >
                                    {held ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                                    {held ? "Resume" : "Hold"}
                                </Button>
                                <Button
                                    id="btn-mute"
                                    variant={muted ? "default" : "outline"}
                                    className={`gap-1.5 h-10 font-medium ${muted ? "bg-rose-600 hover:bg-rose-700 text-white" : "border-border/80"}`}
                                    onClick={handleMute}
                                >
                                    {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                                    {muted ? "Unmute" : "Mute"}
                                </Button>
                                <Button
                                    id="btn-transfer-toggle"
                                    variant={showTransferPanel ? "default" : "outline"}
                                    className="gap-1.5 h-10 font-medium border-border/80"
                                    onClick={handleTransferToggle}
                                    disabled={channelOfCall(activeCall) === "whatsapp"}
                                    title={channelOfCall(activeCall) === "whatsapp" ? "Transfers are unavailable for WhatsApp calls." : undefined}
                                >
                                    <ArrowRightLeft className="w-4 h-4" />
                                    Transfer
                                </Button>
                                <Button
                                    id="btn-hangup"
                                    variant="destructive"
                                    className="gap-1.5 h-10 font-semibold shadow-sm"
                                    onClick={handleHangup}
                                >
                                    <PhoneOff className="w-4 h-4" />
                                    Hang up
                                </Button>
                            </div>

                            {/* Transfer Panel */}
                            {showTransferPanel && (
                                <div id="transfer-panel" className="mt-3 p-3.5 rounded-xl border border-border/80 bg-muted/40 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-semibold text-foreground uppercase tracking-wider">
                                            Transfer Call
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setShowTransferPanel(false)}
                                            className="text-xs text-muted-foreground hover:text-foreground font-medium"
                                        >
                                            Close
                                        </button>
                                    </div>
                                    <p className="text-xs text-muted-foreground">Unanswered transfers return to you. Keep this call connected until the destination answers.</p>
                                    <select aria-label="Transfer type" className="h-9 rounded-md border border-input bg-background px-3 text-xs" value={transferMode} disabled={isTransferring || transferPending} onChange={event => setTransferMode(event.target.value as 'blind' | 'consult')}>
                                        <option value="consult">Speak to colleague first (attended)</option><option value="blind">Blind transfer</option>
                                    </select>
                                    {transferSession && <div role="status" className="space-y-2 text-sm"><p>{transferSession.target}</p><div className="flex gap-2">
                                        {transferSession.can_complete && <Button size="sm" disabled={isTransferring} onClick={() => void controlTransfer('complete')}>Complete transfer</Button>}
                                        {transferSession.can_cancel && <Button size="sm" variant="secondary" disabled={isTransferring} onClick={() => void controlTransfer('cancel')}>Return to caller</Button>}
                                    </div></div>}
                                    <div className="flex gap-2">
                                        <select
                                            id="transfer-select"
                                            className="flex-1 h-9 rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground shadow-sm focus:outline-none focus:ring-1 focus:ring-ring"
                                            value={selectedColleague}
                                            onChange={e => {
                                                setSelectedColleague(e.target.value)
                                                setTransferMsg("")
                                            }}
                                            disabled={isTransferring || transferPending}
                                        >
                                            <option value="">Choose a colleague…</option>
                                            {colleagues.map(c => (
                                                <option key={c.uid} value={c.uid}>
                                                    {c.name} ({c.extension})
                                                </option>
                                            ))}
                                        </select>
                                        <Button
                                            id="btn-transfer-go"
                                            size="sm"
                                            className="h-9 px-3 gap-1.5 text-xs font-semibold shrink-0"
                                            onClick={() => {
                                                if (selectedColleague) doTransfer({ extension_uid: selectedColleague })
                                            }}
                                            disabled={!selectedColleague || isTransferring || transferPending}
                                        >
                                            {isTransferring ? (
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            ) : (
                                                <ArrowRightLeft className="w-3.5 h-3.5" />
                                            )}
                                            Transfer
                                        </Button>
                                    </div>
                                    <div className="flex gap-2">
                                        <Input
                                            id="transfer-number"
                                            placeholder="…or an outside number"
                                            inputMode="tel"
                                            className="h-9 text-xs"
                                            value={transferNumber}
                                            onChange={e => {
                                                setTransferNumber(e.target.value)
                                                setTransferMsg("")
                                            }}
                                            disabled={isTransferring || transferPending}
                                            onKeyDown={e => {
                                                if (e.key === "Enter" && transferNumber.trim() && !isTransferring) {
                                                    doTransfer({ number: transferNumber.trim() })
                                                }
                                            }}
                                        />
                                        <Button
                                            id="btn-transfer-number"
                                            size="sm"
                                            variant="secondary"
                                            className="h-9 px-3 gap-1.5 text-xs font-semibold shrink-0"
                                            onClick={() => {
                                                if (transferNumber.trim()) doTransfer({ number: transferNumber.trim() })
                                            }}
                                            disabled={!transferNumber.trim() || isTransferring || transferPending}
                                        >
                                            {isTransferring ? (
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                            ) : (
                                                <ArrowRightLeft className="w-3.5 h-3.5" />
                                            )}
                                            Transfer
                                        </Button>
                                    </div>
                                    {transferMsg && (
                                        <div
                                            id="transfer-msg"
                                            className={`text-xs font-medium pt-1 ${
                                                transferMsg.toLowerCase().includes("fail") ||
                                                transferMsg.toLowerCase().includes("error")
                                                    ? "text-rose-600 dark:text-rose-400"
                                                    : "text-emerald-600 dark:text-emerald-400"
                                            }`}
                                        >
                                            {transferMsg}
                                        </div>
                                    )}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                )}

                {/* Section: Dial */}
                <Card className="border border-border/70 bg-card shadow-sm">
                    <CardContent className="p-4 space-y-3">
                        <div className="flex gap-2" role="group" aria-label="Call type">
                            {(["phone", "whatsapp"] as const).map(channel => <Button key={channel} type="button" size="sm" variant={callType === channel ? "default" : "outline"} aria-pressed={callType === channel} disabled={isDialing || !!activeCall || !!incomingCall} onClick={() => { setCallType(channel); setCallError(null) }}>{callChannelLabel(channel)}</Button>)}
                        </div>
                        <div className="flex gap-2">
                            <div className="relative flex-1 min-w-0">
                                <Phone className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                                <Input
                                    id="dial-input"
                                    placeholder={callType === "whatsapp" ? "WhatsApp number, e.g. +44…" : "Enter telephone number"}
                                    inputMode="tel"
                                    autoComplete="off"
                                    className="pl-9 h-11 text-base font-medium rounded-xl"
                                    value={dialNumber}
                                    onChange={e => setDialNumber(e.target.value)}
                                    onKeyDown={e => {
                                        if (e.key === "Enter") void startSelectedCall(dialNumber)
                                    }}
                                    disabled={isDialing}
                                />
                            </div>
                            <Button
                                id="btn-call"
                                className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-11 px-6 rounded-xl gap-2 shadow-sm shrink-0"
                                onClick={() => void startSelectedCall(dialNumber)}
                                disabled={isDialing || status !== "online" || !!activeCall || !!incomingCall || (callType === "whatsapp" && (whatsApp.loading || whatsApp.requesting || !whatsApp.setup?.outbound_ready || !whatsAppPermissionAllowsCall(whatsApp.permission, whatsAppTarget)))}
                            >
                                {isDialing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Phone className="w-4 h-4" />}
                                {isDialing ? "CALLING" : callType === "whatsapp" ? "CALL WHATSAPP" : "CALL"}
                            </Button>
                        </div>
                        {callType === "whatsapp" && <div className="text-xs space-y-2" aria-live="polite">
                            <p className="text-muted-foreground">WhatsApp calls use {whatsApp.setup?.business_number || "your configured WhatsApp business number"}. Your recipient must grant call permission.</p>
                            {whatsApp.loading ? <p role="status">Checking WhatsApp readiness and call permission…</p> : <>
                                {whatsApp.failure ? <p role="alert" className="text-rose-600 dark:text-rose-400">{whatsApp.failure}</p> : !whatsApp.setup?.outbound_ready ? <p className="text-amber-700 dark:text-amber-400">WhatsApp calling is unavailable. <Link className="underline" href="/dashboard/ai-jigsaw/voip">Check calling setup</Link></p> : !isWhatsAppNumber(whatsAppTarget) ? <p>Enter the recipient’s international WhatsApp number to check call permission.</p> : whatsApp.permission?.number === whatsAppTarget ? <div className="space-y-1">
                                    <p><strong>{whatsAppPermissionAllowsCall(whatsApp.permission, whatsAppTarget) ? "Call permission granted" : `Call permission: ${whatsApp.permission.status.replace(/_/g, " ")}`}</strong>{whatsApp.permission.detail && ` · ${whatsApp.permission.detail}`}</p>
                                    {whatsApp.permission.expires_at && <p className="text-muted-foreground">Permission expires: {new Date(whatsApp.permission.expires_at).toLocaleString()}</p>}
                                    {whatsApp.permission.can_request && !whatsAppPermissionAllowsCall(whatsApp.permission, whatsAppTarget) && <Button type="button" size="sm" variant="outline" disabled={whatsApp.requesting || isDialing || !!activeCall || !!incomingCall} onClick={() => void whatsApp.request()}>{whatsApp.requesting ? "Requesting…" : "Request call permission"}</Button>}
                                    {!whatsAppPermissionAllowsCall(whatsApp.permission, whatsAppTarget) && <p className="text-muted-foreground">The recipient approves the request in WhatsApp. Requests need an active WhatsApp service window and follow WhatsApp request limits.</p>}
                                </div> : <p>Call permission has not been checked.</p>}
                            </>}
                            <Button type="button" size="sm" variant="ghost" disabled={whatsApp.loading || whatsApp.requesting || isDialing} onClick={whatsApp.refresh}>Check again</Button>
                        </div>}
                    </CardContent>
                </Card>

                {/* Tabs */}
                <div className="p-1 rounded-xl bg-muted/60 border border-border/50 flex gap-1">
                    <button
                        data-tab="recent"
                        className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
                            currentTab === "recent"
                                ? "bg-background text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                        onClick={() => setCurrentTab("recent")}
                    >
                        Recent Calls
                    </button>
                    <button
                        data-tab="missed"
                        className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
                            currentTab === "missed"
                                ? "bg-background text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                        onClick={() => setCurrentTab("missed")}
                    >
                        Missed Calls
                    </button>
                    <button
                        data-tab="voicemail"
                        className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-all inline-flex items-center justify-center gap-1.5 ${
                            currentTab === "voicemail"
                                ? "bg-background text-foreground shadow-sm"
                                : "text-muted-foreground hover:text-foreground"
                        }`}
                        onClick={() => setCurrentTab("voicemail")}
                    >
                        Voicemail
                        {unreadVoicemails > 0 && (
                            <span id="vm-badge" className="bg-rose-500 text-white rounded-full px-1.5 py-0.2 text-[10px] font-bold leading-tight">
                                {unreadVoicemails}
                            </span>
                        )}
                    </button>
                </div>

                {/* List Container */}
                <Card className="border border-border/70 bg-card shadow-sm overflow-hidden">
                    <CardContent className="p-2">
                        <ul id="list" className="space-y-1.5">
                            {listErrorMessage ? (
                                <li className="p-4 text-center rounded-xl bg-muted/30">
                                    <div className="text-sm font-semibold text-rose-600">Could not load</div>
                                    <div className="text-xs text-muted-foreground mt-0.5">{listErrorMessage}</div>
                                </li>
                            ) : currentTab === "voicemail" ? (
                                voicemailsList.length === 0 ? (
                                    <li className="p-6 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
                                        <Voicemail className="w-8 h-8 text-muted-foreground/40" />
                                        <span>No voicemail</span>
                                    </li>
                                ) : (
                                    voicemailsList.map(v => (
                                        <li
                                            key={v.uid || v.id}
                                            className="p-3 rounded-xl border border-border/60 bg-background/50 hover:bg-muted/40 transition-colors space-y-2"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div
                                                    className="font-semibold text-sm text-foreground hover:text-primary hover:underline cursor-pointer flex items-center gap-2"
                                                    onClick={() => setDialNumber(v.from)}
                                                    title="Click to dial number"
                                                >
                                                    <Voicemail className="w-4 h-4 text-muted-foreground" />
                                                    <span>{v.contact_name || v.from || "Unknown"}</span>
                                                </div>
                                                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                                    {!v.is_read && (
                                                        <Badge className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 text-[10px] font-bold px-1.5 py-0">
                                                            NEW
                                                        </Badge>
                                                    )}
                                                    <span className="font-mono text-[11px]">{mmss(v.duration)}</span>
                                                </div>
                                            </div>
                                            <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                                                <Clock className="w-3 h-3 text-muted-foreground/70" />
                                                {new Date(v.created_at).toLocaleString()}
                                            </div>
                                            {v.contact_name && <p className="text-[11px] text-muted-foreground">{v.from}</p>}
                                            {v.contact_uid && <Link href={contactRecordHref(v.contact_uid)} className="text-[11px] text-primary hover:underline">Open AI Jigsaw record</Link>}
                                            {v.match_state === "ambiguous" && <p className="text-[11px] text-amber-700 dark:text-amber-400">Multiple contact matches</p>}
                                            {v.ready ? (
                                                <audio
                                                    controls
                                                    preload="none"
                                                    src={formatAudioUrl(v.audio_url)}
                                                    className="w-full h-8 mt-1.5 rounded-md"
                                                    onPlay={() => {
                                                        const readUrl = v.read_url || `${VOICE_BASE}/voice/api/voicemails/${v.uid || v.id}/read/`
                                                        api(readUrl, { method: "POST" }).catch(() => { })
                                                        setVoicemailsList(prev =>
                                                            prev.map(item =>
                                                                (item.uid === v.uid || item.id === v.id)
                                                                    ? { ...item, is_read: true }
                                                                    : item
                                                                )
                                                        )
                                                        setUnreadVoicemails(prev => Math.max(0, prev - 1))
                                                    }}
                                                />
                                            ) : (
                                                <div className="text-xs text-muted-foreground italic mt-1"> (processing…)</div>
                                            )}
                                        </li>
                                    ))
                                )
                            ) : filteredCalls.length === 0 ? (
                                <li className="p-6 text-center text-xs text-muted-foreground flex flex-col items-center gap-2">
                                    <PhoneMissed className="w-8 h-8 text-muted-foreground/40" />
                                    <span>{currentTab === "missed" ? "No missed calls" : "No calls yet"}</span>
                                </li>
                            ) : (
                                filteredCalls.map(c => {
                                    const isMissed = c.direction === "inbound" && c.status === "missed"
                                    const who = c.contact_name ? `${c.contact_name} · ${c.number}` : c.number
                                    const sub = `${new Date(c.started_at).toLocaleString()} · ${
                                        c.status === "completed" ? mmss(c.duration) : c.status.replace("_", " ")
                                    }${c.handled_by ? ` · ${c.handled_by}` : ""}`

                                    return (
                                        <li
                                            key={c.uid || c.id}
                                            className={`p-3 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                                                isMissed
                                                    ? "border-rose-500/20 bg-rose-500/5 hover:bg-rose-500/10"
                                                    : "border-border/60 bg-background/50 hover:bg-muted/40"
                                            }`}
                                        >
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div
                                                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                                        isMissed
                                                            ? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                                                            : c.direction === "inbound"
                                                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                                            : "bg-blue-500/10 text-blue-600 dark:text-blue-400"
                                                    }`}
                                                >
                                                    {isMissed ? (
                                                        <PhoneMissed className="w-4 h-4" />
                                                    ) : c.direction === "inbound" ? (
                                                        <PhoneIncoming className="w-4 h-4" />
                                                    ) : (
                                                        <PhoneOutgoing className="w-4 h-4" />
                                                    )}
                                                </div>
                                                <div className="min-w-0">
                                                    <div
                                                        className={`font-semibold text-xs sm:text-sm truncate hover:underline cursor-pointer flex items-center gap-1.5 ${
                                                            isMissed ? "text-rose-600 dark:text-rose-400" : "text-foreground"
                                                        }`}
                                                        onClick={() => { setDialNumber(c.number); setCallType(c.channel === "whatsapp" ? "whatsapp" : "phone") }}
                                                        title="Fill dial box with this number"
                                                    >
                                                        <span className="truncate">
                                                            {isMissed ? "✖ " : arrow[c.direction] + " "}
                                                            {who}
                                                        </span>
                                                        {c.has_voicemail && (
                                                            <Badge variant="outline" className="bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30 text-[10px] font-semibold px-1.5 py-0">
                                                                voicemail
                                                            </Badge>
                                                        )}
                                                    </div>
                                                    <div className="text-[11px] text-muted-foreground mt-0.5 truncate">
                                                        {callChannelLabel(c.channel)} · {sub}
                                                    </div>
                                                    {callFailureMessage(c) && <p className="text-xs text-rose-600 dark:text-rose-400 mt-1 whitespace-normal break-words">{callFailureMessage(c)}</p>}
                                                    {c.contact_uid && <Link href={contactRecordHref(c.contact_uid)} className="text-[11px] text-primary hover:underline">Open AI Jigsaw record</Link>}
                                                    {c.match_state === "ambiguous" && <p className="text-[11px] text-amber-700 dark:text-amber-400">Multiple contact matches</p>}
                                                </div>
                                            </div>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => { if (c.channel === "whatsapp") { setDialNumber(c.number); setCallType("whatsapp") } else void dial(c.number) }}
                                                className="h-8 px-2 text-xs text-muted-foreground hover:text-emerald-600 shrink-0"
                                                title={c.channel === "whatsapp" ? "Check WhatsApp call permission" : "Call this number"}
                                                disabled={isDialing || status !== "online" || !!activeCall || !!incomingCall}
                                            >
                                                <Phone className="w-3.5 h-3.5" />
                                            </Button>
                                        </li>
                                    )
                                })
                            )}
                        </ul>
                    </CardContent>
                </Card>

                <Card><CardContent className="p-4 space-y-3">
                    <Button variant="outline" onClick={() => setShowMessages(value => !value)} aria-expanded={showMessages}>WhatsApp &amp; SMS messages</Button>
                    {showMessages && <PhoneMessages />}
                </CardContent></Card>

                {/* Footer Notice */}
                <p className="text-center text-[11px] text-muted-foreground/80 py-2">
                    Not for emergency calls: dial 999 from your mobile.
                </p>
                    </div>

                </div>
            </div>

            <audio id="remoteAudio" autoPlay playsInline className="fixed -top-full -left-full opacity-0 pointer-events-none w-0 h-0" />
        </div>
    )
}
