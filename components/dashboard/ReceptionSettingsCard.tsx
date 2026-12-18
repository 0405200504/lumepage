'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Check, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import { useToast } from '../ui/Toast';
import {
  rotateReceptionAccessAction,
  setReceptionAccessAction,
  setReceptionArrivalAction,
} from '@/app/actions/reception';
import type { PresenceAskMode } from '@/lib/appointments/reception-settings';

/**
 * RECEPÇÃO — Configurações → Regras da Agenda.
 *
 * Duas chaves, as duas opcionais e salvas na hora (não esperam o "Salvar" do
 * formulário, como a foto de perfil):
 *
 *   Botão "Chegou"           a recepção marca a chegada e o celular avisa
 *   Tela só da recepção      um link que abre só a agenda do dia, sem valores
 *                            e sem o resto da conta
 *
 * O pedido de confirmação de presença pelo WhatsApp NÃO mora mais aqui: ele
 * vai dentro do lembrete do dia anterior e é ajustado junto com esse lembrete,
 * em Mensagens automáticas. O rodapé deste bloco aponta para lá.
 */

const ASK_LABEL: Record<PresenceAskMode, string> = {
  off: 'Hoje o lembrete não pede a confirmação.',
  link: 'Hoje o lembrete pede a confirmação com um link.',
  buttons: 'Hoje o lembrete pede a confirmação com botões na conversa.',
};

function Switch({
  checked, onChange, disabled, label,
}: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="tap relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
      style={{ background: checked ? 'var(--color-wine-700)' : 'var(--color-n-300)' }}
    >
      <span
        className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-1'}`}
        aria-hidden
      />
    </button>
  );
}

interface ReceptionSettingsCardProps {
  professionalId: string;
  initialArrival: boolean;
  initialAccess: { enabled: boolean; url: string | null };
  /** Como o lembrete do dia anterior pede a confirmação hoje (só para o recado do rodapé). */
  askMode: PresenceAskMode;
}

export function ReceptionSettingsCard({
  professionalId, initialArrival, initialAccess, askMode,
}: ReceptionSettingsCardProps) {
  const { success, error } = useToast();
  const [arrival, setArrival] = useState(initialArrival);
  const [access, setAccess] = useState(initialAccess.enabled && initialArrival);
  const [url, setUrl] = useState<string | null>(initialAccess.url);
  const [busy, setBusy] = useState<null | 'arrival' | 'access' | 'rotate'>(null);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [copied, setCopied] = useState(false);

  const toggleArrival = async (next: boolean) => {
    setBusy('arrival');
    try {
      const res = await setReceptionArrivalAction(professionalId, next);
      if (!res.success) { error('Não deu para salvar', res.error || 'Tente de novo.'); return; }
      setArrival(next);
      if (next) {
        success('Botão "Chegou" ligado', 'Ele aparece nos horários confirmados de hoje, na Agenda e em Agendamentos.');
      } else {
        // Sem o "Chegou", a tela da recepção para de abrir (o link continua guardado).
        setAccess(false);
        success('Botão "Chegou" desligado', 'A tela da recepção também parou de abrir.');
      }
    } catch {
      error('Erro', 'Falha ao salvar. Tente de novo.');
    } finally {
      setBusy(null);
    }
  };

  const toggleAccess = async (next: boolean) => {
    setBusy('access');
    try {
      const res = await setReceptionAccessAction(professionalId, next);
      if (!res.success) { error('Não deu para salvar', res.error || 'Tente de novo.'); return; }
      setAccess(res.enabled);
      setUrl(res.url);
      setConfirmRotate(false);
      if (res.enabled) {
        setArrival(true);
        success('Tela da recepção ligada', 'Copie o link e mande para quem atende na recepção.');
      } else {
        success('Tela da recepção desligada', 'O link parou de abrir.');
      }
    } catch {
      error('Erro', 'Falha ao salvar. Tente de novo.');
    } finally {
      setBusy(null);
    }
  };

  const rotate = async () => {
    setBusy('rotate');
    try {
      const res = await rotateReceptionAccessAction(professionalId);
      if (!res.success) { error('Não deu para trocar', res.error || 'Tente de novo.'); return; }
      setUrl(res.url);
      setConfirmRotate(false);
      success('Link trocado', 'O link antigo parou de funcionar. Mande o novo para a recepção.');
    } catch {
      error('Erro', 'Falha ao trocar o link. Tente de novo.');
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      error('Não deu para copiar', 'Selecione o link e copie à mão.');
    }
  };

  return (
    <div className="border-t border-n-200 pt-5 space-y-4">
      <div>
        <h4 className="text-caption font-bold text-n-700">Recepção</h4>
        <p className="text-caption text-n-600">
          Para quem tem alguém recebendo os clientes. Desligado, nada muda na sua agenda.
        </p>
      </div>

      {/* 1. Botão "Chegou" */}
      <div className="flex items-start gap-3">
        <Switch
          checked={arrival}
          onChange={toggleArrival}
          disabled={busy !== null}
          label={'Botão "Chegou"'}
        />
        <div className="min-w-0">
          <p className="text-caption font-bold text-n-700">Botão &quot;Chegou&quot;</p>
          <p className="text-caption text-n-600">
            Quando o cliente chega, a recepção toca em &quot;Chegou&quot; e o seu celular recebe o aviso de que ele
            está esperando.
          </p>
          {arrival && (
            <ul className="mt-1.5 space-y-1 text-caption text-n-600 list-disc pl-4">
              <li>O botão aparece no dia do atendimento, nos horários com a situação &quot;Confirmado&quot;: na Agenda, em Agendamentos e na tela da recepção.</li>
              <li>O aviso chega nos aparelhos com as notificações do Lume ativadas.</li>
            </ul>
          )}
        </div>
      </div>

      {/* 2. Tela só da recepção */}
      <div className="flex items-start gap-3">
        <Switch
          checked={access}
          onChange={toggleAccess}
          disabled={busy !== null}
          label="Tela só da recepção"
        />
        <div className="min-w-0 flex-1">
          <p className="text-caption font-bold text-n-700">Tela só da recepção</p>
          <p className="text-caption text-n-600">
            Um link que abre só a agenda do dia. Quem atende na recepção trabalha por ele, sem a sua senha e sem
            ver os números da conta.
          </p>

          {access && (
            <div className="mt-3 space-y-3 rounded-xl bg-surface-2/70 p-3.5">
              {url ? (
                <div className="space-y-2">
                  <label htmlFor="receptionDeskLink" className="text-caption font-medium text-n-600 block">
                    Link da recepção
                  </label>
                  <input
                    id="receptionDeskLink"
                    readOnly
                    value={url}
                    onFocus={(e) => e.currentTarget.select()}
                    className="field-input select-text font-mono text-caption"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={copy}
                      className="tap inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-wine-700 text-white text-caption font-semibold hover:bg-wine-800 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
                    >
                      {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                      {copied ? 'Copiado' : 'Copiar link'}
                    </button>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tap inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-surface text-heading text-caption font-semibold ring-1 ring-inset ring-line-strong/70 hover:bg-n-25 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700"
                    >
                      <ExternalLink className="h-4 w-4" aria-hidden />
                      Ver a tela
                    </a>
                  </div>
                </div>
              ) : (
                <p className="text-caption text-n-600">
                  Na conta de demonstração o link não é criado. Numa conta de verdade, ele aparece aqui para copiar.
                </p>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-caption font-bold text-n-700">Quem abre o link consegue</p>
                  <ul className="mt-1 space-y-1 text-caption text-n-600 list-disc pl-4">
                    <li>Ver a agenda do dia: nome, WhatsApp, serviço, horário e situação.</li>
                    <li>Marcar &quot;Chegou&quot; e &quot;Cliente confirmou&quot;.</li>
                    <li>Confirmar um pedido pendente, agendar, remarcar e cancelar, sempre em horário livre.</li>
                  </ul>
                </div>
                <div>
                  <p className="text-caption font-bold text-n-700">Não aparece ali</p>
                  <ul className="mt-1 space-y-1 text-caption text-n-600 list-disc pl-4">
                    <li>Valores, formas de pagamento e faturamento.</li>
                    <li>Financeiro, relatórios, produtos e estoque.</li>
                    <li>Observações dos atendimentos e a lista de clientes.</li>
                    <li>Configurações, mensagens automáticas e a sua página.</li>
                  </ul>
                </div>
              </div>

              {url && (
                <div className="border-t border-line pt-3">
                  <p className="text-caption text-n-600">
                    Não tem senha: quem tiver o link entra. Se a pessoa sair da equipe, troque o link e o antigo para
                    de funcionar na hora.
                  </p>
                  {!confirmRotate ? (
                    <button
                      type="button"
                      onClick={() => setConfirmRotate(true)}
                      disabled={busy !== null}
                      className="tap mt-2 inline-flex items-center gap-1.5 text-caption font-bold text-wine-700 hover:opacity-70 transition-opacity disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                      Trocar o link
                    </button>
                  ) : (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="text-caption font-semibold text-n-700">Trocar agora? O link atual para de abrir.</span>
                      <button
                        type="button"
                        onClick={rotate}
                        disabled={busy !== null}
                        className="tap inline-flex items-center h-9 px-3.5 rounded-full bg-danger-bg text-danger text-caption font-semibold ring-1 ring-inset ring-danger-border hover:bg-danger hover:text-white transition-colors disabled:opacity-50"
                      >
                        {busy === 'rotate' ? 'Trocando…' : 'Trocar'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRotate(false)}
                        disabled={busy !== null}
                        className="tap inline-flex items-center h-9 px-3.5 rounded-full text-caption font-semibold text-n-600 hover:bg-n-100 transition-colors disabled:opacity-50"
                      >
                        Deixar como está
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* A confirmação de presença mudou de lugar */}
      <div className="rounded-xl bg-surface-2/70 p-3.5">
        <p className="text-caption font-bold text-n-700">Confirmação de presença pelo WhatsApp</p>
        <p className="text-caption text-n-600">
          Fica em Mensagens automáticas, dentro do &quot;Lembrete — dia anterior&quot;: é nesse lembrete que o pedido
          vai, então o cliente recebe uma mensagem só. {ASK_LABEL[askMode]}
        </p>
        <Link
          href="/dashboard/whatsapp"
          className="tap mt-1.5 inline-flex items-center gap-1 text-caption font-bold text-wine-700 hover:opacity-70 transition-opacity"
        >
          Abrir Mensagens automáticas
        </Link>
      </div>
    </div>
  );
}

export default ReceptionSettingsCard;
