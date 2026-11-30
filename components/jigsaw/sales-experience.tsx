'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Volume2, VolumeX, X, Check } from 'lucide-react';
import './sales-agent.css';
import { SalesAudioController } from './sales-audio';
import { useBusinessCallActivity } from './business-call-activity';

const MUSIC: Record<string, string> = { overview: 'orchestra', navigator: 'ride', 'call-list': 'fifth', 'ai-calls': 'fifth', 'calls-made': 'fifth', 'follow-ups': 'fifth', 'emails-sent': 'fifth', opportunities: 'fifth', appointments: 'fifth', pipeline: 'swan', clients: 'swan', contacts: 'swan', reports: 'toccata' };
const FeedbackContext = createContext({ success: (_name?: string) => {}, failure: () => {}, win: (_name: string) => {} });
export const useSalesFeedback = () => useContext(FeedbackContext);

/** Audio is opt-in, local to this workspace and stopped when it unmounts. */
export function SalesExperience({ section, children }: { section: string; children: ReactNode }) {
  const [enabled, setEnabled] = useState(false), [won, setWon] = useState('');
  const busy = useBusinessCallActivity();
  const allowed = useRef(false), controller = useRef<SalesAudioController | null>(null);
  if (controller.current === null) controller.current = new SalesAudioController();
  const winTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const sound = useCallback((happy = true) => {
    if (!allowed.current) return;
    try {
      const context = audioContext.current || new AudioContext(); audioContext.current = context;
      void context.resume().catch(() => {});
      const oscillator = context.createOscillator(), gain = context.createGain();
      oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(happy ? 660 : 170, context.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(happy ? 990 : 110, context.currentTime + .13);
      gain.gain.setValueAtTime(.025, context.currentTime); gain.gain.exponentialRampToValueAtTime(.001, context.currentTime + .2);
      oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + .2);
    } catch { /* Optional audio never controls saving or calling. */ }
  }, []);
  const play = useCallback((name: string) => {
    void controller.current?.playTrack(name).then(result => {
      if (result === 'blocked') { allowed.current = false; setEnabled(false); }
    }).catch(() => { allowed.current = false; setEnabled(false); });
  }, []);
  useEffect(() => { try { setEnabled(localStorage.getItem('jigsaw-sound') === 'on'); } catch {} }, []);
  useEffect(() => {
    allowed.current = enabled && !busy;
    controller.current?.setAllowed(allowed.current);
    if (busy) { void audioContext.current?.suspend().catch(() => {}); return; }
    if (enabled && MUSIC[section]) play(MUSIC[section]);
  }, [enabled, busy, section, play]);
  useEffect(() => () => {
    allowed.current = false; controller.current?.setAllowed(false);
    if (winTimer.current) clearTimeout(winTimer.current);
    void audioContext.current?.close().catch(() => {});
  }, []);
  const toggle = () => {
    const next = !enabled; allowed.current = next && !busy; controller.current?.setAllowed(allowed.current);
    setEnabled(next); try { localStorage.setItem('jigsaw-sound', next ? 'on' : 'off'); } catch {}
    if (allowed.current) { sound(true); play(MUSIC[section] || 'orchestra'); }
  };
  const win = (name: string) => {
    setWon(name); if (winTimer.current) clearTimeout(winTimer.current);
    winTimer.current = setTimeout(() => setWon(''), 3600);
    if (allowed.current) controller.current?.sting();
  };
  return <FeedbackContext.Provider value={{ success: () => sound(true), failure: () => sound(false), win }}><div className="sales-agent-workspace"><div className="sales-page-wipe" key={`wipe-${section}`} aria-hidden="true" /><div className="sales-page-entry" key={section}>{children}</div><button type="button" className="jigsaw-btn sales-sound" onClick={toggle} aria-pressed={enabled} title={busy ? 'Sales audio pauses during business calls' : undefined}>{enabled ? <Volume2 size={16} /> : <VolumeX size={16} />} Sound {enabled ? busy ? 'Paused During Call' : 'On' : 'Off'}</button>{won && <div className="sales-win-backdrop" role="dialog" aria-modal="true" aria-label="Client Won" onClick={() => setWon('')}><div className="sales-win"><button className="sales-win-close" onClick={() => setWon('')} aria-label="Close celebration"><X size={20} /></button><span className="sales-win-seal"><Check size={48} /></span><strong>Client Won</strong><p>{won}</p><span className="sales-confetti" aria-hidden="true">✦ · ✧ · ✦ · ✧ · ✦</span></div></div>}</div></FeedbackContext.Provider>;
}

export function SalesNumber({ value, suffix = '' }: { value: number; suffix?: string }) {
  const [shown, setShown] = useState(value), started = useRef(false);
  useEffect(() => {
    if (started.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(value); return; }
    started.current = true; const start = performance.now(); let frame = 0;
    const tick = (now: number) => { const progress = Math.min(1, (now - start) / 650); setShown(Math.round(value * (1 - Math.pow(1 - progress, 3)))); if (progress < 1) frame = requestAnimationFrame(tick); };
    frame = requestAnimationFrame(tick); return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span>{shown.toLocaleString()}{suffix}</span>;
}
