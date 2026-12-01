import { useEffect, useRef, useState } from 'react';
import Icon from './Icon';

/** Native <dialog> wrapper: focus trapping, Esc to close and backdrop come for free. */
export function Modal({ open, title, onClose, children, footer, onSubmit }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog ref={ref} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="m-auto w-[min(640px,calc(100vw-32px))] rounded-2xl p-0 shadow-2xl backdrop:bg-slate-900/50">
      {open && (
        <form onSubmit={(e) => { e.preventDefault(); onSubmit?.(new FormData(e.currentTarget)); }} noValidate={false}>
          <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-bold">{title}</h2>
            <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Close">
              <Icon name="close" />
            </button>
          </header>
          <div className="max-h-[65vh] overflow-y-auto px-5 pb-1 pt-4">{children}</div>
          <footer className="flex justify-end gap-2.5 border-t border-slate-200 px-5 py-3.5">{footer}</footer>
        </form>
      )}
    </dialog>
  );
}

/**
 * fields: [{ name, label, type: text|email|tel|number|date|password|select|textarea,
 *            options: [[value,label]], required, full, step, default }]
 */
export function FormModal({ open, title, fields, values = {}, submitLabel = 'Save', onSubmit, onClose }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setError(''); }, [open]);

  async function handle(fd) {
    const out = {};
    for (const f of fields) {
      const raw = fd.get(f.name) ?? '';
      out[f.name] = f.type === 'number' && raw !== '' ? Number(raw) : raw;
    }
    setBusy(true);
    setError('');
    try {
      await onSubmit(out);
      onClose();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} title={title} onClose={onClose} onSubmit={handle}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving...' : submitLabel}</button>
      </>}>
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        {fields.map((f, i) => <Field key={f.name} field={f} value={values[f.name] ?? f.default ?? ''} autoFocus={i === 0} />)}
      </div>
      <p role="alert" className="mt-2 min-h-5 text-sm text-red-600">{error}</p>
    </Modal>
  );
}

function Field({ field: f, value, autoFocus }) {
  const common = { id: `f-${f.name}`, name: f.name, required: f.required, autoFocus, className: 'input' };
  let input;
  if (f.type === 'select') {
    input = (
      <select {...common} defaultValue={value ?? ''}>
        {!f.required && <option value="">-</option>}
        {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    );
  } else if (f.type === 'textarea') {
    input = <textarea {...common} defaultValue={value ?? ''} className="input min-h-20 resize-y" />;
  } else {
    input = <input {...common} type={f.type || 'text'} defaultValue={value ?? ''} autoComplete={f.autocomplete}
      {...(f.type === 'number' ? { min: 0, step: f.step || 'any' } : {})} />;
  }
  return (
    <label htmlFor={common.id} className={`flex flex-col gap-1.5 text-sm font-semibold text-slate-700 ${f.full || f.type === 'textarea' ? 'sm:col-span-2' : ''}`}>
      <span>{f.label}{f.required && <span className="text-red-600"> *</span>}</span>
      {input}
    </label>
  );
}

export function ConfirmModal({ open, message, confirmLabel = 'Yes, delete', onConfirm, onClose }) {
  return (
    <Modal open={open} title="Please confirm" onClose={onClose} onSubmit={() => { onConfirm(); onClose(); }}
      footer={<>
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn bg-red-600 text-white hover:bg-red-700" autoFocus>{confirmLabel}</button>
      </>}>
      <p className="pb-4">{message}</p>
    </Modal>
  );
}
