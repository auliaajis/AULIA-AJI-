export type NeoDialogTone = 'info' | 'success' | 'warning' | 'danger';

export interface NeoDialogRequest {
  id: number;
  kind: 'alert' | 'confirm';
  title: string;
  message: string;
  tone: NeoDialogTone;
  confirmLabel: string;
  cancelLabel: string;
  resolve: (result: boolean) => void;
}

export interface NeoConfirmOptions {
  title?: string;
  tone?: NeoDialogTone;
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface NeoAlertOptions {
  title?: string;
  tone?: NeoDialogTone;
}

type Listener = (req: NeoDialogRequest | null) => void;

let nextId = 1;
const queue: NeoDialogRequest[] = [];
let current: NeoDialogRequest | null = null;
const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((fn) => fn(current));
}

function advance() {
  if (current) return;
  current = queue.shift() || null;
  emit();
}

export function subscribeNeoDialog(listener: Listener): () => void {
  listeners.add(listener);
  listener(current);
  return () => {
    listeners.delete(listener);
  };
}

export function closeNeoDialog(result: boolean) {
  if (!current) return;
  const done = current;
  current = null;
  try {
    done.resolve(result);
  } finally {
    advance();
  }
}

export function showNeoConfirm(message: string, options: NeoConfirmOptions = {}): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    queue.push({
      id: nextId++,
      kind: 'confirm',
      title: options.title || 'Konfirmasi Tindakan',
      message,
      tone: options.tone || 'warning',
      confirmLabel: options.confirmLabel || 'Ya, Lanjutkan',
      cancelLabel: options.cancelLabel || 'Batal',
      resolve,
    });
    advance();
  });
}

export function showNeoAlert(message: string, options: NeoAlertOptions = {}): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    queue.push({
      id: nextId++,
      kind: 'alert',
      title: options.title || 'Informasi SIKAP-BK',
      message,
      tone: options.tone || 'info',
      confirmLabel: 'Mengerti',
      cancelLabel: 'Tutup',
      resolve,
    });
    advance();
  });
}
