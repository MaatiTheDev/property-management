import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { ConfirmModal, FormModal } from './Modal';
import PageTitle, { ErrorText, Loading } from './PageTitle';

/**
 * Generic list + add/edit/delete page.
 * cfg: { title, singular, addLabel, resource, nameOf, filters, columns, form: async (row) => fields, rowActions,
 *        description, readOnly, canEdit?(row), canDelete?(row), headerActions?(reload) }
 * filters: [{ name, label, options: ['A', 'B'] or [['value', 'Label'], ...] }]
 * rowActions: [{ label, show?(row), onClick(row, reload) }]
 */
export default function ResourcePage({ cfg, openAdd = false, initialFilters }) {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(() => initialFilters || {});
  const [editing, setEditing] = useState(null); // { row, fields }
  const [deleting, setDeleting] = useState(null);

  // Debounce the search box
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    const params = new URLSearchParams(Object.entries({ q: query, ...filters }).filter(([, v]) => v));
    try {
      setRows(await api(`/${cfg.resource}${params.size ? `?${params}` : ''}`));
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [cfg.resource, query, filters]);

  useEffect(() => { load(); }, [load]);

  const openForm = useCallback(async (row) => {
    try {
      setEditing({ row, fields: await cfg.form(row) });
    } catch (e) {
      toast(e.message, true);
    }
  }, [cfg, toast]);

  // Open the add form once on mount when requested (e.g. from the dashboard)
  const openedOnce = useRef(false);
  useEffect(() => {
    if (openAdd && !openedOnce.current) { openedOnce.current = true; openForm(null); }
  }, [openAdd, openForm]);

  async function save(values) {
    const row = editing.row;
    await api(row ? `/${cfg.resource}/${row.id}` : `/${cfg.resource}`, { method: row ? 'PUT' : 'POST', body: values });
    toast(`${cfg.singular} ${row ? 'updated' : 'added'}`);
    load();
  }

  async function remove(row) {
    try {
      await api(`/${cfg.resource}/${row.id}`, { method: 'DELETE' });
      toast(`${cfg.singular} deleted`);
      load();
    } catch (e) {
      toast(e.message, true);
    }
  }

  return (
    <>
      <PageTitle title={cfg.title}>
        <div className="flex flex-wrap gap-2">
          {cfg.headerActions?.(load)}
          {!cfg.readOnly && cfg.addLabel && <button className="btn btn-primary" onClick={() => openForm(null)}>+ {cfg.addLabel}</button>}
        </div>
      </PageTitle>
      {cfg.description && <p className="-mt-2 mb-4 text-sm text-slate-500">{cfg.description}</p>}

      <div className="panel">
        <div className="mb-3.5 flex flex-wrap gap-2.5">
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${cfg.title.toLowerCase()}...`}
            aria-label="Search" className="input min-w-52 flex-1" />
          {(cfg.filters || []).map((f) => (
            <select key={f.name} aria-label={f.label} className="input w-auto" value={filters[f.name] || ''}
              onChange={(e) => setFilters((s) => ({ ...s, [f.name]: e.target.value }))}>
              <option value="">All {f.label}</option>
              {f.options.map((o) => (Array.isArray(o)
                ? <option key={o[0]} value={o[0]}>{o[1]}</option>
                : <option key={o}>{o}</option>))}
            </select>
          ))}
        </div>

        {error ? <ErrorText>{error}</ErrorText> : !rows ? <Loading /> : !rows.length
          ? <p className="py-7 text-center text-slate-500">No records found</p>
          : (
            <div className="relative overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    {cfg.columns.map((c) => <th key={c.label} className={`th ${c.num ? 'text-right' : ''}`}>{c.label}</th>)}
                    {(!cfg.readOnly || cfg.rowActions) && <th className="th"><span className="sr-only">Actions</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      {cfg.columns.map((c) => (
                        <td key={c.label} className={`td ${c.num ? 'whitespace-nowrap text-right tabular-nums' : ''}`}>
                          {c.render ? c.render(r) : r[c.key]}
                        </td>
                      ))}
                      {(!cfg.readOnly || cfg.rowActions) && <td className="td whitespace-nowrap text-right">
                        <div className="inline-flex gap-1.5">
                          {(cfg.rowActions || []).filter((a) => !a.show || a.show(r)).map((a) => (
                            <button key={a.label} className="btn btn-ghost btn-sm" onClick={() => a.onClick(r, load)}>{a.label}</button>
                          ))}
                          {!cfg.readOnly && (!cfg.canEdit || cfg.canEdit(r)) && <button className="btn btn-ghost btn-sm" onClick={() => openForm(r)}>Edit</button>}
                          {!cfg.readOnly && (!cfg.canDelete || cfg.canDelete(r)) && (
                            <button className="btn btn-danger btn-sm" onClick={() => setDeleting(r)}>Delete</button>
                          )}
                        </div>
                      </td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </div>

      <FormModal open={!!editing} title={editing?.row ? `Edit ${cfg.singular}` : cfg.addLabel}
        fields={editing?.fields || []} values={editing?.row || {}} onSubmit={save} onClose={() => setEditing(null)} />
      <ConfirmModal open={!!deleting} onClose={() => setDeleting(null)} onConfirm={() => remove(deleting)}
        message={deleting && `Delete ${cfg.singular.toLowerCase()} "${cfg.nameOf(deleting)}"? This cannot be undone.`} />
    </>
  );
}
