import { useState } from 'react';
import { Check, Copy, Download, Search } from 'lucide-react';
import type { ActionLogRecord } from '../../shared/types.ts';

interface ActionLogViewProps {
  logs: ActionLogRecord[];
  initialLogId?: string | null;
}

export function ActionLogView({ logs, initialLogId }: ActionLogViewProps) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(
    initialLogId && logs.some((l) => l.id === initialLogId)
      ? initialLogId
      : logs[0]?.id ?? ''
  );
  const [copied, setCopied] = useState(false);

  const filtered = logs.filter((l) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      l.actionType.toLowerCase().includes(q) ||
      l.summary.toLowerCase().includes(q) ||
      l.sourceEntityId.toLowerCase().includes(q)
    );
  });

  const activeLog = filtered.find((l) => l.id === selectedId) ?? filtered[0] ?? null;

  const handleCopy = async () => {
    if (!activeLog) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(activeLog, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleExportAll = () => {
    const blob = new Blob([JSON.stringify(filtered, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fr8connectionchat-actions-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by action type, trip ref, or summary…"
            className="w-full pl-9 pr-3 py-2 text-sm bg-surface border border-border-hairline rounded-md text-ink"
          />
        </div>

        <button
          type="button"
          onClick={handleExportAll}
          disabled={filtered.length === 0}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-ink border border-border-hairline bg-surface hover:bg-surface-muted disabled:opacity-50 rounded-md transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export JSON ({filtered.length})</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-surface border border-border-hairline rounded-lg overflow-hidden divide-y divide-border-hairline max-h-[600px] overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-sm text-ink-muted">
              No structured JSON actions match your filter.
            </div>
          ) : (
            filtered.map((log) => {
              const selected = activeLog?.id === log.id;
              return (
                <button
                  key={log.id}
                  type="button"
                  onClick={() => setSelectedId(log.id)}
                  className={`w-full px-4 py-3 text-left transition-colors ${
                    selected ? 'bg-brand-soft' : 'hover:bg-canvas'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-brand">
                      {log.actionType}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-ink-subtle">
                      {log.createdAt.slice(0, 19).replace('T', ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-ink mt-1 leading-relaxed">{log.summary}</p>
                  <p className="text-[11px] font-mono text-ink-subtle mt-1">
                    Source: {log.sourceEntityId}
                  </p>
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-7 bg-slate-950 border border-slate-800 rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3">
            <span className="text-xs font-mono text-slate-300 truncate">
              {activeLog ? `${activeLog.actionType} · ${activeLog.id}` : 'JSON Action Inspector'}
            </span>
            {activeLog && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-200 border border-slate-700 hover:bg-slate-800 rounded transition-colors whitespace-nowrap"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy JSON'}</span>
              </button>
            )}
          </div>
          <div className="p-4 overflow-x-auto max-h-[540px]">
            <pre className="text-[12px] font-mono leading-relaxed text-slate-100">
              {activeLog
                ? JSON.stringify(activeLog, null, 2)
                : '// Select an action record to inspect its structured JSON payload.'}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
