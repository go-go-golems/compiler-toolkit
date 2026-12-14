import type { ParamControl } from '@go-go-golems/compiler-toolkit';
import { esc } from './ui.ts';

export function controlField(p: ParamControl, options: Record<string, unknown>) {
  const value = options[p.name] ?? p.value;
  const label = esc(p.help.summary);
  const name = esc(p.name);
  if (p.kind === 'choice') {
    const choices = Object.entries(p.choices).map(([key, doc]) =>
      `<option value="${esc(key)}" data-detail="${esc(doc.detail ?? '')}" ${value === key ? 'selected' : ''}>${esc(doc.summary)}</option>`);
    return `<label>${label}<select name="${name}">${choices.join('')}</select></label>`;
  }
  const help = `<p class="note">${esc(p.help.detail ?? '')}</p>`;
  return (p.kind === 'boolean'
    ? `<label class="inline"><input type="checkbox" name="${name}" ${value === true ? 'checked' : ''}> ${label}</label>`
    : `<label>${label}<input class="filter" name="${name}" type="number" required step="1" min="${p.min ?? Number.MIN_SAFE_INTEGER}" max="${p.max ?? Number.MAX_SAFE_INTEGER}" value="${esc(String(value))}"></label>`) + help;
}

/** Validate the rendered controls before saving a batch of edits. */
export function controlValues(el: Element, controls: readonly ParamControl[]): Record<string, string | boolean | number> | null {
  const result: Record<string, string | boolean | number> = {};
  for (const p of controls) {
    const input = el.querySelector<HTMLInputElement>(`[name="${CSS.escape(p.name)}"]`)!;
    if (!input.reportValidity()) return null;
    result[p.name] = p.kind === 'boolean' ? input.checked : p.kind === 'choice' ? input.value : input.valueAsNumber;
  }
  return result;
}
