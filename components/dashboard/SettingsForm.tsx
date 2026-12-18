'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Professional, Setting, ConfirmationMode, GoogleCalendarConnection } from '@/types/database';
import { Save, Sparkles, User, Settings as SettingsIcon, Paintbrush, Link as LinkIcon, Calendar } from 'lucide-react';
import { useToast } from '../ui/Toast';
import { updateProfessionalAction, updateSettingsAction } from '@/app/actions/professional';
import { uploadSiteImageAction } from '@/app/actions/site';
import { Avatar } from '../ui/Avatar';
import { Camera, Trash2 } from 'lucide-react';
import { BookingAppearance } from './BookingAppearance';
import { parseHex, BOOKING_DEFAULT_COLOR } from '@/lib/booking/color';
import { normalizeBookingFont } from '@/lib/booking/fonts';
import { formatDateTimeBR } from '@/lib/format';

interface SettingsFormProps {
  professional: Professional;
  settings: Setting | null;
  googleConnection?: GoogleCalendarConnection | null;
  /** Resultado do OAuth do Google (?google=... no retorno do callback). */
  googleStatus?: string | null;
}

/** Recado para cada retorno possível da conexão com o Google. */
const GOOGLE_STATUS: Record<string, { tipo: 'ok' | 'erro'; titulo: string; texto: string }> = {
  success: { tipo: 'ok', titulo: 'Google Agenda conectada', texto: 'Seus agendamentos passam a aparecer na sua agenda do Google.' },
  cancelado: { tipo: 'erro', titulo: 'Conexão cancelada', texto: 'Você fechou a tela do Google antes de autorizar.' },
  conta_diferente: { tipo: 'erro', titulo: 'Conta diferente', texto: 'A autorização voltou para outra conta Lume. Entre na conta certa e tente de novo.' },
  nao_configurado: { tipo: 'erro', titulo: 'Integração indisponível', texto: 'A conexão com o Google ainda não foi configurada no servidor.' },
  error: { tipo: 'erro', titulo: 'Não deu certo', texto: 'Não foi possível concluir a conexão com o Google. Tente de novo.' },
};

export const SettingsForm: React.FC<SettingsFormProps> = ({
  professional,
  settings,
  googleConnection,
  googleStatus,
}) => {
  const router = useRouter();
  const { success, error } = useToast();
  const [activeTab, setActiveTab] = useState<'profile' | 'agenda' | 'branding' | 'integrations'>(
    googleStatus ? 'integrations' : 'profile'
  );
  const [syncing, setSyncing] = useState(false);
  const googleAviso = googleStatus ? GOOGLE_STATUS[googleStatus] ?? GOOGLE_STATUS.error : null;
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Foto de perfil: salva na hora (não espera o "Salvar" do formulário).
  const [photoUrl, setPhotoUrl] = useState<string | null>(professional.profile_image_url ?? null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoInputRef = React.useRef<HTMLInputElement>(null);

  const savePhoto = async (url: string | null) => {
    setPhotoBusy(true);
    try {
      const res = await updateProfessionalAction(professional.id, { profile_image_url: url });
      if (!res.success) throw new Error(res.error);
      setPhotoUrl(url);
      success(url ? 'Foto atualizada' : 'Foto removida', url ? 'Sua foto já aparece no painel.' : 'Voltou a aparecer suas iniciais.');
      router.refresh();
    } catch (e: unknown) {
      error('Não deu', e instanceof Error && e.message ? e.message : 'Não foi possível salvar a foto.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const onPhotoChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('kind', 'perfil');
      const up = await uploadSiteImageAction(professional.id, fd);
      if (!up.success) throw new Error(up.error);
      await savePhoto(up.url);
    } catch (err: unknown) {
      error('Não deu', err instanceof Error && err.message ? err.message : 'Não foi possível enviar a foto.');
      setPhotoBusy(false);
    }
  };

  // Estados de Cadastro
  const [name, setName] = useState(professional.name);
  const [brandName, setBrandName] = useState(professional.brand_name);
  const [whatsapp, setWhatsapp] = useState(professional.whatsapp);
  const [email, setEmail] = useState(professional.email);
  const [instagram, setInstagram] = useState(professional.instagram || '');
  const [description, setDescription] = useState(professional.description || '');
  const [publicBio, setPublicBio] = useState(professional.public_bio || '');
  const [address, setAddress] = useState(professional.address || '');
  const [city, setCity] = useState(professional.city || '');
  const [state, setState] = useState(professional.state || '');

  // Estados de Configurações de Agenda
  const [confirmationMode, setConfirmationMode] = useState<ConfirmationMode>(settings?.confirmation_mode || 'manual');
  const [minNoticeHours, setMinNoticeHours] = useState(settings?.min_notice_hours || 3);
  const [maxDaysAhead, setMaxDaysAhead] = useState(settings?.max_days_ahead || 30);
  const [showPricePublic, setShowPricePublic] = useState(settings?.show_price_public ?? true);
  const [publicSlotsLimit, setPublicSlotsLimit] = useState<number>(settings?.public_slots_limit ?? 0);

  // Sinal / Antecipação (anti no-show)
  const [requiresDeposit, setRequiresDeposit] = useState(settings?.requires_deposit ?? false);
  const [depositInstructions, setDepositInstructions] = useState(
    settings?.deposit_instructions ||
    'Para confirmar seu horário, é necessário um sinal de 50% via Pix. Envie o comprovante pelo WhatsApp após agendar. 💛'
  );

  // Recepção (opcional): confirmação do cliente e aviso de chegada
  const [receptionEnabled, setReceptionEnabled] = useState(settings?.reception_enabled ?? false);
  // Dentro da recepção: o lembrete automático da véspera leva um botão de confirmar.
  const [receptionButton, setReceptionButton] = useState(settings?.reception_button ?? false);
  // Reagendar pelo lembrete: quem liga a recepção já vê marcado (só `false` desliga).
  const [receptionReschedule, setReceptionReschedule] = useState(settings?.reception_reschedule !== false);

  // Mantém os valores atuais do BD para não sobrescrever ao salvar as outras abas
  const whatsappConfirmation = settings?.whatsapp_confirmation_message ||
    'Oi, {nome}! Tudo bem? Passando para confirmar seu agendamento de {servico} no dia {data} às {horario}.';
  const whatsappCancel = settings?.whatsapp_cancel_message ||
    'Oi, {nome}! Seu agendamento de {servico} no dia {data} às {horario} precisou ser cancelado. Motivo: {motivo}.';

  // Estados de Branding
  // Estes DOIS hex não são tokens de interface: são DADO. É a cor de marca que
  // a profissional escolhe para a página pública dela, salva no banco. O valor
  // aqui é só o padrão de quem ainda não escolheu — e o padrão é a marca Lume.
  const [primaryColor, setPrimaryColor] = useState(professional.primary_color || '#6B1525');
  const [bookingFont, setBookingFont] = useState<string>(normalizeBookingFont(settings?.booking_font));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);

    try {
      // 1. Atualizar profissional
      const pRes = await updateProfessionalAction(professional.id, {
        name,
        brand_name: brandName,
        whatsapp: whatsapp.replace(/\D/g, ''),
        email,
        instagram: instagram || null,
        description: description || null,
        public_bio: publicBio || null,
        address: address || null,
        city: city || null,
        state: state || null,
        // Código incompleto no campo → mantém a cor que já estava salva.
        primary_color: parseHex(primaryColor) ?? parseHex(professional.primary_color) ?? BOOKING_DEFAULT_COLOR,
      });

      // 2. Atualizar configurações
      const sRes = await updateSettingsAction(professional.id, {
        confirmation_mode: confirmationMode,
        min_notice_hours: minNoticeHours,
        max_days_ahead: maxDaysAhead,
        show_price_public: showPricePublic,
        public_slots_limit: publicSlotsLimit,
        whatsapp_confirmation_message: whatsappConfirmation,
        whatsapp_cancel_message: whatsappCancel,
        requires_deposit: requiresDeposit,
        deposit_instructions: depositInstructions,
        booking_font: bookingFont,
        reception_enabled: receptionEnabled,
        reception_button: receptionButton,
        reception_reschedule: receptionReschedule,
      });

      if (pRes.success && sRes.success) {
        success('Salvo!', 'Configurações de perfil e agenda atualizadas com sucesso.');
        router.refresh();
      } else {
        error('Falha ao salvar', pRes.error || sRes.error || 'Ocorreu um erro.');
      }
    } catch (e) {
      error('Erro', 'Ocorreu uma falha no salvamento.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col lg:flex-row gap-6 select-none max-w-5xl">
      {/* Abas Laterais */}
      {/* O trilho de abas era um cartão de raio 24 com o item ativo pintado
          de vinho sólido e halo — seis retângulos vinho competindo com o botão
          "Salvar" da tela. Virou uma lista com hairline: o ativo ganha fundo
          wine-50 e um traço de 2px na aresta, do jeito que um seletor marca. */}
      <div data-tour="module-action" className="w-full lg:w-60 shrink-0 card overflow-hidden self-start flex flex-row lg:flex-col overflow-x-auto scrollbar-none">
        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className={`relative flex items-center gap-2.5 px-4 min-h-11 mono-micro transition-ui w-full cursor-pointer whitespace-nowrap
            border-b border-line last:border-b-0 lg:border-b lg:last:border-b-0 ${
            activeTab === 'profile'
              ? 'bg-wine-50 text-wine-700 before:absolute before:left-0 before:top-0 before:bottom-0 before:w-[2px] before:bg-wine-700'
              : 'text-n-600 hover:bg-n-25 hover:text-heading'
          }`}
        >
          <User className="h-4 w-4" />
          <span>Perfil Comercial</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('agenda')}
          className={`relative flex items-center gap-2.5 px-4 min-h-11 mono-micro transition-ui w-full cursor-pointer whitespace-nowrap
            border-b border-line last:border-b-0 lg:border-b lg:last:border-b-0 ${
            activeTab === 'agenda'
              ? 'bg-wine-50 text-wine-700 before:absolute before:left-0 before:top-0 before:bottom-0 before:w-[2px] before:bg-wine-700'
              : 'text-n-600 hover:bg-n-25 hover:text-heading'
          }`}
        >
          <SettingsIcon className="h-4 w-4" />
          <span>Regras de Agenda</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('branding')}
          className={`relative flex items-center gap-2.5 px-4 min-h-11 mono-micro transition-ui w-full cursor-pointer whitespace-nowrap
            border-b border-line last:border-b-0 lg:border-b lg:last:border-b-0 ${
            activeTab === 'branding'
              ? 'bg-wine-50 text-wine-700 before:absolute before:left-0 before:top-0 before:bottom-0 before:w-[2px] before:bg-wine-700'
              : 'text-n-600 hover:bg-n-25 hover:text-heading'
          }`}
        >
          <Paintbrush className="h-4 w-4" />
          <span>Identidade Visual</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('integrations')}
          className={`relative flex items-center gap-2.5 px-4 min-h-11 mono-micro transition-ui w-full cursor-pointer whitespace-nowrap
            border-b border-line last:border-b-0 lg:border-b lg:last:border-b-0 ${
            activeTab === 'integrations'
              ? 'bg-wine-50 text-wine-700 before:absolute before:left-0 before:top-0 before:bottom-0 before:w-[2px] before:bg-wine-700'
              : 'text-n-600 hover:bg-n-25 hover:text-heading'
          }`}
        >
          <LinkIcon className="h-4 w-4" />
          <span>Integrações</span>
        </button>
      </div>

      {/* Formulário Principal */}
      <form onSubmit={handleSave} className="flex-1 card p-5 md:p-6 space-y-6">
        
        {/* ABA: Perfil */}
        {activeTab === 'profile' && (
          <div className="space-y-6">
            <div>
              <h3 className="text-body font-bold text-n-800 tracking-tight">Cadastro do Profissional</h3>
              <p className="text-caption text-n-600 mt-1">Configure seus dados cadastrais, redes sociais e endereço comercial.</p>
            </div>

            {/* Foto de perfil: aparece no topo do painel e, se a página
                pública usar foto, lá também. Salva na hora. */}
            <div className="flex items-center gap-4">
              <Avatar name={brandName || name} src={photoUrl} size="xl" />
              <div className="min-w-0">
                <p className="text-label font-semibold text-heading">Foto de perfil</p>
                <p className="text-caption text-n-500 mt-0.5">JPG, PNG ou WEBP, até 5 MB.</p>
                <div className="flex flex-wrap gap-2 mt-2.5">
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    disabled={photoBusy}
                    className="tap inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-wine-700 text-white text-caption font-semibold hover:bg-wine-800 transition-ui disabled:opacity-60"
                  >
                    <Camera className="h-4 w-4" aria-hidden />
                    {photoBusy ? 'Enviando…' : photoUrl ? 'Trocar foto' : 'Escolher foto'}
                  </button>
                  {photoUrl && (
                    <button
                      type="button"
                      onClick={() => savePhoto(null)}
                      disabled={photoBusy}
                      className="tap inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border border-line text-n-600 text-caption font-semibold hover:bg-n-50 hover:text-danger transition-ui disabled:opacity-60"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                      Remover
                    </button>
                  )}
                </div>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  className="sr-only"
                  onChange={onPhotoChosen}
                  tabIndex={-1}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="mono-micro text-n-500 block mb-1.5">
                  Seu Nome Completo
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="field-input"
                />
              </div>

              <div>
                <label className="mono-micro text-n-500 block mb-1.5">
                  Nome da Clínica / Marca
                </label>
                <input
                  type="text"
                  required
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  className="field-input"
                />
              </div>

              <div>
                <label className="mono-micro text-n-500 block mb-1.5">
                  Número do WhatsApp
                </label>
                <input
                  type="tel"
                  required
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  className="field-input"
                />
              </div>

              <div>
                <label className="mono-micro text-n-500 block mb-1.5">
                  E-mail de Login
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="field-input"
                />
              </div>

              <div>
                <label className="mono-micro text-n-500 block mb-1.5">
                  Nome de Usuário Instagram
                </label>
                <input
                  type="text"
                  placeholder="Ex: @amandacosta.estetica"
                  value={instagram}
                  onChange={(e) => setInstagram(e.target.value)}
                  className="field-input"
                />
              </div>

              <div>
                <label className="mono-micro text-n-500 block mb-1.5">
                  Descrição Curta (Bio Rápida)
                </label>
                <input
                  type="text"
                  placeholder="Especialista em cílios e estética facial..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="field-input"
                />
              </div>
            </div>

            <div>
              <label className="mono-micro text-n-500 block mb-1.5">
                Sobre Você / Biografia Pública (Exibida no topo do agendamento)
              </label>
              <textarea
                rows={3}
                value={publicBio}
                onChange={(e) => setPublicBio(e.target.value)}
                className="field-input"
              />
            </div>

            {/* Endereço */}
            <div className="border-t border-n-100 pt-5 space-y-4">
              <h4 className="text-caption font-bold text-n-400 uppercase tracking-wider">Local de Atendimento</h4>
              <p className="text-caption text-n-600 -mt-2">
                Atende em mais de um lugar, como outra cidade ou outra clínica?{' '}
                <a href="/dashboard/availability" className="font-semibold text-wine-700 hover:underline">Cadastre os locais em Disponibilidade</a>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="mono-micro text-n-500 block mb-1.5">
                    Endereço Completo
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="field-input"
                  />
                </div>

                <div>
                  <label className="mono-micro text-n-500 block mb-1.5">
                    Cidade / Estado
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="São Paulo"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="field-input"
                    />
                    <input
                      type="text"
                      placeholder="SP"
                      maxLength={2}
                      value={state}
                      onChange={(e) => setState(e.target.value.toUpperCase())}
                      className="block w-12 px-2 py-2 border border-n-200 rounded-xl text-caption text-center font-bold"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ABA: Regras da Agenda */}
        {activeTab === 'agenda' && (
          <div className="space-y-6">
            <div>
              <h3 className="text-body font-bold text-n-800 tracking-tight">Regras Comerciais de Agendamento</h3>
              <p className="text-caption text-n-600 mt-1">Configure permissões, aviso prévio mínimo e antecedência máxima.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="mono-micro text-n-500 block mb-1.5">
                  Confirmação de Agendamento
                </label>
                <select
                  value={confirmationMode}
                  onChange={(e) => setConfirmationMode(e.target.value as ConfirmationMode)}
                  className="field-input"
                >
                  <option value="manual">Manual (Aprovado por você no painel)</option>
                  <option value="automatic">Automático (Cai confirmado direto)</option>
                </select>
              </div>

              <div>
                <label className="mono-micro text-n-500 block mb-1.5">
                  Aviso Prévio Mínimo (Horas)
                </label>
                <input
                  type="number"
                  min={0}
                  value={minNoticeHours}
                  onChange={(e) => setMinNoticeHours(parseInt(e.target.value, 10) || 0)}
                  className="field-input"
                />
                <span className="text-caption text-n-400 mt-1 block">
                  Evita que clientes reservem horários muito próximos ao momento atual.
                </span>
              </div>

              <div>
                <label className="mono-micro text-n-500 block mb-1.5">
                  Limite de Antecedência Máxima (Dias)
                </label>
                <input
                  type="number"
                  min={1}
                  value={maxDaysAhead}
                  onChange={(e) => setMaxDaysAhead(parseInt(e.target.value, 10) || 30)}
                  className="field-input"
                />
                <span className="text-caption text-n-400 mt-1 block">
                  Determina até quantos dias no futuro os clientes podem agendar horários.
                </span>
              </div>

              <div className="flex items-center gap-2 self-center pt-4">
                <input
                  type="checkbox"
                  id="showPrice"
                  checked={showPricePublic}
                  onChange={(e) => setShowPricePublic(e.target.checked)}
                  className="h-4.5 w-4.5 rounded-sm border-n-200 text-wine-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 cursor-pointer"
                />
                <label htmlFor="showPrice" className="text-caption font-bold text-n-700 cursor-pointer">
                  Exibir preços dos serviços na página pública
                </label>
              </div>
            </div>

            {/* Limite de horários exibidos na página pública */}
            <div className="border-t border-n-200 pt-5 space-y-3">
              <div>
                <label className="mono-micro text-n-500 block mb-1.5">
                  Horários exibidos na página pública
                </label>
                <select
                  value={[0, 3, 5, 8].includes(publicSlotsLimit) ? String(publicSlotsLimit) : 'custom'}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (v === 'custom') setPublicSlotsLimit(prev => ([0, 3, 5, 8].includes(prev) ? 4 : prev));
                    else setPublicSlotsLimit(parseInt(v, 10));
                  }}
                  className="field-input"
                >
                  <option value="0">Mostrar todos os horários disponíveis</option>
                  <option value="3">Mostrar até 3 horários por dia</option>
                  <option value="5">Mostrar até 5 horários por dia</option>
                  <option value="8">Mostrar até 8 horários por dia</option>
                  <option value="custom">Quantidade personalizada…</option>
                </select>
                {![0, 3, 5, 8].includes(publicSlotsLimit) && (
                  <input
                    type="number"
                    min={1}
                    value={publicSlotsLimit}
                    onChange={(e) => setPublicSlotsLimit(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="field-input"
                    placeholder="Quantidade de horários por dia"
                  />
                )}
                <span className="text-caption text-n-400 mt-1 block">
                  Afeta apenas o que a cliente vê. Você continua enxergando todos os horários no seu painel. Os horários mostrados são distribuídos ao longo do dia.
                </span>
              </div>
            </div>

            {/* Sinal / Antecipação (anti no-show) */}
            <div className="border-t border-n-200 pt-5 space-y-4">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  id="requiresDeposit"
                  checked={requiresDeposit}
                  onChange={(e) => setRequiresDeposit(e.target.checked)}
                  className="h-4.5 w-4.5 mt-0.5 rounded-sm border-n-200 text-wine-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 cursor-pointer"
                />
                <label htmlFor="requiresDeposit" className="cursor-pointer">
                  <span className="text-caption font-bold text-n-700 block">Exigir sinal / antecipação para reservar</span>
                  <span className="text-caption text-n-600">Reduz faltas: a cliente vê o aviso de sinal ao agendar.</span>
                </label>
              </div>

              {requiresDeposit && (
                <div>
                  <label className="mono-micro text-n-500 block mb-1.5">
                    Instruções de Sinal (exibidas na página de agendamento)
                  </label>
                  <textarea
                    rows={3}
                    value={depositInstructions}
                    onChange={(e) => setDepositInstructions(e.target.value)}
                    className="field-input"
                  />
                </div>
              )}
            </div>

            {/* Recepção (opcional): confirmação do cliente e aviso de chegada */}
            <div className="border-t border-n-200 pt-5 space-y-3">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  id="receptionEnabled"
                  checked={receptionEnabled}
                  onChange={(e) => setReceptionEnabled(e.target.checked)}
                  className="h-4.5 w-4.5 mt-0.5 rounded-sm border-n-200 text-wine-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 cursor-pointer"
                />
                <label htmlFor="receptionEnabled" className="cursor-pointer">
                  <span className="text-caption font-bold text-n-700 block">Usar a recepção: confirmação e chegada do cliente</span>
                  <span className="text-caption text-n-600">Para quem tem recepcionista ou quer acompanhar quem confirmou. Desligado, nada muda na sua agenda.</span>
                </label>
              </div>

              {receptionEnabled && (
                <ul className="ml-7 space-y-1.5 text-caption text-n-600 list-disc pl-4">
                  <li>O lembrete da véspera e o botão &quot;Enviar lembrete&quot; levam um link para o cliente confirmar a presença. Quando ele confirma, o horário aparece como &quot;Cliente confirmou&quot;.</li>
                  <li>Na Agenda e em Agendamentos aparece o botão &quot;Chegou&quot;. Ao marcar, o seu celular recebe o aviso de que o cliente está esperando.</li>
                  <li>O aviso chega nos aparelhos com as notificações do Lume ativadas.</li>
                </ul>
              )}

              {receptionEnabled && (
                <div className="ml-7 flex items-start gap-2.5 rounded-xl bg-surface-2/70 p-3.5">
                  <input
                    type="checkbox"
                    id="receptionButton"
                    checked={receptionButton}
                    onChange={(e) => setReceptionButton(e.target.checked)}
                    className="h-4.5 w-4.5 mt-0.5 rounded-sm border-n-200 text-wine-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 cursor-pointer"
                  />
                  <label htmlFor="receptionButton" className="cursor-pointer">
                    <span className="text-caption font-bold text-n-700 block">Mandar um botão de confirmar no WhatsApp</span>
                    <span className="text-caption text-n-600 block">
                      No lembrete automático de 1 dia antes, o cliente toca em &quot;Confirmar presença&quot; na própria conversa e o horário já aparece como &quot;Cliente confirmou&quot;, sem abrir página nenhuma.
                    </span>
                    {receptionReschedule && (
                      <span className="text-caption text-n-600 block mt-1">
                        Com o reagendar ligado (logo abaixo), a mensagem leva dois botões: &quot;Confirmar presença&quot; e &quot;Reagendar&quot;.
                      </span>
                    )}
                    <span className="text-caption text-n-500 block mt-1">
                      O link continua na mensagem, para o celular em que o botão não aparecer. Vale para o lembrete automático, com o WhatsApp conectado; o botão &quot;Enviar lembrete&quot; continua levando o link.
                    </span>
                  </label>
                </div>
              )}

              {receptionEnabled && (
                <div className="ml-7 flex items-start gap-2.5 rounded-xl bg-surface-2/70 p-3.5">
                  <input
                    type="checkbox"
                    id="receptionReschedule"
                    checked={receptionReschedule}
                    onChange={(e) => setReceptionReschedule(e.target.checked)}
                    className="h-4.5 w-4.5 mt-0.5 rounded-sm border-n-200 text-wine-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-wine-700 cursor-pointer"
                  />
                  <label htmlFor="receptionReschedule" className="cursor-pointer">
                    <span className="text-caption font-bold text-n-700 block">Deixar o cliente reagendar pelo lembrete</span>
                    <span className="text-caption text-n-600 block">
                      Quem não puder vir toca em &quot;Reagendar&quot;: o horário dele é cancelado na hora, ele recebe o link da sua agenda para escolher outro e o seu celular recebe o aviso.
                    </span>
                    <span className="text-caption text-n-500 block mt-1">
                      Aparece na página do link e, com o botão do WhatsApp ligado, também na conversa. Desligado, quem quiser remarcar fala com você pelo WhatsApp.
                    </span>
                  </label>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ABA: Aparência do agendamento (cor e letra) */}
        {activeTab === 'branding' && (
          <div className="space-y-6">
            <div>
              <h3 className="text-body font-bold text-n-800 tracking-tight">Aparência do agendamento</h3>
              <p className="text-caption text-n-600 mt-1">A cor e a letra da tela em que a cliente escolhe o serviço, o dia e o horário.</p>
            </div>

            <BookingAppearance
              brandName={brandName}
              bio={publicBio || description}
              color={primaryColor}
              font={bookingFont}
              onColorChange={setPrimaryColor}
              onFontChange={setBookingFont}
            />
          </div>
        )}

        {/* ABA: Integrações */}
        {activeTab === 'integrations' && (
          <div className="space-y-6">
            <div>
              <h3 className="text-body font-bold text-n-800 tracking-tight">Integrações</h3>
              <p className="text-caption text-n-600 mt-1">Conecte sua conta Lume a outros serviços e plataformas.</p>
            </div>

            {/* Retorno do OAuth do Google (?google=...) */}
            {googleAviso && (
              <div
                className={`rounded-2xl border p-4 text-caption ${
                  googleAviso.tipo === 'ok'
                    ? 'border-line text-success'
                    : 'border-line text-danger'
                }`}
              >
                <p className="font-bold">{googleAviso.titulo}</p>
                <p className="mt-0.5 opacity-90">{googleAviso.texto}</p>
              </div>
            )}

            <div className="bg-n-50 border border-n-100 rounded-2xl p-5 flex flex-col sm:flex-row gap-5 items-start sm:items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-white rounded-xl shadow-sm border border-n-100 flex items-center justify-center shrink-0 text-info">
                  <Calendar className="w-6 h-6" />
                </div>
                <div>
                  <h4 className="text-label font-bold text-n-800">Google Agenda</h4>
                  <p className="text-caption text-n-500 mt-1 max-w-sm">
                    Seus agendamentos da Lume aparecem na sua agenda do Google. E o que você marca no Google
                    bloqueia o horário aqui — ninguém agenda em cima de um compromisso seu.
                  </p>
                  {googleConnection && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-success text-caption font-bold">
                        <div className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                        Conectado como {googleConnection.google_email}
                      </span>
                      {googleConnection.last_synced_at && (
                        <span className="text-caption text-n-600">
                          Última sincronização: {formatDateTimeBR(googleConnection.last_synced_at)}
                        </span>
                      )}
                    </div>
                  )}
                  {googleConnection?.last_error && (
                    <p className="mt-2 text-caption text-danger border-l-2 border-danger pl-2 max-w-sm">
                      Última tentativa falhou: {googleConnection.last_error}. Se continuar, desconecte e conecte de novo.
                    </p>
                  )}
                </div>
              </div>

              <div className="shrink-0 w-full sm:w-auto flex flex-col sm:flex-row gap-2">
                {googleConnection ? (
                  <>
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={async () => {
                        setSyncing(true);
                        try {
                          const res = await fetch('/api/google/sync', { method: 'POST' });
                          const data = await res.json();
                          if (!res.ok) throw new Error(data?.error || '');
                          success('Sincronizado', `${data.created} bloqueio(s) criado(s), ${data.updated} atualizado(s).`);
                          router.refresh();
                        } catch (e) {
                          error('Erro', e instanceof Error && e.message ? e.message : 'Não foi possível sincronizar agora.');
                        } finally {
                          setSyncing(false);
                        }
                      }}
                      className="field-input"
                    >
                      {syncing ? 'Sincronizando…' : 'Sincronizar agora'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (window.confirm('Desconectar a Google Agenda? Os agendamentos param de sincronizar e os bloqueios vindos do Google são removidos daqui.')) {
                          try {
                            const res = await fetch('/api/google/disconnect', { method: 'POST' });
                            if (!res.ok) throw new Error();
                            success('Desconectado', 'Sua Google Agenda foi desconectada.');
                            router.refresh();
                          } catch {
                            error('Erro', 'Não foi possível desconectar a Google Agenda.');
                          }
                        }
                      }}
                      className="w-full sm:w-auto px-4 py-2 text-caption font-bold text-danger bg-danger-bg hover:bg-n-100 rounded-xl transition-colors"
                    >
                      Desconectar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      window.location.href = '/api/google/auth';
                    }}
                    className="w-full sm:w-auto px-4 py-2 text-caption font-bold text-white bg-info hover:bg-info rounded-xl shadow-sm transition-colors"
                  >
                    Conectar Google Agenda
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Rodapé do Formulário */}
        <div className="pt-6 border-t border-n-200 flex justify-end gap-3">
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex items-center gap-1.5 px-6 py-3.5 bg-wine-700 hover:bg-wine-800 text-white text-caption font-bold rounded-2xl shadow-md transition-ui cursor-pointer"
          >
            <Save className="h-4.5 w-4.5" />
            <span>{isSubmitting ? 'Salvando...' : 'Salvar Configurações'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
export default SettingsForm;
