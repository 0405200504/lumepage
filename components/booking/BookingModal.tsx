'use client';

import React, { useState, useEffect } from 'react';
import { getBookingData } from '@/app/actions/booking';
import { Professional, Service, Setting } from '@/types/database';
import { BookingFlow } from './BookingFlow';
import { useToast } from '../ui/Toast';
import type { PublicPlace } from '@/lib/locations/places';

interface BookingModalProps {
  professionalSlug: string;
  isOpen: boolean;
  onClose: () => void;
  /** Repassado ao fluxo: abre já com estes serviços marcados. */
  initialServiceIds?: string[];
}

export const BookingModal: React.FC<BookingModalProps> = ({
  professionalSlug,
  isOpen,
  onClose,
  initialServiceIds
}) => {
  const { error } = useToast();
  
  const [professional, setProfessional] = useState<Professional | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [settings, setSettings] = useState<Setting | null>(null);
  const [places, setPlaces] = useState<PublicPlace[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Carregar dados quando o modal for aberto
  useEffect(() => {
    if (isOpen && professionalSlug) {
      const loadData = async () => {
        setIsLoading(true);
        try {
          const res = await getBookingData(professionalSlug);
          if (res.success && res.professional && res.services) {
            setProfessional(res.professional);
            setServices(res.services);
            setSettings(res.settings || null);
            setPlaces(res.places || []);
          } else {
            error('Erro de Carregamento', res.error || 'Não foi possível carregar os dados de agendamento.');
            onClose();
          }
        } catch (e) {
          error('Erro', 'Ocorreu um erro ao carregar as informações.');
          onClose();
        } finally {
          setIsLoading(false);
        }
      };
      loadData();
    }
  }, [isOpen, professionalSlug, error, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4 select-none">
      {/* Backdrop (Fundo Escurecido com Blur) */}
      <div 
        onClick={onClose}
        className="absolute inset-0 bg-black/50 sm:bg-black/40 sm:backdrop-blur-md transition-opacity duration-200 animate-fade-in"
      />

      {/* Modal Container */}
      <div
        className={`bg-surface w-full sm:max-w-[540px] flex flex-col relative z-10 overflow-hidden shadow-[var(--shadow-lg)] transition-ui duration-300
          ${/* Mobile: Bottom Sheet | Desktop: Centralizado */ ''}
          absolute bottom-0 rounded-t-hero max-h-[92vh] animate-slide-up
          sm:relative sm:bottom-auto sm:rounded-hero sm:max-h-[85vh] sm:animate-scale-in`
        }
      >
        {/* Corpo do Modal. O cabeçalho é o do próprio fluxo (o tecido na cor
            da profissional), com o "fechar" por cima. */}
        <div className="flex-1 overflow-y-auto min-h-[300px]">
          {isLoading ? (
            <div className="p-3" aria-label="Carregando o agendamento">
              <div className="skeleton h-[4.75rem] rounded-[1.5rem]" />
              <div className="space-y-2.5 p-2 pt-6">
                <div className="skeleton h-5 w-1/2 rounded-chip" />
                <div className="skeleton h-[4.5rem] rounded-2xl" />
                <div className="skeleton h-[4.5rem] rounded-2xl" />
                <div className="skeleton h-[4.5rem] rounded-2xl" />
              </div>
            </div>
          ) : professional && services ? (
            <BookingFlow
              professional={professional}
              services={services}
              settings={settings}
              places={places}
              isEmbed={true}
              initialServiceIds={initialServiceIds}
              onSuccessClose={onClose}
              onClose={onClose}
              onAnalyticsEvent={(event, data) => {
                console.log(`[ANALYTICS] Evento disparado: ${event}`, data);
              }}
            />
          ) : (
            <div className="p-12 text-center text-body-sm text-muted">
              Não foi possível carregar o agendamento.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
export default BookingModal;
