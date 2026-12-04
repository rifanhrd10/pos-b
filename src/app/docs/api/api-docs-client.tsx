"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Eye,
  EyeOff,
  FileUp,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Receipt,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  Upload,
  Webhook,
  X,
  Zap,
} from "lucide-react";
import {
  API_ENDPOINTS,
  API_GROUPS,
  type ApiAuthType,
  type ApiEndpointDoc,
  type HttpMethod,
} from "@/lib/api-docs-catalog";
import { cn } from "@/lib/utils";

const METHOD_BADGE: Record<HttpMethod, string> = {
  GET: "bg-emerald-50 text-emerald-700 border-emerald-200",
  POST: "bg-blue-50 text-blue-700 border-blue-200",
  PATCH: "bg-amber-50 text-amber-700 border-amber-200",
  PUT: "bg-amber-50 text-amber-700 border-amber-200",
  DELETE: "bg-rose-50 text-rose-700 border-rose-200",
};

const GROUP_ICON: Record<string, typeof Lock> = {
  "auth-device": ShieldCheck,
  "kasir-public": Store,
  shifts: Clock,
  sync: RefreshCw,
  expenses: Receipt,
  reports: BarChart3,
  uploads: FileUp,
  "web-internal": Webhook,
};

const AUTH_INFO: Record<ApiAuthType, { label: string; icon: typeof Lock; className: string }> = {
  bearer: {
    label: "Bearer Token",
    icon: KeyRound,
    className: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  session: {
    label: "Web Session",
    icon: Lock,
    className: "bg-slate-100 text-slate-700 border-slate-200",
  },
  public: {
    label: "Publik",
    icon: Globe,
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  webhook: {
    label: "Webhook",
    icon: Zap,
    className: "bg-purple-50 text-purple-700 border-purple-200",
  },
};

type UnifiedFormField = {
  name: string;
  type: string;
  required?: boolean;
  defaultValue?: string;
  description: string;
  kind: "text" | "number" | "date" | "boolean" | "file" | "json-complex";
};

function detectFieldKind(name: string, type: string): UnifiedFormField["kind"] {
  const lowerType = type.toLowerCase();
  const lowerName = name.toLowerCase();
  if (lowerType === "file") return "file";
  if (lowerType === "yyyy-mm-dd" || lowerName === "expensedate") return "date";
  if (lowerType.startsWith("number")) return "number";
  if (lowerType === "boolean") return "boolean";
  if (lowerType === "array" || lowerType === "object") return "json-complex";
  return "text";
}

function getUnifiedBodyFields(endpoint: ApiEndpointDoc): UnifiedFormField[] {
  const map = new Map<string, UnifiedFormField>();

  endpoint.bodyFields?.forEach((f) => {
    map.set(f.name, {
      name: f.name,
      type: f.type,
      required: f.required,
      defaultValue: f.defaultValue,
      description: f.description,
      kind: detectFieldKind(f.name, f.type),
    });
  });

  endpoint.multipartFields?.forEach((f) => {
    if (!map.has(f.name)) {
      map.set(f.name, {
        name: f.name,
        type: f.type,
        required: f.required,
        defaultValue: f.defaultValue,
        description: f.description,
        kind: detectFieldKind(f.name, f.type),
      });
    }
  });

  return Array.from(map.values());
}

function CopyButton({ text, label = "Salin" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Tersalin" : label}
    </button>
  );
}

type FlatJsonLine = {
  id: string;
  depth: number;
  keyName?: string;
  valueNode: React.ReactNode;
  collapsiblePath?: string;
  isCollapsed?: boolean;
};

function renderPrimitive(val: unknown): React.ReactNode {
  if (typeof val === "string") {
    return <span className="text-emerald-300">{JSON.stringify(val)}</span>;
  }
  if (typeof val === "number") {
    return <span className="text-amber-300">{String(val)}</span>;
  }
  if (typeof val === "boolean" || val === null) {
    return <span className="text-violet-300">{String(val)}</span>;
  }
  return <span className="text-slate-300">{String(val)}</span>;
}

function buildJsonLines(
  value: unknown,
  path: string,
  depth: number,
  collapsedPaths: Set<string>,
  keyName?: string,
  hasTrailingComma = false,
): FlatJsonLine[] {
  const comma = hasTrailingComma ? <span className="text-slate-400">,</span> : null;

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return [
        {
          id: path,
          depth,
          keyName,
          valueNode: (
            <>
              <span className="text-slate-300">[]</span>
              {comma}
            </>
          ),
        },
      ];
    }

    const isCollapsed = collapsedPaths.has(path);
    if (isCollapsed) {
      return [
        {
          id: path,
          depth,
          keyName,
          collapsiblePath: path,
          isCollapsed: true,
          valueNode: (
            <>
              <span className="text-slate-300">[</span>
              <span className="mx-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                {value.length} items
              </span>
              <span className="text-slate-300">]</span>
              {comma}
            </>
          ),
        },
      ];
    }

    const lines: FlatJsonLine[] = [
      {
        id: `${path}-open`,
        depth,
        keyName,
        collapsiblePath: path,
        isCollapsed: false,
        valueNode: <span className="text-slate-300">[</span>,
      },
    ];

    value.forEach((item, idx) => {
      lines.push(
        ...buildJsonLines(
          item,
          `${path}[${idx}]`,
          depth + 1,
          collapsedPaths,
          undefined,
          idx < value.length - 1,
        ),
      );
    });

    lines.push({
      id: `${path}-close`,
      depth,
      valueNode: (
        <>
          <span className="text-slate-300">]</span>
          {comma}
        </>
      ),
    });
    return lines;
  }

  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      return [
        {
          id: path,
          depth,
          keyName,
          valueNode: (
            <>
              <span className="text-slate-300">{"{}"}</span>
              {comma}
            </>
          ),
        },
      ];
    }

    const isCollapsed = collapsedPaths.has(path);
    if (isCollapsed) {
      return [
        {
          id: path,
          depth,
          keyName,
          collapsiblePath: path,
          isCollapsed: true,
          valueNode: (
            <>
              <span className="text-slate-300">{"{"}</span>
              <span className="mx-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                {entries.length} fields
              </span>
              <span className="text-slate-300">{"}"}</span>
              {comma}
            </>
          ),
        },
      ];
    }

    const lines: FlatJsonLine[] = [
      {
        id: `${path}-open`,
        depth,
        keyName,
        collapsiblePath: path,
        isCollapsed: false,
        valueNode: <span className="text-slate-300">{"{"}</span>,
      },
    ];

    entries.forEach(([k, v], idx) => {
      lines.push(
        ...buildJsonLines(
          v,
          `${path}.${k}`,
          depth + 1,
          collapsedPaths,
          k,
          idx < entries.length - 1,
        ),
      );
    });

    lines.push({
      id: `${path}-close`,
      depth,
      valueNode: (
        <>
          <span className="text-slate-300">{"}"}</span>
          {comma}
        </>
      ),
    });
    return lines;
  }

  return [
    {
      id: path,
      depth,
      keyName,
      valueNode: (
        <>
          {renderPrimitive(value)}
          {comma}
        </>
      ),
    },
  ];
}

function collectNestedPaths(value: unknown, path: string, depth = 0, out: string[] = []): string[] {
  if (Array.isArray(value) && value.length > 0) {
    if (depth > 0) out.push(path);
    value.forEach((item, idx) => collectNestedPaths(item, `${path}[${idx}]`, depth + 1, out));
  } else if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length > 0) {
      if (depth > 0) out.push(path);
      entries.forEach(([k, v]) => collectNestedPaths(v, `${path}.${k}`, depth + 1, out));
    }
  }
  return out;
}

function JsonCodeView({ code }: { code: string }) {
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setCollapsedPaths(new Set());
  }, [code]);

  const parsedData = useMemo(() => {
    try {
      return { ok: true as const, value: JSON.parse(code) as unknown };
    } catch {
      return { ok: false as const, value: null };
    }
  }, [code]);

  const lines = useMemo(() => {
    if (!parsedData.ok) return null;
    return buildJsonLines(parsedData.value, "root", 0, collapsedPaths);
  }, [parsedData, collapsedPaths]);

  const nestedPaths = useMemo(() => {
    if (!parsedData.ok) return [];
    return collectNestedPaths(parsedData.value, "root");
  }, [parsedData]);

  function togglePath(path: string) {
    setCollapsedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  if (!lines) {
    return (
      <div className="h-full overflow-auto rounded-xl bg-[#0f172a] p-3.5 font-mono text-xs leading-6 text-slate-300">
        <pre className="whitespace-pre-wrap">{code}</pre>
      </div>
    );
  }

  const allNestedCollapsed =
    nestedPaths.length > 0 && nestedPaths.every((p) => collapsedPaths.has(p));

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl bg-[#0f172a]">
      {nestedPaths.length > 0 && (
        <div className="flex items-center justify-end gap-2 border-b border-slate-800/80 px-3 py-1.5">
          <button
            type="button"
            onClick={() =>
              setCollapsedPaths(allNestedCollapsed ? new Set() : new Set(nestedPaths))
            }
            className="text-[11px] font-medium text-slate-400 transition hover:text-sky-300"
          >
            {allNestedCollapsed ? "Expand All" : "Collapse Nested"}
          </button>
        </div>
      )}

      <div className="flex-1 overflow-auto p-3.5 font-mono text-xs leading-6">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => (
              <tr key={line.id} className="hover:bg-white/5">
                <td className="w-8 select-none pr-2 text-right text-[11px] text-slate-500">
                  {idx + 1}
                </td>
                <td className="w-5 select-none text-center">
                  {line.collapsiblePath ? (
                    <button
                      type="button"
                      onClick={() => togglePath(line.collapsiblePath!)}
                      className="inline-flex h-4 w-4 items-center justify-center rounded text-slate-400 hover:bg-white/10 hover:text-white"
                      aria-label={line.isCollapsed ? "Expand JSON" : "Collapse JSON"}
                    >
                      {line.isCollapsed ? (
                        <ChevronRight className="h-3 w-3" />
                      ) : (
                        <ChevronDown className="h-3 w-3" />
                      )}
                    </button>
                  ) : null}
                </td>
                <td className="whitespace-pre text-slate-200">
                  <span style={{ paddingLeft: `${line.depth * 14}px` }}>
                    {line.keyName !== undefined && (
                      <>
                        <span className="text-sky-300">{JSON.stringify(line.keyName)}</span>
                        <span className="text-slate-400">: </span>
                      </>
                    )}
                    {line.collapsiblePath && line.isCollapsed ? (
                      <button
                        type="button"
                        onClick={() => togglePath(line.collapsiblePath!)}
                        className="text-left hover:opacity-85"
                      >
                        {line.valueNode}
                      </button>
                    ) : (
                      line.valueNode
                    )}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function buildResolvedUrl(
  baseUrl: string,
  path: string,
  pathValues: Record<string, string>,
  queryValues: Record<string, string>,
) {
  let finalPath = path;
  for (const [k, v] of Object.entries(pathValues)) {
    finalPath = finalPath.replace(`{${k}}`, encodeURIComponent(v || k));
  }
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(queryValues)) {
    if (v.trim() !== "") sp.set(k, v.trim());
  }
  const qs = sp.toString();
  return `${baseUrl.replace(/\/$/, "")}${finalPath}${qs ? `?${qs}` : ""}`;
}

function EndpointWorkspace({
  endpoint,
  baseUrl,
  bearerToken,
  onChangeToken,
}: {
  endpoint: ApiEndpointDoc;
  baseUrl: string;
  bearerToken: string;
  onChangeToken: (token: string) => void;
}) {
  const hasBody = endpoint.method !== "GET" && endpoint.method !== "DELETE";
  const bodyFields = useMemo(() => getUnifiedBodyFields(endpoint), [endpoint]);
  const [responseTab, setResponseTab] = useState<number | "live">(0);

  const [pathValues, setPathValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    endpoint.pathParams?.forEach((p) => {
      init[p.name] = p.defaultValue ?? "";
    });
    return init;
  });

  const [queryValues, setQueryValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    endpoint.queryParams?.forEach((q) => {
      init[q.name] = q.defaultValue ?? "";
    });
    return init;
  });

  const [headerValues, setHeaderValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    endpoint.headers?.forEach((h) => {
      init[h.name] = h.defaultValue ?? "";
    });
    return init;
  });

  const [bodyValues, setBodyValues] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    let parsedExample: Record<string, unknown> = {};
    if (endpoint.requestExample) {
      try {
        parsedExample = JSON.parse(endpoint.requestExample) as Record<string, unknown>;
      } catch {
        parsedExample = {};
      }
    }

    bodyFields.forEach((f) => {
      if (f.kind === "file") return;
      if (f.defaultValue !== undefined) {
        init[f.name] = f.defaultValue;
      } else if (parsedExample[f.name] !== undefined && parsedExample[f.name] !== null) {
        const val = parsedExample[f.name];
        init[f.name] =
          typeof val === "object" ? JSON.stringify(val, null, 2) : String(val);
      } else if (f.kind === "date") {
        init[f.name] = new Date().toISOString().slice(0, 10);
      } else {
        init[f.name] = "";
      }
    });
    return init;
  });

  const [fileValues, setFileValues] = useState<Record<string, File | null>>({});
  const [sending, setSending] = useState(false);
  const [liveResult, setLiveResult] = useState<{
    status: number;
    statusText: string;
    durationMs: number;
    body: string;
    imageUrl?: string;
    extractedToken?: string;
  } | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  const resolvedUrl = buildResolvedUrl(baseUrl, endpoint.path, pathValues, queryValues);
  const authInfo = AUTH_INFO[endpoint.auth];
  const AuthIcon = authInfo.icon;
  const GroupIcon = GROUP_ICON[endpoint.group] ?? Globe;

  async function handleSend() {
    setSending(true);
    setSendError(null);
    setResponseTab("live");

    const startedAt = performance.now();
    try {
      const headers: Record<string, string> = {};
      if (endpoint.auth === "bearer" && bearerToken.trim()) {
        headers.Authorization = `Bearer ${bearerToken.trim()}`;
      }
      for (const [k, v] of Object.entries(headerValues)) {
        if (v.trim()) headers[k] = v.trim();
      }

      const init: RequestInit = {
        method: endpoint.method,
        headers,
        credentials: endpoint.auth === "session" ? "include" : "same-origin",
      };

      if (hasBody) {
        const hasPickedFile = Object.values(fileValues).some((f) => Boolean(f));
        const sendMultipart =
          endpoint.contentType === "multipart/form-data" || hasPickedFile;

        if (sendMultipart) {
          const fd = new FormData();
          for (const field of bodyFields) {
            if (field.kind === "file") {
              const picked = fileValues[field.name];
              if (picked) fd.append(field.name, picked);
            } else {
              const val = (bodyValues[field.name] ?? "").trim();
              if (val !== "") fd.append(field.name, val);
            }
          }
          init.body = fd;
        } else {
          const payload: Record<string, unknown> = {};
          for (const field of bodyFields) {
            if (field.kind === "file") continue;
            const raw = (bodyValues[field.name] ?? "").trim();
            if (raw === "") continue;

            if (field.kind === "number") {
              const num = Number(raw);
              if (Number.isFinite(num)) payload[field.name] = num;
            } else if (field.kind === "boolean") {
              payload[field.name] = raw === "true";
            } else if (field.kind === "json-complex") {
              try {
                payload[field.name] = JSON.parse(raw);
              } catch {
                setSendError(`Field "${field.name}" harus berformat JSON array/object yang valid.`);
                setSending(false);
                return;
              }
            } else {
              payload[field.name] = raw;
            }
          }
          headers["Content-Type"] = "application/json";
          init.body = JSON.stringify(payload);
        }
      }

      const res = await fetch(resolvedUrl, init);
      const durationMs = Math.round(performance.now() - startedAt);
      const resType = res.headers.get("content-type") ?? "";

      if (resType.startsWith("image/")) {
        const blob = await res.blob();
        setLiveResult({
          status: res.status,
          statusText: res.statusText,
          durationMs,
          body: `/* Image response (${resType}, ${blob.size} bytes) */`,
          imageUrl: URL.createObjectURL(blob),
        });
        return;
      }

      const rawText = await res.text();
      let formatted = rawText;
      let extractedToken: string | undefined;
      try {
        const parsed = JSON.parse(rawText) as Record<string, unknown>;
        formatted = JSON.stringify(parsed, null, 2);
        if (typeof parsed.accessToken === "string" && parsed.accessToken) {
          extractedToken = parsed.accessToken;
        }
      } catch {
        // non-JSON
      }

      setLiveResult({
        status: res.status,
        statusText: res.statusText,
        durationMs,
        body: formatted,
        extractedToken,
      });
    } catch (err) {
      setSendError(err instanceof Error ? err.message : "Gagal menghubungi server");
    } finally {
      setSending(false);
    }
  }

  const activeExample =
    typeof responseTab === "number"
      ? endpoint.responses[responseTab] ?? endpoint.responses[0]
      : null;

  const hasInputs = Boolean(
    endpoint.pathParams?.length ||
      endpoint.queryParams?.length ||
      endpoint.headers?.length ||
      (hasBody && bodyFields.length > 0),
  );

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-soft">
      {/* Top Endpoint Title + URL + Send Bar */}
      <div className="shrink-0 border-b border-slate-200 bg-white px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <GroupIcon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold text-slate-900">{endpoint.title}</h2>
              <p className="truncate text-xs text-slate-500">{endpoint.summary}</p>
            </div>
          </div>

          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold",
              authInfo.className,
            )}
          >
            <AuthIcon className="h-3.5 w-3.5" />
            {authInfo.label}
          </span>
        </div>

        {/* Clean URL Bar + Send */}
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <div className="flex min-w-0 flex-1 items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <span
              className={cn(
                "shrink-0 border-r border-slate-200 px-3 py-2 font-mono text-xs font-extrabold",
                METHOD_BADGE[endpoint.method],
              )}
            >
              {endpoint.method}
            </span>
            <input
              type="text"
              readOnly
              value={resolvedUrl}
              className="w-full bg-transparent px-3 py-2 font-mono text-xs text-slate-800 outline-none"
            />
            <div className="pr-1.5">
              <CopyButton text={resolvedUrl} />
            </div>
          </div>

          <button
            type="button"
            onClick={handleSend}
            disabled={sending}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-60"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {sending ? "Mengirim..." : "Send"}
          </button>
        </div>
      </div>

      {/* Zero-Scroll 2-Pane Split: Left = Form Inputs | Right = Response JSON */}
      <div className="grid min-h-0 flex-1 divide-y divide-slate-200 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        {/* LEFT PANE: FORM INPUTS (No JSON textarea!) */}
        <div className="flex min-h-0 flex-col">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-slate-50/70 px-5 py-2.5">
            <div className="flex items-center gap-2">
              <ArrowUpRight className="h-4 w-4 text-blue-600" />
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Input Request
              </span>
            </div>
            <span className="text-[11px] text-slate-400">Isi form lalu tekan Send</span>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {!hasInputs ? (
              <div className="flex h-full min-h-[200px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-6 text-center">
                <Sparkles className="mb-2 h-6 w-6 text-indigo-400" />
                <p className="text-sm font-semibold text-slate-700">Langsung Siap Dipakai</p>
                <p className="mt-1 max-w-xs text-xs text-slate-400">
                  Endpoint ini tidak butuh input parameter. Klik tombol{" "}
                  <span className="font-semibold text-indigo-600">Send</span> di atas untuk mencoba.
                </p>
              </div>
            ) : (
              <>
                {/* Path Params */}
                {endpoint.pathParams && endpoint.pathParams.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Path Parameter
                    </p>
                    <div className="space-y-2.5">
                      {endpoint.pathParams.map((p) => (
                        <div key={p.name} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-bold text-slate-900">
                              {`{${p.name}}`} <span className="text-rose-500">*</span>
                            </span>
                            <span className="font-mono text-[10px] text-indigo-600">{p.type}</span>
                          </div>
                          <input
                            type="text"
                            value={pathValues[p.name] ?? ""}
                            onChange={(e) =>
                              setPathValues((prev) => ({ ...prev, [p.name]: e.target.value }))
                            }
                            placeholder={p.defaultValue || p.name}
                            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs outline-none focus:border-indigo-500"
                          />
                          <p className="mt-1 text-[11px] text-slate-500">{p.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Query Params (with automatic Date input!) */}
                {endpoint.queryParams && endpoint.queryParams.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Filter / Parameter URL
                    </p>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {endpoint.queryParams.map((q) => {
                        const kind = detectFieldKind(q.name, q.type);
                        return (
                          <div key={q.name} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
                            <div className="mb-1.5 flex items-center justify-between gap-1">
                              <span className="font-mono text-xs font-semibold text-slate-900">
                                {q.name}
                                {q.required ? <span className="ml-0.5 text-rose-500">*</span> : null}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400">{q.type}</span>
                            </div>

                            {kind === "boolean" ? (
                              <select
                                value={queryValues[q.name] ?? ""}
                                onChange={(e) =>
                                  setQueryValues((prev) => ({ ...prev, [q.name]: e.target.value }))
                                }
                                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs outline-none focus:border-indigo-500"
                              >
                                <option value="">(default)</option>
                                <option value="true">true</option>
                                <option value="false">false</option>
                              </select>
                            ) : (
                              <input
                                type={kind === "date" ? "date" : kind === "number" ? "number" : "text"}
                                value={queryValues[q.name] ?? ""}
                                onChange={(e) =>
                                  setQueryValues((prev) => ({ ...prev, [q.name]: e.target.value }))
                                }
                                placeholder={q.defaultValue || "Opsional"}
                                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs outline-none focus:border-indigo-500"
                              />
                            )}
                            <p className="mt-1 line-clamp-2 text-[11px] text-slate-500">
                              {q.description}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Custom Headers */}
                {endpoint.headers && endpoint.headers.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Header
                    </p>
                    {endpoint.headers.map((h) => (
                      <div key={h.name} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
                        <label className="mb-1.5 block font-mono text-xs font-semibold text-slate-900">
                          {h.name}
                        </label>
                        <input
                          type="text"
                          value={headerValues[h.name] ?? ""}
                          onChange={(e) =>
                            setHeaderValues((prev) => ({ ...prev, [h.name]: e.target.value }))
                          }
                          placeholder={h.description}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono text-xs outline-none focus:border-indigo-500"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* Unified Body Inputs (Text, Number, Date, File — No JSON Editor!) */}
                {hasBody && bodyFields.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Data Input
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {bodyFields.map((field) => {
                        const isFullWidth =
                          field.kind === "file" ||
                          field.kind === "json-complex" ||
                          field.name === "description" ||
                          field.name === "receiptUrl" ||
                          field.name === "note";

                        return (
                          <div
                            key={field.name}
                            className={cn(
                              "rounded-xl border border-slate-200 bg-slate-50/50 p-3",
                              isFullWidth && "sm:col-span-2",
                            )}
                          >
                            <div className="mb-1.5 flex items-center justify-between gap-2">
                              <label className="font-mono text-xs font-semibold text-slate-900">
                                {field.name}
                                {field.required ? <span className="ml-0.5 text-rose-500">*</span> : null}
                              </label>
                              <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-indigo-600 ring-1 ring-slate-200">
                                {field.kind === "date"
                                  ? "date"
                                  : field.kind === "file"
                                    ? "file"
                                    : field.type}
                              </span>
                            </div>

                            {field.kind === "file" ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-slate-300 bg-white p-2.5">
                                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-indigo-600 hover:text-indigo-700">
                                  <Upload className="h-4 w-4" />
                                  <span>
                                    {fileValues[field.name]
                                      ? fileValues[field.name]!.name
                                      : "Pilih file gambar (JPG / PNG / WEBP)..."}
                                  </span>
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    onChange={(e) =>
                                      setFileValues((prev) => ({
                                        ...prev,
                                        [field.name]: e.target.files?.[0] ?? null,
                                      }))
                                    }
                                    className="hidden"
                                  />
                                </label>
                                {fileValues[field.name] && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setFileValues((prev) => ({ ...prev, [field.name]: null }))
                                    }
                                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                    title="Hapus file"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            ) : field.kind === "boolean" ? (
                              <select
                                value={bodyValues[field.name] ?? ""}
                                onChange={(e) =>
                                  setBodyValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                                }
                                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none focus:border-indigo-500"
                              >
                                <option value="">Pilih...</option>
                                <option value="true">true</option>
                                <option value="false">false</option>
                              </select>
                            ) : field.kind === "json-complex" ? (
                              <textarea
                                value={bodyValues[field.name] ?? ""}
                                onChange={(e) =>
                                  setBodyValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                                }
                                rows={4}
                                spellCheck={false}
                                className="w-full rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-xs outline-none focus:border-indigo-500"
                              />
                            ) : (
                              <input
                                type={
                                  field.kind === "date"
                                    ? "date"
                                    : field.kind === "number"
                                      ? "number"
                                      : field.name === "password"
                                        ? "password"
                                        : "text"
                                }
                                value={bodyValues[field.name] ?? ""}
                                onChange={(e) =>
                                  setBodyValues((prev) => ({ ...prev, [field.name]: e.target.value }))
                                }
                                placeholder={field.description}
                                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none focus:border-indigo-500"
                              />
                            )}

                            <p className="mt-1.5 text-[11px] text-slate-500">{field.description}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* RIGHT PANE: RESPONSE JSON */}
        <div className="flex min-h-0 flex-col bg-slate-50/40">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Braces className="h-4 w-4 text-emerald-600" />
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Response
              </span>
              <div className="flex flex-wrap items-center gap-1 pl-1">
                {endpoint.responses.map((resp, idx) => (
                  <button
                    key={`${resp.status}-${idx}`}
                    type="button"
                    onClick={() => setResponseTab(idx)}
                    className={cn(
                      "rounded-lg px-2 py-0.5 font-mono text-[11px] font-semibold transition",
                      responseTab === idx
                        ? resp.status < 300
                          ? "bg-emerald-600 text-white"
                          : "bg-rose-600 text-white"
                        : "bg-slate-200/80 text-slate-600 hover:bg-slate-200",
                    )}
                  >
                    {resp.status}
                  </button>
                ))}
                {liveResult && (
                  <button
                    type="button"
                    onClick={() => setResponseTab("live")}
                    className={cn(
                      "rounded-lg px-2 py-0.5 font-mono text-[11px] font-semibold transition",
                      responseTab === "live"
                        ? "bg-indigo-600 text-white"
                        : "bg-indigo-50 text-indigo-700 hover:bg-indigo-100",
                    )}
                  >
                    Live ({liveResult.status} • {liveResult.durationMs}ms)
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {responseTab === "live" && liveResult?.extractedToken && (
                <button
                  type="button"
                  onClick={() => onChangeToken(liveResult.extractedToken!)}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Pakai Token
                </button>
              )}
              <CopyButton
                text={
                  responseTab === "live"
                    ? liveResult?.body ?? ""
                    : activeExample?.body ?? ""
                }
                label="Salin JSON"
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 p-4">
            {responseTab === "live" ? (
              sendError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
                  {sendError}
                </div>
              ) : sending ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-400">
                  <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
                  <p className="text-xs font-medium text-slate-500">Menghubungi server...</p>
                </div>
              ) : liveResult?.imageUrl ? (
                <div className="flex h-full items-center justify-center rounded-xl border border-slate-200 bg-white p-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={liveResult.imageUrl}
                    alt="Response preview"
                    className="max-h-80 rounded-xl object-contain"
                  />
                </div>
              ) : (
                <JsonCodeView code={liveResult?.body ?? "{}"} />
              )
            ) : (
              <JsonCodeView code={activeExample?.body ?? "{}"} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ApiDocsClient() {
  const [baseUrl, setBaseUrl] = useState("https://pos.bayaro.id");
  const [bearerToken, setBearerToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>("v1-expenses-create");
  const [openGroupId, setOpenGroupId] = useState<string | null>("expenses");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setBaseUrl(window.location.origin);
      const savedToken = window.localStorage.getItem("bayaro_api_docs_token");
      if (savedToken) setBearerToken(savedToken);
    }
  }, []);

  function updateToken(next: string) {
    setBearerToken(next);
    if (typeof window !== "undefined") {
      if (next.trim()) {
        window.localStorage.setItem("bayaro_api_docs_token", next.trim());
      } else {
        window.localStorage.removeItem("bayaro_api_docs_token");
      }
    }
  }

  const filteredEndpoints = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return API_ENDPOINTS;
    return API_ENDPOINTS.filter(
      (ep) =>
        ep.path.toLowerCase().includes(q) ||
        ep.title.toLowerCase().includes(q) ||
        ep.method.toLowerCase().includes(q),
    );
  }, [search]);

  const activeEndpoint =
    API_ENDPOINTS.find((ep) => ep.id === selectedId) ??
    filteredEndpoints[0] ??
    API_ENDPOINTS[0];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-100/70 text-slate-900">
      {/* Compact Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-sm">
            <Braces className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold text-slate-900">Bayaro API Explorer</h1>
              <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700">
                {API_ENDPOINTS.length} endpoints
              </span>
            </div>
            <p className="text-[11px] text-slate-400">{baseUrl}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex items-center">
            <KeyRound className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
            <input
              type={showToken ? "text" : "password"}
              value={bearerToken}
              onChange={(e) => updateToken(e.target.value)}
              aria-label="Bearer Token"
              placeholder="Bearer accessToken..."
              className="h-9 w-56 rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-14 font-mono text-xs text-slate-700 outline-none focus:border-indigo-500 focus:bg-white sm:w-64"
            />
            <div className="absolute right-1.5 flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                className="rounded p-1 text-slate-400 hover:text-slate-700"
              >
                {showToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
              {bearerToken && (
                <button
                  type="button"
                  onClick={() => updateToken("")}
                  className="rounded p-1 text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <Link
            href="/dashboard"
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Dashboard
          </Link>
        </div>
      </header>

      {/* Zero-Scroll Master-Detail Workspace */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-[280px_minmax(0,1fr)] lg:px-5">
        {/* Left Sidebar with Group Icons */}
        <aside className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-soft">
          <div className="border-b border-slate-100 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari API..."
                className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none focus:border-indigo-500 focus:bg-white"
              />
            </div>
          </div>

          <nav className="flex-1 space-y-4 overflow-y-auto p-3">
            {API_GROUPS.map((group) => {
              const items = filteredEndpoints.filter((ep) => ep.group === group.id);
              if (items.length === 0) return null;
              const Icon = GROUP_ICON[group.id] ?? Globe;
              const isSearching = search.trim() !== "";
              const isOpen = isSearching || openGroupId === group.id;

              return (
                <div key={group.id} className="space-y-1">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenGroupId((prev) => (prev === group.id ? null : group.id))
                    }
                    className={cn(
                      "flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[11px] font-bold uppercase tracking-wider transition",
                      isOpen
                        ? "bg-slate-100/80 text-slate-700"
                        : "text-slate-500 hover:bg-slate-50 hover:text-slate-800",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                    <span className="flex-1 truncate">{group.label}</span>
                    <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 ring-1 ring-slate-200/70">
                      {items.length}
                    </span>
                    {isOpen ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    )}
                  </button>

                  {isOpen && (
                    <ul className="space-y-0.5 pl-2">
                      {items.map((ep) => {
                        const active = activeEndpoint.id === ep.id;
                        return (
                          <li key={ep.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedId(ep.id);
                                setOpenGroupId(group.id);
                              }}
                              className={cn(
                                "flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition",
                                active
                                  ? "bg-indigo-50 font-semibold text-indigo-900 ring-1 ring-indigo-200"
                                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                              )}
                            >
                              <span
                                className={cn(
                                  "w-10 shrink-0 rounded border px-1 py-0.5 text-center font-mono text-[9px] font-bold",
                                  METHOD_BADGE[ep.method],
                                )}
                              >
                                {ep.method === "DELETE" ? "DEL" : ep.method}
                              </span>
                              <span className="truncate">{ep.title}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              );
            })}
          </nav>
        </aside>

        {/* Right Zero-Scroll Split Workspace */}
        <main className="min-h-0">
          <EndpointWorkspace
            key={activeEndpoint.id}
            endpoint={activeEndpoint}
            baseUrl={baseUrl}
            bearerToken={bearerToken}
            onChangeToken={updateToken}
          />
        </main>
      </div>
    </div>
  );
}
