import {
  Professional, Profile, Service, AvailabilityRule,
  TimeBlock, Setting, Client, Appointment, AppointmentStatus, BlockType,
  Transaction, Task, FixedExpense, Salon, SalonInvite, WaitlistEntry, WaitlistStatus,
  ExtraDay, Product, ProductSale, ProfessionalLocation
} from '@/types/database';

// Declarar tipo global para persistência em memória durante o dev server
declare global {
  var __mockDb: {
    professionals: Professional[];
    profiles: Profile[];
    services: Service[];
    availabilityRules: AvailabilityRule[];
    timeBlocks: TimeBlock[];
    settings: Setting[];
    clients: Client[];
    appointments: Appointment[];
    transactions: Transaction[];
    tasks: Task[];
    fixedExpenses: FixedExpense[];
    pushSubscriptions: any[];
  } | undefined;
  var __mockSalons: Salon[] | undefined;
  var __mockSalonInvites: SalonInvite[] | undefined;
  var __mockWaitlist: WaitlistEntry[] | undefined;
  var __mockExtraDays: ExtraDay[] | undefined;
  var __mockProducts: Product[] | undefined;
  var __mockProductSales: ProductSale[] | undefined;
  var __mockLocations: ProfessionalLocation[] | undefined;
}

const DEFAULT_PROF_ID = 'b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2';

// Inicializar dados padrão se o banco simulado não existir
if (!globalThis.__mockDb) {
  const nowStr = new Date().toISOString();
  
  globalThis.__mockDb = {
    professionals: [
      {
        id: DEFAULT_PROF_ID,
        owner_user_id: null,
        name: 'Amanda Costa',
        brand_name: 'Amanda Costa Estética',
        slug: 'amanda-costa',
        email: 'amanda@estetica.com',
        whatsapp: '11999999999',
        instagram: '@amandacosta.estetica',
        logo_url: null,
        profile_image_url: null,
        primary_color: '#500b18', // Bordô Lume
        secondary_color: '#e3bc8f', // Champanhe Lume
        address: 'Av. Paulista, 1000 - Bela Vista',
        city: 'São Paulo',
        state: 'SP',
        description: 'Especialista em limpeza de pele, estética facial e cuidado personalizado.',
        public_bio: 'Ofereço tratamentos faciais e corporais personalizados para realçar sua beleza natural e proporcionar momentos de relaxamento e autocuidado.',
        status: 'active',
        created_at: nowStr,
        updated_at: nowStr
      }
    ],
    profiles: [
      {
        id: 'a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1',
        auth_user_id: null,
        name: 'Admin Lume',
        email: 'admin@lume.com',
        role: 'super_admin',
        professional_id: null,
        created_at: nowStr,
        updated_at: nowStr
      },
      {
        id: 'c3c3c3c3-c3c3-c3c3-c3c3-c3c3c3c3c3c3',
        auth_user_id: null,
        name: 'Amanda Costa',
        email: 'amanda@estetica.com',
        role: 'professional',
        professional_id: DEFAULT_PROF_ID,
        created_at: nowStr,
        updated_at: nowStr
      }
    ],
    services: [
      {
        id: 'd4d4d4d4-d4d4-d4d4-d4d4-d4d4d4d4d4d4',
        professional_id: DEFAULT_PROF_ID,
        name: 'Limpeza de Pele Profunda',
        description: 'Tratamento completo para remoção de cravos, impurezas e células mortas, com nutrição e hidratação profunda da pele.',
        duration_minutes: 90,
        price_cents: 15000, // R$ 150,00
        image_url: null,
        is_active: true,
        client_visible: true,
        created_at: nowStr,
        updated_at: nowStr
      },
      {
        id: 'e5e5e5e5-e5e5-e5e5-e5e5-e5e5e5e5e5e5',
        professional_id: DEFAULT_PROF_ID,
        name: 'Design de Sobrancelhas',
        description: 'Modelagem de sobrancelhas personalizada de acordo com a harmonia e formato do seu rosto.',
        duration_minutes: 45,
        price_cents: 8000, // R$ 80,00
        image_url: null,
        is_active: true,
        client_visible: true,
        created_at: nowStr,
        updated_at: nowStr
      },
      {
        id: 'f6f6f6f6-f6f6-f6f6-f6f6-f6f6f6f6f6f6',
        professional_id: DEFAULT_PROF_ID,
        name: 'Massagem Modeladora',
        description: 'Técnica manual com movimentos rápidos e firmes que auxiliam na redução de medidas e melhora do contorno corporal.',
        duration_minutes: 60,
        price_cents: 12000, // R$ 120,00
        image_url: null,
        is_active: true,
        client_visible: true,
        created_at: nowStr,
        updated_at: nowStr
      }
    ],
    availabilityRules: [
      // Segunda a Sexta: 09:00h às 18:00h (almoço 12h-13h)
      { id: '1-1', professional_id: DEFAULT_PROF_ID, weekday: 1, start_time: '09:00', end_time: '18:00', break_start: '12:00', break_end: '13:00', slot_interval_minutes: 30, buffer_minutes: 15, is_active: true, created_at: nowStr, updated_at: nowStr },
      { id: '1-2', professional_id: DEFAULT_PROF_ID, weekday: 2, start_time: '09:00', end_time: '18:00', break_start: '12:00', break_end: '13:00', slot_interval_minutes: 30, buffer_minutes: 15, is_active: true, created_at: nowStr, updated_at: nowStr },
      { id: '1-3', professional_id: DEFAULT_PROF_ID, weekday: 3, start_time: '09:00', end_time: '18:00', break_start: '12:00', break_end: '13:00', slot_interval_minutes: 30, buffer_minutes: 15, is_active: true, created_at: nowStr, updated_at: nowStr },
      { id: '1-4', professional_id: DEFAULT_PROF_ID, weekday: 4, start_time: '09:00', end_time: '18:00', break_start: '12:00', break_end: '13:00', slot_interval_minutes: 30, buffer_minutes: 15, is_active: true, created_at: nowStr, updated_at: nowStr },
      { id: '1-5', professional_id: DEFAULT_PROF_ID, weekday: 5, start_time: '09:00', end_time: '18:00', break_start: '12:00', break_end: '13:00', slot_interval_minutes: 30, buffer_minutes: 15, is_active: true, created_at: nowStr, updated_at: nowStr },
      // Sábado: 08:00h às 13:00h
      { id: '1-6', professional_id: DEFAULT_PROF_ID, weekday: 6, start_time: '08:00', end_time: '13:00', break_start: null, break_end: null, slot_interval_minutes: 30, buffer_minutes: 15, is_active: true, created_at: nowStr, updated_at: nowStr },
      // Domingo: Inativo
      { id: '1-0', professional_id: DEFAULT_PROF_ID, weekday: 0, start_time: '09:00', end_time: '13:00', break_start: null, break_end: null, slot_interval_minutes: 30, buffer_minutes: 15, is_active: false, created_at: nowStr, updated_at: nowStr }
    ],
    timeBlocks: [],
    settings: [
      {
        id: 's1',
        professional_id: DEFAULT_PROF_ID,
        confirmation_mode: 'manual',
        min_notice_hours: 3,
        max_days_ahead: 30,
        default_slot_interval_minutes: 30,
        default_buffer_minutes: 15,
        whatsapp_confirmation_message: 'Oi, {nome}! Tudo bem? Passando para confirmar seu agendamento de {servico} no dia {data} às {horario}.',
        whatsapp_cancel_message: 'Oi, {nome}! Seu agendamento de {servico} no dia {data} às {horario} precisou ser cancelado. Motivo: {motivo}.',
        show_price_public: true,
        created_at: nowStr,
        updated_at: nowStr
      }
    ],
    clients: [
      {
        id: '77777777-7777-7777-7777-777777777777',
        professional_id: DEFAULT_PROF_ID,
        name: 'Juliana Silva',
        whatsapp: '11988888888',
        email: 'juliana@gmail.com',
        total_appointments: 2,
        last_appointment_at: nowStr,
        created_at: nowStr
      },
      {
        id: '88888888-8888-8888-8888-888888888888',
        professional_id: DEFAULT_PROF_ID,
        name: 'Beatriz Santos',
        whatsapp: '11977777777',
        email: 'beatriz@hotmail.com',
        total_appointments: 1,
        last_appointment_at: nowStr,
        created_at: nowStr
      }
    ],
    appointments: [],
    transactions: [],
    tasks: [],
    fixedExpenses: [],
    pushSubscriptions: []
  };

  // Agendamentos simulados iniciais para hoje e amanhã
  const todayStr = new Date().toISOString().split('T')[0];
  const tomorrowObj = new Date();
  tomorrowObj.setDate(tomorrowObj.getDate() + 1);
  const tomorrowStr = tomorrowObj.toISOString().split('T')[0];

  globalThis.__mockDb.appointments.push(
    {
      id: 'app1',
      professional_id: DEFAULT_PROF_ID,
      service_id: 'e5e5e5e5-e5e5-e5e5-e5e5-e5e5e5e5e5e5', // Design Sobrancelhas
      client_id: '77777777-7777-7777-7777-777777777777',
      client_name: 'Juliana Silva',
      client_whatsapp: '11988888888',
      client_email: 'juliana@gmail.com',
      date: todayStr,
      start_time: '10:00',
      end_time: '10:45',
      status: 'pending',
      notes: 'Gostaria de ver opções com henna se possível.',
      cancellation_reason: null,
      created_at: nowStr,
      updated_at: nowStr
    },
    {
      id: 'app2',
      professional_id: DEFAULT_PROF_ID,
      service_id: 'd4d4d4d4-d4d4-d4d4-d4d4-d4d4d4d4d4d4', // Limpeza de Pele
      client_id: '88888888-8888-8888-8888-888888888888',
      client_name: 'Beatriz Santos',
      client_whatsapp: '11977777777',
      client_email: 'beatriz@hotmail.com',
      date: todayStr,
      start_time: '14:00',
      end_time: '15:30',
      status: 'confirmed',
      notes: 'Primeira vez fazendo limpeza profunda.',
      cancellation_reason: null,
      created_at: nowStr,
      updated_at: nowStr
    },
    {
      id: 'app3',
      professional_id: DEFAULT_PROF_ID,
      service_id: 'f6f6f6f6-f6f6-f6f6-f6f6-f6f6f6f6f6f6', // Massagem
      client_id: '77777777-7777-7777-7777-777777777777',
      client_name: 'Juliana Silva',
      client_whatsapp: '11988888888',
      client_email: 'juliana@gmail.com',
      date: tomorrowStr,
      start_time: '11:00',
      end_time: '12:00',
      status: 'confirmed',
      notes: null,
      cancellation_reason: null,
      created_at: nowStr,
      updated_at: nowStr
    }
  );
}

const mockData = globalThis.__mockDb!;

export const mockDb = {
  // Professionals
  getProfessionals: () => mockData.professionals,
  getProfessionalBySlug: (slug: string) => mockData.professionals.find(p => p.slug === slug) || null,
  getProfessionalById: (id: string) => mockData.professionals.find(p => p.id === id) || null,
  upsertProfessional: (data: Partial<Professional> & { id: string }) => {
    const idx = mockData.professionals.findIndex(p => p.id === data.id);
    const updated = {
      ...(idx >= 0 ? mockData.professionals[idx] : {}),
      ...data,
      updated_at: new Date().toISOString()
    } as Professional;
    
    if (idx >= 0) {
      mockData.professionals[idx] = updated;
    } else {
      mockData.professionals.push(updated);
    }
    return updated;
  },
  createProfessional: (data: Omit<Professional, 'created_at' | 'updated_at'>) => {
    const nowStr = new Date().toISOString();
    const newProf: Professional = {
      ...data,
      created_at: nowStr,
      updated_at: nowStr
    };
    mockData.professionals.push(newProf);
    
    // Auto-criar configurações padrão para o profissional
    const newSettings: Setting = {
      id: 's_' + newProf.id.substring(0, 6),
      professional_id: newProf.id,
      confirmation_mode: 'manual',
      min_notice_hours: 3,
      max_days_ahead: 30,
      default_slot_interval_minutes: 30,
      default_buffer_minutes: 15,
      whatsapp_confirmation_message: 'Oi, {nome}! Tudo bem? Passando para confirmar seu agendamento de {servico} no dia {data} às {horario}.',
      whatsapp_cancel_message: 'Oi, {nome}! Seu agendamento de {servico} no dia {data} às {horario} precisou ser cancelado. Motivo: {motivo}.',
      show_price_public: true,
      created_at: nowStr,
      updated_at: nowStr
    };
    mockData.settings.push(newSettings);

    // Auto-criar regras de disponibilidade padrão (Seg-Sex 9-18, Sab 8-13)
    for (let weekday = 0; weekday <= 6; weekday++) {
      mockData.availabilityRules.push({
        id: `rule_${newProf.id.substring(0, 4)}_${weekday}`,
        professional_id: newProf.id,
        weekday,
        start_time: weekday === 6 ? '08:00' : '09:00',
        end_time: weekday === 6 ? '13:00' : '18:00',
        break_start: weekday === 6 ? null : '12:00',
        break_end: weekday === 6 ? null : '13:00',
        slot_interval_minutes: 30,
        buffer_minutes: 15,
        is_active: weekday !== 0, // Inativo no Domingo
        created_at: nowStr,
        updated_at: nowStr
      });
    }

    return newProf;
  },

  // Profiles
  getProfiles: () => mockData.profiles,
  getProfileByEmail: (email: string) => mockData.profiles.find(p => p.email.toLowerCase() === email.toLowerCase()) || null,
  getProfileByAuthUserId: (id: string) => mockData.profiles.find(p => p.auth_user_id === id) || null,
  getProfileById: (id: string) => mockData.profiles.find(p => p.id === id) || null,
  getProfileByProfessionalId: (professionalId: string) => mockData.profiles.find(p => p.professional_id === professionalId) || null,
  setProfileSalonRole: (profileId: string, salonId: string | null, isManager: boolean) => {
    const p = mockData.profiles.find(x => x.id === profileId);
    if (p) { p.salon_id = salonId; p.is_salon_manager = isManager; }
    return true;
  },
  createProfile: (data: Omit<Profile, 'created_at' | 'updated_at'>) => {
    const nowStr = new Date().toISOString();
    const newProf: Profile = {
      ...data,
      created_at: nowStr,
      updated_at: nowStr
    };
    mockData.profiles.push(newProf);
    return newProf;
  },

  // Services
  getServices: () => mockData.services,
  getServicesByProfessional: (profId: string) => mockData.services.filter(s => s.professional_id === profId),
  getServiceById: (id: string) => mockData.services.find(s => s.id === id) || null,
  createService: (data: Omit<Service, 'id' | 'created_at' | 'updated_at'>) => {
    const now = new Date().toISOString();
    const newService = {
      id: 'svc_' + Math.random().toString(36).slice(2, 11),
      ...data,
      created_at: now,
      updated_at: now,
    } as Service;
    mockData.services.push(newService);
    return newService;
  },
  upsertService: (data: Partial<Service> & { id: string; professional_id: string }) => {
    const idx = mockData.services.findIndex(s => s.id === data.id);
    const now = new Date().toISOString();
    if (idx >= 0) {
      mockData.services[idx] = {
        ...mockData.services[idx],
        ...data,
        updated_at: now
      } as Service;
      return mockData.services[idx];
    } else {
      const newService = {
        name: '',
        description: null,
        duration_minutes: 60,
        price_cents: 0,
        is_active: true,
        ...data,
        created_at: now,
        updated_at: now
      } as Service;
      mockData.services.push(newService);
      return newService;
    }
  },
  deleteService: (id: string) => {
    mockData.services = mockData.services.filter(s => s.id !== id);
    return true;
  },

  // AvailabilityRules
  getAvailabilityRules: () => mockData.availabilityRules,
  getAvailabilityRulesByProfessional: (profId: string) => mockData.availabilityRules.filter(r => r.professional_id === profId),
  upsertAvailabilityRule: (data: Partial<AvailabilityRule> & { professional_id: string; weekday: number }) => {
    const idx = mockData.availabilityRules.findIndex(r => r.professional_id === data.professional_id && r.weekday === data.weekday);
    const now = new Date().toISOString();
    if (idx >= 0) {
      mockData.availabilityRules[idx] = {
        ...mockData.availabilityRules[idx],
        ...data,
        updated_at: now
      } as AvailabilityRule;
      return mockData.availabilityRules[idx];
    } else {
      const newRule = {
        id: `${data.professional_id}_${data.weekday}_${Math.random()}`,
        start_time: '09:00',
        end_time: '18:00',
        break_start: null,
        break_end: null,
        slot_interval_minutes: 30,
        buffer_minutes: 0,
        is_active: true,
        ...data,
        created_at: now,
        updated_at: now
      } as AvailabilityRule;
      mockData.availabilityRules.push(newRule);
      return newRule;
    }
  },

  // TimeBlocks
  getTimeBlocks: () => mockData.timeBlocks,
  getTimeBlocksByProfessional: (profId: string) => mockData.timeBlocks.filter(b => b.professional_id === profId),
  createTimeBlock: (data: Omit<TimeBlock, 'id' | 'created_at'>) => {
    const newBlock: TimeBlock = {
      id: 'block_' + Math.random().toString(36).substr(2, 9),
      ...data,
      created_at: new Date().toISOString()
    };
    mockData.timeBlocks.push(newBlock);
    return newBlock;
  },
  deleteTimeBlock: (id: string) => {
    mockData.timeBlocks = mockData.timeBlocks.filter(b => b.id !== id);
    return true;
  },

  // Dias extras (uma data aberta fora da semana)
  getExtraDaysByProfessional: (profId: string): ExtraDay[] =>
    (globalThis.__mockExtraDays ||= []).filter(e => e.professional_id === profId).sort((a, b) => a.date.localeCompare(b.date)),
  upsertExtraDay: (data: Omit<ExtraDay, 'id' | 'created_at'>): ExtraDay => {
    const list = (globalThis.__mockExtraDays ||= []);
    const i = list.findIndex(e => e.professional_id === data.professional_id && e.date === data.date);
    const row: ExtraDay = {
      id: i >= 0 ? list[i].id : 'extra_' + Math.random().toString(36).substr(2, 9),
      created_at: i >= 0 ? list[i].created_at : new Date().toISOString(),
      ...data,
    };
    if (i >= 0) list[i] = row; else list.push(row);
    return row;
  },
  deleteExtraDay: (id: string) => {
    globalThis.__mockExtraDays = (globalThis.__mockExtraDays ||= []).filter(e => e.id !== id);
    return true;
  },

  // Locais de atendimento (vários lugares)
  getLocationsByProfessional: (profId: string): ProfessionalLocation[] =>
    (globalThis.__mockLocations ||= [])
      .filter(l => l.professional_id === profId)
      .sort((a, b) => a.position - b.position),
  upsertLocation: (data: Partial<ProfessionalLocation> & { professional_id: string; name: string }): ProfessionalLocation => {
    const list = (globalThis.__mockLocations ||= []);
    const now = new Date().toISOString();
    const i = data.id ? list.findIndex(l => l.id === data.id && l.professional_id === data.professional_id) : -1;
    const row: ProfessionalLocation = {
      address: null, city: null, state: null, note: null, position: 0, is_active: true,
      ...(i >= 0 ? list[i] : {}),
      ...data,
      id: i >= 0 ? list[i].id : 'loc_' + Math.random().toString(36).substr(2, 9),
      created_at: i >= 0 ? list[i].created_at : now,
      updated_at: now,
    } as ProfessionalLocation;
    if (i >= 0) list[i] = row; else list.push(row);
    return row;
  },
  deleteLocation: (id: string, professionalId: string) => {
    globalThis.__mockLocations = (globalThis.__mockLocations ||= []).filter(l => !(l.id === id && l.professional_id === professionalId));
    // Igual ao ON DELETE SET NULL do banco: os dias voltam para o principal.
    for (const r of mockData.availabilityRules) if (r.location_id === id) r.location_id = null;
    for (const e of (globalThis.__mockExtraDays ||= [])) if (e.location_id === id) e.location_id = null;
    for (const a of mockData.appointments) if (a.location_id === id) a.location_id = null;
    return true;
  },

  // Produtos e vendas de produto
  getProductsByProfessional: (profId: string): Product[] =>
    (globalThis.__mockProducts ||= []).filter(p => p.professional_id === profId).sort((a, b) => a.name.localeCompare(b.name)),
  createProduct: (data: Omit<Product, 'id' | 'created_at' | 'updated_at'>): Product => {
    const now = new Date().toISOString();
    const row: Product = { id: 'prod_' + Math.random().toString(36).substr(2, 9), created_at: now, updated_at: now, ...data };
    (globalThis.__mockProducts ||= []).push(row);
    return row;
  },
  updateProduct: (id: string, patch: Partial<Product>): Product | null => {
    const row = (globalThis.__mockProducts ||= []).find(p => p.id === id);
    if (!row) return null;
    Object.assign(row, patch, { updated_at: new Date().toISOString() });
    return row;
  },
  deleteProduct: (id: string) => {
    globalThis.__mockProducts = (globalThis.__mockProducts ||= []).filter(p => p.id !== id);
    for (const s of (globalThis.__mockProductSales ||= [])) if (s.product_id === id) s.product_id = null;
    return true;
  },
  adjustProductStock: (id: string, delta: number) => {
    const row = (globalThis.__mockProducts ||= []).find(p => p.id === id);
    if (row && row.stock !== null && row.stock !== undefined) row.stock = Math.max(0, row.stock + delta);
  },
  getProductSalesByProfessional: (profId: string): ProductSale[] =>
    (globalThis.__mockProductSales ||= []).filter(s => s.professional_id === profId)
      .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)),
  createProductSale: (data: Omit<ProductSale, 'id' | 'created_at'>): ProductSale => {
    const row: ProductSale = { id: 'sale_' + Math.random().toString(36).substr(2, 9), created_at: new Date().toISOString(), ...data };
    (globalThis.__mockProductSales ||= []).push(row);
    return row;
  },
  deleteProductSale: (id: string) => {
    globalThis.__mockProductSales = (globalThis.__mockProductSales ||= []).filter(s => s.id !== id);
    return true;
  },

  // Settings
  getSettingsByProfessional: (profId: string) => mockData.settings.find(s => s.professional_id === profId) || null,
  upsertSettings: (data: Partial<Setting> & { professional_id: string }) => {
    const idx = mockData.settings.findIndex(s => s.professional_id === data.professional_id);
    const now = new Date().toISOString();
    if (idx >= 0) {
      mockData.settings[idx] = {
        ...mockData.settings[idx],
        ...data,
        updated_at: now
      } as Setting;
      return mockData.settings[idx];
    } else {
      const newSetting = {
        id: 'set_' + Math.random().toString(36).substr(2, 9),
        confirmation_mode: 'manual',
        min_notice_hours: 3,
        max_days_ahead: 30,
        default_slot_interval_minutes: 30,
        default_buffer_minutes: 15,
        whatsapp_confirmation_message: 'Oi, {nome}! Tudo bem? Passando para confirmar seu agendamento de {servico} no dia {data} às {horario}.',
        whatsapp_cancel_message: 'Oi, {nome}! Seu agendamento de {servico} no dia {data} às {horario} precisou ser cancelado. Motivo: {motivo}.',
        show_price_public: true,
        ...data,
        created_at: now,
        updated_at: now
      } as Setting;
      mockData.settings.push(newSetting);
      return newSetting;
    }
  },

  // Clients
  getClientsByProfessional: (profId: string) => mockData.clients.filter(c => c.professional_id === profId),
  getClientById: (id: string) => mockData.clients.find(c => c.id === id) || null,
  getClientByWhatsapp: (profId: string, whatsapp: string) => mockData.clients.find(c => c.professional_id === profId && c.whatsapp === whatsapp) || null,
  setClientBirthday: (profId: string, whatsapp: string, birthday: string) => {
    const c = mockData.clients.find(cl => cl.professional_id === profId && cl.whatsapp === whatsapp);
    if (c) c.birthday = birthday;
  },
  createClient: (data: Omit<Client, 'id' | 'total_appointments' | 'last_appointment_at' | 'created_at'>) => {
    const newClient: Client = {
      id: 'client_' + Math.random().toString(36).substr(2, 9),
      total_appointments: 0,
      last_appointment_at: null,
      ...data,
      created_at: new Date().toISOString()
    };
    mockData.clients.push(newClient);
    return newClient;
  },
  relinkClientAppointments: (profId: string, change: { oldWhatsapp: string; newWhatsapp: string; oldName: string; newName: string }) => {
    for (const a of mockData.appointments) {
      if (a.professional_id !== profId || a.client_whatsapp !== change.oldWhatsapp) continue;
      a.client_whatsapp = change.newWhatsapp;
      if (a.client_name === change.oldName) a.client_name = change.newName;
    }
  },
  updateClient: (id: string, data: Partial<Client>) => {
    const idx = mockData.clients.findIndex(c => c.id === id);
    if (idx >= 0) {
      mockData.clients[idx] = {
        ...mockData.clients[idx],
        ...data,
        updated_at: new Date().toISOString()
      };
      return mockData.clients[idx];
    }
    return null;
  },

  // Appointments
  getAppointmentsByProfessional: (profId: string) => {
    return mockData.appointments
      .filter(a => a.professional_id === profId)
      .map(a => ({
        ...a,
        service: mockData.services.find(s => s.id === a.service_id)
      }));
  },
  getAppointmentsByClient: (clientId: string) => mockData.appointments.filter(a => a.client_id === clientId),
  getAppointmentById: (id: string) => {
    const app = mockData.appointments.find(a => a.id === id);
    if (!app) return null;
    return {
      ...app,
      service: mockData.services.find(s => s.id === app.service_id),
      professional: mockData.professionals.find(p => p.id === app.professional_id)
    };
  },
  createAppointment: (data: Omit<Appointment, 'id' | 'status' | 'created_at' | 'updated_at'>) => {
    const now = new Date().toISOString();
    const newApp: Appointment = {
      id: 'app_' + Math.random().toString(36).substr(2, 9),
      status: 'pending',
      ...data,
      created_at: now,
      updated_at: now
    };
    mockData.appointments.push(newApp);
    
    // Atualizar dados de estatísticas do cliente associado
    let client = mockData.clients.find(c => c.professional_id === data.professional_id && c.whatsapp === data.client_whatsapp);
    if (!client) {
      client = {
        id: 'client_' + Math.random().toString(36).substr(2, 9),
        professional_id: data.professional_id,
        name: data.client_name,
        whatsapp: data.client_whatsapp,
        email: data.client_email,
        total_appointments: 1,
        last_appointment_at: now,
        created_at: now
      };
      mockData.clients.push(client);
    } else {
      client.total_appointments += 1;
      client.last_appointment_at = now;
    }
    
    newApp.client_id = client.id;
    return newApp;
  },
  updateAppointmentStatus: (id: string, status: AppointmentStatus, cancellationReason?: string) => {
    const idx = mockData.appointments.findIndex(a => a.id === id);
    if (idx >= 0) {
      mockData.appointments[idx] = {
        ...mockData.appointments[idx],
        status,
        cancellation_reason: cancellationReason || null,
        updated_at: new Date().toISOString()
      };
      return mockData.appointments[idx];
    }
    return null;
  },
  updateAppointmentSchedule: (id: string, date: string, startTime: string, endTime: string) => {
    const idx = mockData.appointments.findIndex(a => a.id === id);
    if (idx >= 0) {
      mockData.appointments[idx] = {
        ...mockData.appointments[idx],
        date,
        start_time: startTime,
        end_time: endTime,
        updated_at: new Date().toISOString()
      };
      return mockData.appointments[idx];
    }
    return null;
  },
  deleteAppointment: (id: string) => {
    const i = mockData.appointments.findIndex(a => a.id === id);
    if (i >= 0) {
      mockData.appointments.splice(i, 1);
    }
    return true;
  },

  // Transactions (financeiro)
  getTransactionsByProfessional: (profId: string) =>
    mockData.transactions.filter(t => t.professional_id === profId).sort((a, b) => b.date.localeCompare(a.date)),
  createTransaction: (data: Omit<Transaction, 'id' | 'created_at'>) => {
    const t: Transaction = { id: 'tx_' + Math.random().toString(36).substr(2, 9), created_at: new Date().toISOString(), ...data };
    mockData.transactions.push(t);
    return t;
  },
  deleteTransaction: (id: string) => {
    const i = mockData.transactions.findIndex(t => t.id === id);
    if (i >= 0) mockData.transactions.splice(i, 1);
    return true;
  },

  // Tasks (notas / tarefas)
  getTasksByProfessional: (profId: string) =>
    mockData.tasks.filter(t => t.professional_id === profId).sort((a, b) => b.created_at.localeCompare(a.created_at)),
  createTask: (data: Omit<Task, 'id' | 'done' | 'created_at'>) => {
    const t: Task = { id: 'task_' + Math.random().toString(36).substr(2, 9), done: false, created_at: new Date().toISOString(), ...data };
    mockData.tasks.push(t);
    return t;
  },
  toggleTask: (id: string, done: boolean) => {
    const t = mockData.tasks.find(x => x.id === id);
    if (t) t.done = done;
    return t || null;
  },
  updateTask: (id: string, fields: Partial<Task>) => {
    const t = mockData.tasks.find(x => x.id === id);
    if (t) Object.assign(t, fields);
    return true;
  },
  deleteTask: (id: string) => {
    const i = mockData.tasks.findIndex(t => t.id === id);
    if (i >= 0) mockData.tasks.splice(i, 1);
    return true;
  },
  deleteClient: (id: string) => {
    mockData.clients = mockData.clients.filter(c => c.id !== id);
    return true;
  },
  deleteClientsByIds: (ids: string[]) => {
    const set = new Set(ids);
    mockData.clients = mockData.clients.filter(c => !set.has(c.id));
    return true;
  },
  deleteAllClientsForProfessional: (profId: string) => {
    mockData.clients = mockData.clients.filter(c => c.professional_id !== profId);
    return true;
  },

  // Fixed expenses (contas fixas mensais)
  getFixedExpensesByProfessional: (profId: string) =>
    mockData.fixedExpenses.filter(f => f.professional_id === profId).sort((a, b) => a.name.localeCompare(b.name)),
  createFixedExpense: (data: Omit<FixedExpense, 'id' | 'active' | 'created_at'>) => {
    const f: FixedExpense = { id: 'fx_' + Math.random().toString(36).slice(2, 11), active: true, created_at: new Date().toISOString(), ...data };
    mockData.fixedExpenses.push(f);
    return f;
  },
  deleteFixedExpense: (id: string) => {
    const i = mockData.fixedExpenses.findIndex(f => f.id === id);
    if (i >= 0) mockData.fixedExpenses.splice(i, 1);
    return true;
  },

  // Admin — leituras globais
  getAllAppointments: () => mockData.appointments
    .map(a => ({ ...a, service: mockData.services.find(s => s.id === a.service_id) }))
    .sort((a, b) => `${b.date}${b.start_time}`.localeCompare(`${a.date}${a.start_time}`)),
  getAllClients: () => [...mockData.clients].sort((a, b) => a.name.localeCompare(b.name)),
  getAllTransactions: () => [...mockData.transactions].sort((a, b) => b.date.localeCompare(a.date)),

  // Salões (mock em memória)
  getSalons: () => (globalThis.__mockSalons ||= []),
  getSalonById: (id: string) => (globalThis.__mockSalons ||= []).find(s => s.id === id) || null,
  createSalon: (name: string) => {
    const s = { id: 'salon_' + Math.random().toString(36).slice(2, 10), name, created_at: new Date().toISOString() };
    (globalThis.__mockSalons ||= []).push(s);
    return s;
  },
  setProfessionalSalon: (professionalId: string, salonId: string | null, share?: number | null) => {
    const p = mockData.professionals.find(x => x.id === professionalId);
    if (p) {
      p.salon_id = salonId;
      if (salonId === null) p.salon_share_percent = null;
      else if (share !== undefined) p.salon_share_percent = share;
    }
    return true;
  },
  setProfessionalSalonShare: (professionalId: string, share: number | null) => {
    const p = mockData.professionals.find(x => x.id === professionalId);
    if (p) p.salon_share_percent = share;
    return true;
  },
  getProfessionalsBySalon: (salonId: string) => mockData.professionals
    .filter(p => p.salon_id === salonId && !p.deleted_at)
    .sort((a, b) => a.name.localeCompare(b.name)),
  getSalonBySlug: (slug: string) => (globalThis.__mockSalons ||= []).find(s => s.slug === slug) || null,
  updateSalon: (id: string, patch: { name?: string; slug?: string | null; city?: string | null }) => {
    const list = (globalThis.__mockSalons ||= []);
    if (patch.slug && list.some(s => s.slug === patch.slug && s.id !== id)) throw new Error('Esse endereço já é de outro salão. Escolha outro.');
    const s = list.find(x => x.id === id);
    if (!s) throw new Error('Salão não encontrado.');
    Object.assign(s, patch, { updated_at: new Date().toISOString() });
    return s;
  },
  getSalonInvites: (filter: { salonId?: string; professionalId?: string }) => (globalThis.__mockSalonInvites ||= [])
    .filter(i => i.status === 'pending'
      && (!filter.salonId || i.salon_id === filter.salonId)
      && (!filter.professionalId || i.professional_id === filter.professionalId)),
  createSalonInvite: (data: { salon_id: string; professional_id: string; share_percent: number | null; invited_by_name: string | null }) => {
    const list = (globalThis.__mockSalonInvites ||= []);
    if (list.some(i => i.status === 'pending' && i.salon_id === data.salon_id && i.professional_id === data.professional_id)) {
      throw new Error('Essa profissional já tem um convite do seu salão esperando resposta.');
    }
    const inv: SalonInvite = { id: 'inv_' + Math.random().toString(36).slice(2, 10), ...data, status: 'pending', created_at: new Date().toISOString(), responded_at: null };
    list.push(inv);
    return inv;
  },
  respondSalonInvite: (id: string, status: 'accepted' | 'declined' | 'cancelled') => {
    const inv = (globalThis.__mockSalonInvites ||= []).find(i => i.id === id && i.status === 'pending');
    if (!inv) return null;
    inv.status = status;
    inv.responded_at = new Date().toISOString();
    return inv;
  },

  getPushSubscriptionsByProfessional: (profId: string) => mockData.pushSubscriptions.filter(s => s.professional_id === profId),
  savePushSubscription: (data: { professional_id: string; endpoint: string; auth: string; p256dh: string }) => {
    const existingIdx = mockData.pushSubscriptions.findIndex(s => s.endpoint === data.endpoint);
    if (existingIdx >= 0) {
      mockData.pushSubscriptions[existingIdx] = { ...mockData.pushSubscriptions[existingIdx], ...data };
      return mockData.pushSubscriptions[existingIdx];
    }
    const newSub = { id: 'sub_' + Math.random().toString(36).slice(2, 10), created_at: new Date().toISOString(), ...data };
    mockData.pushSubscriptions.push(newSub);
    return newSub;
  },
  removePushSubscription: (endpoint: string) => {
    mockData.pushSubscriptions = mockData.pushSubscriptions.filter(s => s.endpoint !== endpoint);
    return true;
  },

  deleteProfessional: (id: string) => {
    mockData.professionals = mockData.professionals.filter(p => p.id !== id);
    mockData.profiles = mockData.profiles.filter(p => p.professional_id !== id);
    mockData.services = mockData.services.filter(s => s.professional_id !== id);
    mockData.availabilityRules = mockData.availabilityRules.filter(r => r.professional_id !== id);
    mockData.timeBlocks = mockData.timeBlocks.filter(b => b.professional_id !== id);
    mockData.settings = mockData.settings.filter(s => s.professional_id !== id);
    mockData.clients = mockData.clients.filter(c => c.professional_id !== id);
    mockData.appointments = mockData.appointments.filter(a => a.professional_id !== id);
    mockData.transactions = mockData.transactions.filter(t => t.professional_id !== id);
    mockData.tasks = mockData.tasks.filter(t => t.professional_id !== id);
    mockData.fixedExpenses = mockData.fixedExpenses.filter(f => f.professional_id !== id);
    return true;
  },

  // ===================== LISTA DE ESPERA =====================
  getWaitlistByProfessional: (profId: string): WaitlistEntry[] => {
    const list = (globalThis.__mockWaitlist ||= []);
    return list.filter(w => w.professional_id === profId).sort((a, b) => b.created_at.localeCompare(a.created_at));
  },
  createWaitlistEntry: (data: Omit<WaitlistEntry, 'id' | 'created_at' | 'status'> & { status?: WaitlistStatus }): WaitlistEntry => {
    const list = (globalThis.__mockWaitlist ||= []);
    const entry: WaitlistEntry = {
      id: 'wl_' + Math.random().toString(36).substr(2, 9),
      status: data.status || 'waiting',
      created_at: new Date().toISOString(),
      ...data,
    };
    list.push(entry);
    return entry;
  },
  updateWaitlistStatus: (id: string, status: WaitlistStatus): WaitlistEntry | null => {
    const list = (globalThis.__mockWaitlist ||= []);
    const idx = list.findIndex(w => w.id === id);
    if (idx >= 0) { list[idx] = { ...list[idx], status }; return list[idx]; }
    return null;
  },
  getWaitlistEntryById: (id: string): WaitlistEntry | null => {
    const list = (globalThis.__mockWaitlist ||= []);
    return list.find(w => w.id === id) || null;
  },
  deleteWaitlistEntry: (id: string): boolean => {
    const list = (globalThis.__mockWaitlist ||= []);
    globalThis.__mockWaitlist = list.filter(w => w.id !== id);
    return true;
  }
};
export default mockDb;
