// Ponte da Conta Agzos (window.agzosAccount, electron/preload.cjs). O token da conta
// nunca chega aqui: a casca só vê nome, e-mail, plano e os perfis Google.

export type Plan = "free" | "premium";

export type GoogleProfile = {
  id: string;
  label: string;
  email: string;
  name: string;
  color: string;
  /** PNG 64×64 em data: (recodificado no main), ou null. */
  avatar: string | null;
  createdAt: number;
  lastUsed: number;
};

/** Motivo da última leitura da conta Google do perfil (null = conta lida, ou ainda não lida). */
export type ProfileReadReason = "signed-out" | "read-failed";

/** Estado de um perfil no main: janela aberta e motivo da última leitura. */
export type ProfileStatus = { open: boolean; reason: ProfileReadReason | null };

export type AccountState = {
  loggedIn: boolean;
  name: string;
  email: string;
  plan: Plan;
  /** Foto de perfil em data: (PNG 256×256 do servidor, guardada no main), ou null. */
  avatar: string | null;
  /** Há chaveiro do sistema para guardar o login? */
  available?: boolean;
  profiles: GoogleProfile[];
  /** Perfis guardados mas travados (sem login). */
  lockedProfiles: number;
  /** Por id de perfil: janela aberta e motivo da última leitura. */
  profileStatus?: Record<string, ProfileStatus>;
  pickerOnStart: boolean;
  sync?: AccountSyncState;
};

export type AccountSyncState = {
  active: boolean;
  hasCode: boolean;
  syncing: boolean;
  lastSyncAt: number;
  lastStatus: string;
  accountChangePending: boolean;
  accountChangeEmail: string;
};
export type AccountDevice = {
  id: string;
  label: string;
  createdAt: number | string;
  expiresAt: number | string;
  current: boolean;
};
export type SyncResult = {
  ok: boolean;
  code?: string;
  error?: string;
  lastSyncAt?: number;
  uploaded?: boolean;
  skipped?: boolean;
};

export type AgzosService = {
  id: string;
  name: string;
  description: string;
  plan: Plan;
  status: "soon" | "available";
  locked: boolean;
};

export type Failure = { ok: false; error: string; code?: string };
/** Troca de foto: canceled quando o usuário fecha o diálogo (sem mensagem). */
export type AvatarChange = ({ ok: true } | { ok: false; canceled?: boolean; error?: string }) &
  WithAccount;
export type Result<T extends object = object> = ({ ok: true } & T) | Failure;
type WithAccount = { account?: AccountState };

export type AccountBridge = {
  state(): Promise<AccountState>;
  signup(payload: {
    name: string;
    email: string;
    password: string;
  }): Promise<Result<{ recoveryCodes: string[] }> & WithAccount>;
  login(payload: {
    email: string;
    password: string;
  }): Promise<Result<{ recoveryCodesLeft: number | null }> & WithAccount>;
  logout(keepKeys?: boolean): Promise<Result & WithAccount>;
  syncState(): Promise<AccountSyncState | null>;
  syncGenerate(): Promise<{ ok: true; code: string } | Failure>;
  syncActivate(code: string, joining?: boolean): Promise<SyncResult>;
  syncNow(): Promise<SyncResult>;
  syncCopyCode(): Promise<Result>;
  syncClearCodeClipboard(): Promise<Result>;
  syncDisplayCode(
    password?: string,
  ): Promise<{ ok: true; code: string } | Failure | { ok: false; code: string; error?: string }>;
  syncRegenerate(): Promise<SyncResult & { code?: string }>;
  syncLostCode(password: string): Promise<Result>;
  syncDevices(): Promise<{ ok: true; devices: AccountDevice[] } | Failure>;
  syncRevokeDevice(id: string): Promise<Result>;
  syncAccountChange(keepKeys: boolean): Promise<Result>;
  me(): Promise<Result<{ recoveryCodesLeft: number | null }> & WithAccount>;
  recover(payload: {
    email: string;
    recoveryCode: string;
    newPassword: string;
  }): Promise<Result<{ recoveryCodesLeft: number | null }>>;
  changePassword(payload: { currentPassword: string; newPassword: string }): Promise<Result>;
  regenerateCodes(payload: { password: string }): Promise<Result<{ recoveryCodes: string[] }>>;
  deleteAccount(payload: { password: string }): Promise<Result & WithAccount>;
  services(): Promise<Result<{ plan: Plan; services: AgzosService[] }>>;
  /** Abre o diálogo de arquivo no main, recodifica e envia a foto. */
  changeAvatar(): Promise<AvatarChange>;
  removeAvatar(): Promise<Result & WithAccount>;
  setPickerOnStart(showOnStart: boolean): Promise<AccountState>;
  windowProfile(): Promise<GoogleProfile | null>;
  startupPicker(): Promise<{ profiles: GoogleProfile[] } | null>;
  addProfile(label?: string): Promise<Result<{ profile: GoogleProfile }> & WithAccount>;
  openProfile(id: string): Promise<{ ok: boolean }>;
  signInProfile(id: string): Promise<{ ok: boolean }>;
  updateProfile(
    id: string,
    patch: { label?: string; color?: string },
  ): Promise<{ ok: boolean; profile?: GoogleProfile }>;
  removeProfile(id: string): Promise<{ ok: boolean } & WithAccount>;
  detectProfile(id: string): Promise<{
    ok: boolean;
    profile?: GoogleProfile | null;
    reason?: ProfileReadReason | null;
  }>;
  onState(callback: (state: AccountState) => void): () => void;
};

type AccountWindow = Window & { agzosAccount?: AccountBridge };

export function accountBridge(): AccountBridge | null {
  if (typeof window === "undefined") return null;
  return (window as AccountWindow).agzosAccount ?? null;
}
