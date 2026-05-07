export type SyncValidator<T> = (value: T) => string | null;
export type AsyncValidator<T> = (value: T) => Promise<string | null>;
export type GroupValidator<T> = (value: T) => Record<string, string> | null;
export type AsyncGroupValidator<T> = (value: T) => Promise<Record<string, string> | null>;

export type UpdateOn = 'change' | 'blur' | 'submit';

export interface ControlOptions<T> {
  validators?: SyncValidator<T>[];
  asyncValidators?: AsyncValidator<T>[];
  asyncDebounce?: number;
  disabled?: boolean;
  updateOn?: UpdateOn;
}

export interface GroupOptions<T> {
  validators?: GroupValidator<T>[];
  asyncValidators?: AsyncGroupValidator<T>[];
  updateOn?: UpdateOn;
}

export interface ArrayOptions<T> {
  validators?: SyncValidator<T[]>[];
  minLength?: number;
  maxLength?: number;
  updateOn?: UpdateOn;
}
