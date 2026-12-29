import { id } from './id';

export type MessageKey = keyof typeof id;

export function format(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : placeholder,
  );
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  return format(id[key], params ?? {});
}
