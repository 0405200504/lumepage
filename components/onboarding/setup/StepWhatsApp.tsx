'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, Copy, Loader2, QrCode, Smartphone } from 'lucide-react';
import { checkWhatsAppStatusAction, connectWhatsAppAction, setupWebhookAction } from '@/app/actions/whatsapp';
import { HowToList, StepTitle } from './parts';
import { inputClass, maskPhone } from './StepProfile';

type Mode = 'intro' | 'qr' | 'code' | 'connected';

const POLL_MS = 3000;

/**
 * Conectar o WhatsApp, o passo que mais assusta. Dois caminhos:
 *
 *  · no CELULAR, um QR Code não serve (não dá para fotografar a própria tela),
 *    então o caminho principal é o CÓDIGO: o Lume pede à uazapi um código de
 *    pareamento para o número dela, e ela digita no próprio WhatsApp;
 *  · no COMPUTADOR, o QR Code de sempre.
 *
 * Em qualquer um, a tela confere sozinha se conectou — ela não precisa voltar
 * e apertar nada.
 */
export function StepWhatsApp({
  initialPhone,
  connected,
  onConnected,
  brandName,
}: {
  initialPhone: string;
  connected: boolean;
  onConnected: () => void;
  brandName: string;
}) {
  const [mode, setMode] = useState<Mode>(connected ? 'connected' : 'intro');
  const [isMobile, setIsMobile] = useState(false);
  const [phone, setPhone] = useState(maskPhone(initialPhone));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qrImg, setQrImg] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const doneRef = useRef(connected);

  useEffect(() => {
    // Celular ou tablet: a mesma tela não consegue fotografar o próprio QR.
    const mq = window.matchMedia('(max-width: 1023px), (pointer: coarse)');
    const check = () => setIsMobile(mq.matches);
    check();
    mq.addEventListener('change', check);
    return () => mq.removeEventListener('change', check);
  }, []);

  const markConnected = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    setMode('connected');
    setupWebhookAction().catch(() => {});
    onConnected();
  }, [onConnected]);

  const start = async (kind: 'qr' | 'code') => {
    setLoading(true);
    setError(null);
    const res = await connectWhatsAppAction(kind === 'code' ? { phone } : undefined).catch(() => null);
    setLoading(false);
    if (!res || !res.success) {
      setError(!res ? 'Não conseguimos falar com o WhatsApp agora. Tente de novo em instantes.' : res.error || 'Não deu certo. Tente de novo.');
      return;
    }
    if (res.alreadyConnected) { markConnected(); return; }
    if (res.paircode) { setCode(res.paircode); setMode('code'); return; }
    if (res.qrcode) {
      const raw = res.qrcode;
      const src = raw.startsWith('data:image') ? raw
        : /^(iVBORw0KG|\/9j\/)/.test(raw) ? `data:image/png;base64,${raw}`
        : await QRCode.toDataURL(raw, { width: 280, margin: 1 }).catch(() => null);
      if (!src) { setError('Não foi possível mostrar o QR Code. Tente de novo.'); return; }
      setQrImg(src);
      setMode('qr');
      return;
    }
    setError('O WhatsApp não devolveu o código. Tente de novo.');
  };

  // Com o código ou o QR na tela, confere de 3 em 3 segundos — e na hora em
  // que ela volta do WhatsApp para o Lume.
  useEffect(() => {
    if (mode !== 'qr' && mode !== 'code') return;
    let alive = true;
    const check = async () => {
      if (document.hidden) return;
      const r = await checkWhatsAppStatusAction().catch(() => null);
      if (alive && r?.status === 'open') markConnected();
    };
    const t = setInterval(check, POLL_MS);
    document.addEventListener('visibilitychange', check);
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', check); };
  }, [mode, markConnected]);

  const copyCode = async () => {
    if (!code) return;
    try { await navigator.clipboard.writeText(code.replace(/\s/g, '')); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* sem permissão */ }
  };

  if (mode === 'connected') {
    return (
      <div>
        <StepTitle eyebrow="WhatsApp" title="Seu WhatsApp está conectado!">
          A partir de agora o Lume confirma e lembra suas clientes sozinho, pelo seu número.
        </StepTitle>
        <div className="flex items-center gap-4 rounded-surface bg-success-bg p-5 ring-1 ring-inset ring-success-border">
          <CheckCircle2 className="h-8 w-8 shrink-0 text-success" aria-hidden />
          <p className="text-body-sm text-n-700">
            Você escolhe quais mensagens mandar e muda os textos na aba <strong className="text-heading">Mensagens automáticas</strong>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <StepTitle eyebrow="WhatsApp · opcional" title="Quer que o Lume avise suas clientes por você?">
        Conectando o seu WhatsApp, a confirmação e o lembrete saem sozinhos — e cai muito o número de faltas.
      </StepTitle>

      {mode === 'intro' && (
        <>
          {/* Exemplo do que a cliente recebe: vale mais que explicar. */}
          <div className="rounded-surface bg-[#EFE7DD] p-4 space-y-2" aria-label="Exemplo de mensagens">
            <p className="text-center text-[11px] font-semibold text-n-500">Exemplo do que a cliente recebe</p>
            <Bubble>Oi, Carla! Seu horário de <b>Manicure</b> com {brandName || 'o studio'} está confirmado para sexta, às 14h.</Bubble>
            <Bubble>Passando para lembrar: amanhã às 14h é o seu horário. Até lá!</Bubble>
          </div>

          {isMobile ? (
            <div className="mt-6 space-y-4">
              <label className="block">
                <span className="block text-label text-heading mb-2">Qual número você usa no WhatsApp?</span>
                <input className={inputClass} type="tel" inputMode="numeric" value={phone} onChange={(e) => setPhone(maskPhone(e.target.value))} placeholder="(00) 00000-0000" />
              </label>
              <button
                type="button"
                onClick={() => start('code')}
                disabled={loading}
                className="tap w-full h-14 inline-flex items-center justify-center gap-2 rounded-full bg-wine-700 text-white text-body font-bold shadow-[var(--shadow-wine)] transition-ui hover:bg-wine-800 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
              >
                {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Smartphone className="h-5 w-5" aria-hidden />}
                Conectar com um código
              </button>
              <button type="button" onClick={() => start('qr')} disabled={loading} className="w-full h-11 text-body-sm font-semibold text-n-600 hover:text-heading transition-ui rounded-full">
                Estou com outra tela por perto — usar QR Code
              </button>
            </div>
          ) : (
            <div className="mt-6 space-y-3">
              <button
                type="button"
                onClick={() => start('qr')}
                disabled={loading}
                className="tap w-full h-14 inline-flex items-center justify-center gap-2 rounded-full bg-wine-700 text-white text-body font-bold shadow-[var(--shadow-wine)] transition-ui hover:bg-wine-800 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
              >
                {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <QrCode className="h-5 w-5" aria-hidden />}
                Mostrar o QR Code
              </button>
              <button type="button" onClick={() => setIsMobile(true)} className="w-full h-11 text-body-sm font-semibold text-n-600 hover:text-heading transition-ui rounded-full">
                Prefiro conectar com um código
              </button>
            </div>
          )}
        </>
      )}

      {mode === 'qr' && qrImg && (
        <div className="sm:flex sm:items-start sm:gap-8">
          <div className="mx-auto sm:mx-0 w-[232px] shrink-0 rounded-surface bg-white p-3 shadow-[var(--shadow-md)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrImg} alt="QR Code para conectar o WhatsApp" className="w-full h-auto" />
          </div>
          <div className="mt-6 sm:mt-1 flex-1">
            <p className="text-label text-heading mb-3">Pegue o celular e faça assim:</p>
            <HowToList steps={[
              <>Abra o <b>WhatsApp</b>.</>,
              <>Toque em <b>⋮</b> (Android) ou em <b>Configurações</b> (iPhone) e depois em <b>Aparelhos conectados</b>.</>,
              <>Toque em <b>Conectar um aparelho</b> e aponte a câmera para este código.</>,
            ]} />
            <Waiting />
          </div>
        </div>
      )}

      {mode === 'code' && code && (
        <div>
          <div className="rounded-surface bg-surface p-5 text-center ring-1 ring-inset ring-line shadow-[var(--shadow-sm)]">
            <p className="text-caption font-semibold text-n-500">Seu código</p>
            <p className="mt-1 text-[2rem] font-bold tracking-[0.18em] text-heading tabular-nums">{code}</p>
            <button
              type="button"
              onClick={copyCode}
              className="tap mt-3 inline-flex h-11 items-center gap-2 rounded-full bg-n-100 px-5 text-body-sm font-semibold text-heading transition-ui hover:bg-n-150"
            >
              <Copy className="h-4 w-4" aria-hidden /> {copied ? 'Copiado!' : 'Copiar código'}
            </button>
          </div>
          <p className="mt-6 text-label text-heading mb-3">Agora, no WhatsApp:</p>
          <HowToList steps={[
            <>Toque em <b>⋮</b> (Android) ou em <b>Configurações</b> (iPhone) e depois em <b>Aparelhos conectados</b>.</>,
            <>Toque em <b>Conectar um aparelho</b> e, embaixo da câmera, em <b>Conectar com número de telefone</b>.</>,
            <>Digite (ou cole) o código acima. Depois é só voltar para cá.</>,
          ]} />
          <Waiting />
        </div>
      )}

      {error && <p role="alert" className="mt-4 text-body-sm font-semibold text-danger">{error}</p>}
    </div>
  );
}

function Bubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="max-w-[88%] rounded-2xl rounded-tl-md bg-white px-3.5 py-2.5 text-body-sm text-n-800 leading-snug shadow-[0_1px_0.5px_rgba(0,0,0,0.13)]">
      {children}
    </div>
  );
}

function Waiting() {
  return (
    <p className="mt-6 flex items-center gap-2 text-caption text-n-500" aria-live="polite">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Esperando você conectar… esta tela muda sozinha.
    </p>
  );
}
