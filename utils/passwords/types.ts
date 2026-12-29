/**
 * The app's short names for the shapes of handbook/engine-boundary.md, "Saved passwords". Each is written once, in the
 * engine module, so the screens, the mock and the native calls can't drift apart.
 */
import type * as Engine from 'maglev-engine';

export type {
  PasswordCharge as Charge,
  PasswordChargeEvent as ChargeEvent,
  PasswordFailure,
  PasswordFileDeleted as FileDeleted,
  PasswordFillEvent as FillEvent,
  PasswordFillName as FillName,
  PasswordImportDiffers as Differs,
  PasswordImportPreview as ImportPreview,
  PasswordImportResult as ImportResult,
  PasswordOffer,
  PasswordOfferAnswer as OfferAnswer,
  PasswordReply as Reply,
  PasswordRow,
  PasswordsStatus,
} from 'maglev-engine';

/** Every call of the store: all of the engine's that start with "password". The mock has to answer each in the same shape. */
type NativePasswordsApi = { [K in keyof typeof Engine as K extends `password${string}` ? K : never]: (typeof Engine)[K] };
export type PasswordsApi = Omit<NativePasswordsApi, 'passwordsClear'> & { passwordsClear: () => ReturnType<NativePasswordsApi['passwordsClear']> };
export type PasswordEvents = { onPasswordsChanged: { revision: number }; onPasswordOffer: { offer: Engine.PasswordOffer | null } };
