/**
 * hermes-council — desktop panel.
 *
 * /council page: the 4 fixed seats (name + duty are static product copy from
 * the backend), each with provider/model dropdowns; optional Judge; Chairman.
 * Autosaves via ctx.rest POST /config. Run history at the bottom.
 *
 * All model calls happen in the gateway (dashboard/plugin_api.py + engine) and
 * borrow the user's existing provider credentials — this half is pure UI.
 */

import {
	Button,
	Codicon,
	cn,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	Popover,
	PopoverContent,
	PopoverTrigger,
	host,
	Loader,
	ROUTES_AREA,
	ScrollArea,
	SearchField,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
	SIDEBAR_NAV_AREA,
	Switch,
	useMutation,
	useQuery,
	useQueryClient,
} from "@hermes/plugin-sdk";
import { useEffect, useMemo, useState } from "react";
import { jsx, jsxs } from "react/jsx-runtime";

const ID = "hermes-council";
let CTX = null;

function useCouncilConfig() {
	return useQuery({
		queryKey: [ID, "config"],
		queryFn: () => CTX.rest("/config"),
		staleTime: 30_000,
	});
}

function useProviders() {
	return useQuery({
		queryKey: [ID, "models"],
		queryFn: async () => (await CTX.rest("/models")).providers || [],
		staleTime: 60_000,
	});
}

function useRuns() {
	return useQuery({
		queryKey: [ID, "runs"],
		queryFn: async () => (await CTX.rest("/runs?limit=20")).runs || [],
	});
}

function useRun(runId) {
	return useQuery({
		queryKey: [ID, "run", runId],
		queryFn: () => CTX.rest(`/runs/${encodeURIComponent(runId)}`),
		enabled: !!runId,
		staleTime: 5 * 60_000,
	});
}

function RunDialog({ runId, onClose }) {
	const runQ = useRun(runId);
	const r = runQ.data;
	const chair = r?.chairman;
	return jsx(Dialog, {
		open: !!runId,
		onOpenChange: (v) => {
			if (!v) onClose();
		},
		children: jsx(DialogContent, {
			className: "max-w-2xl",
			children: jsxs("div", {
				className: "flex max-h-[70vh] flex-col gap-3",
				children: [
					jsx(DialogHeader, {
						children: jsx(DialogTitle, {
							className: "pr-8 text-sm font-semibold",
							children: r?.query || "Deliberation",
						}),
					}),
					jsx(DialogDescription, {
						className: "text-xs",
						children: [
							chair?.provider ? `Chairman: ${chair.provider} · ${chair.model}` : "Chairman",
							r?.run_id ? ` · ${r.run_id}` : "",
						].join(""),
					}),
					jsx("div", {
						className:
							"min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap rounded-md border border-(--ui-stroke-tertiary) p-3 text-xs leading-relaxed text-(--ui-text-primary)",
						children: runQ.isLoading
							? "Loading…"
							: runQ.isError
								? String(runQ.error?.message || runQ.error)
								: r?.answer || "(no answer stored for this run)",
					}),
					jsx("div", {
						className: "flex justify-end",
						children: jsx(Button, { onClick: onClose, children: "Close" }),
					}),
				],
			}),
		}),
	});
}

function useFullCatalog(provider, enabled) {
	return useQuery({
		queryKey: [ID, "models-full", provider],
		queryFn: async () => {
			const res = await CTX.rest(`/models/full?provider=${encodeURIComponent(provider)}`);
			return res.models || [];
		},
		enabled: !!provider && enabled,
		staleTime: 5 * 60_000,
	});
}

function ModelOption({ label, hint, selected, onSelect }) {
	return jsxs("button", {
		type: "button",
		onClick: onSelect,
		className: cn(
			"flex w-full items-center gap-2 rounded-[2.5px] px-2 py-1 text-left text-xs text-(--ui-text-primary) hover:bg-(--ui-bg-elevated)",
			selected && "text-(--ui-accent)",
		),
		children: [
			selected
				? jsx(Codicon, { name: "check", size: "0.75rem", className: "shrink-0 opacity-70" })
				: jsx("span", { className: "h-3 w-3 shrink-0" }),
			jsx("span", { className: "truncate", children: label }),
			hint ? jsx("span", { className: "ml-auto shrink-0 text-[0.625rem] text-(--ui-text-quaternary)", children: hint }) : null,
		],
	});
}

function ModelPicker({ slot, onChange, providers, required = false }) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	// The full models.dev catalog is fetched once the list is opened for a
	// provider; the curated picker payload renders instantly either way.
	const fullQ = useFullCatalog(slot.provider, open);

	const curated = useMemo(() => {
		const p = (providers || []).find((x) => x.provider === slot.provider);
		return p ? p.models : [];
	}, [providers, slot.provider]);

	const all = useMemo(() => {
		const seen = new Set();
		const out = [];
		for (const m of [...(fullQ.data || []), ...curated]) {
			const key = String(m).toLowerCase();
			if (!key || seen.has(key)) continue;
			seen.add(key);
			out.push(String(m));
		}
		return out;
	}, [fullQ.data, curated]);

	const typed = query.trim();
	const q = typed.toLowerCase();
	const filtered = useMemo(
		() => (q ? all.filter((m) => m.toLowerCase().includes(q)) : all),
		[all, q],
	);
	const exact = all.some((m) => m.toLowerCase() === q);

	const choose = (model) => {
		onChange({ ...slot, model, enabled: true });
		setOpen(false);
		setQuery("");
	};

	return jsxs("div", {
		className: "flex flex-wrap items-center gap-2",
		children: [
			jsxs(Select, {
				value: slot.provider || "",
				onValueChange: (v) => {
					onChange({ ...slot, provider: v, model: "", enabled: false });
					setQuery("");
				},
				children: [
					jsx(SelectTrigger, {
						size: "sm",
						className: "min-w-28",
						children: jsx(SelectValue, { placeholder: "Provider…" }),
					}),
					jsx(SelectContent, {
						children: (providers || []).map((p) =>
							jsx(SelectItem, { value: p.provider, children: p.name || p.provider }, p.provider),
						),
					}),
				],
			}),
			jsxs(Popover, {
				open,
				onOpenChange: (v) => {
					setOpen(v);
					if (!v) setQuery("");
				},
				children: [
					jsx(PopoverTrigger, {
						asChild: true,
						children: jsxs("button", {
							type: "button",
							disabled: !slot.provider,
							className:
								"flex min-w-44 items-center justify-between gap-2 rounded-[2.5px] border border-(--ui-stroke-tertiary) px-2 py-1 text-left text-xs text-(--ui-text-primary) outline-none hover:border-(--ui-stroke-secondary) disabled:cursor-not-allowed disabled:opacity-50",
							children: [
								jsx("span", { className: "truncate", children: slot.model || "Model…" }),
								jsx(Codicon, { name: "chevron-down", size: "0.75rem", className: "shrink-0 opacity-60" }),
							],
						}),
					}),
					jsxs(PopoverContent, {
						align: "start",
						className: "w-80 p-0",
						children: [
							jsx("div", {
								className: "border-b border-(--ui-stroke-tertiary) p-1.5",
								children: jsx(SearchField, {
									placeholder: "Search or paste a model id…",
									value: query,
									onChange: setQuery,
									variant: "box",
								}),
							}),
							jsxs("div", {
								className: "max-h-64 overflow-y-auto p-1",
								children: [
									typed && !exact
										? jsx(
												ModelOption,
												{
													label: `Use “${typed}”`,
													hint: "custom",
													selected: false,
													onSelect: () => choose(typed),
												},
												"custom",
											)
										: null,
									...filtered
										.slice(0, 400)
										.map((m) =>
											jsx(
												ModelOption,
												{
													label: m,
													selected: m === slot.model,
													onSelect: () => choose(m),
												},
												m,
											),
										),
									filtered.length === 0 && !typed
										? jsx("div", {
												className: "px-2 py-3 text-[0.6875rem] text-(--ui-text-tertiary)",
												children: fullQ.isLoading ? "Loading catalog…" : "No models for this provider",
											})
										: null,
									typed && filtered.length === 0
										? jsx("div", {
												className: "px-2 py-2 text-[0.6875rem] text-(--ui-text-quaternary)",
												children: fullQ.isLoading ? "Loading catalog…" : "No match — the row above uses it as a custom id.",
											})
										: null,
								],
							}),
							jsx("div", {
								className: "border-t border-(--ui-stroke-tertiary) px-2 py-1 text-[0.625rem] text-(--ui-text-quaternary)",
								children: fullQ.data?.length
									? `${all.length} models from ${slot.provider}`
									: "Curated list — open again once the catalog loads",
							}),
						],
					}),
				],
			}),
			slot.provider && !required
				? jsx(Button, {
						onClick: () => onChange({ ...slot, provider: "", model: "", enabled: false }),
						children: "Clear",
					})
				: null,
		],
	});
}

// Per-slot reasoning effort. Values mirror hermes_constants.VALID_REASONING_EFFORTS
// plus "none" (explicitly off); "default" leaves the slot unset so the provider /
// model decides. Stored as the slot's reasoning_effort field.
const REASONING_OPTIONS = [
	{ value: "default", label: "Reasoning: default" },
	{ value: "none", label: "Reasoning: off" },
	{ value: "minimal", label: "Reasoning: minimal" },
	{ value: "low", label: "Reasoning: low" },
	{ value: "medium", label: "Reasoning: medium" },
	{ value: "high", label: "Reasoning: high" },
	{ value: "xhigh", label: "Reasoning: xhigh" },
	{ value: "max", label: "Reasoning: max" },
	{ value: "ultra", label: "Reasoning: ultra" },
	{ value: "persistent", label: "Reasoning: persistent" },
];

function ReasoningSelect({ slot, onChange }) {
	const known = REASONING_OPTIONS.some((o) => o.value === (slot.reasoning_effort || "default"));
	const current = known ? slot.reasoning_effort || "default" : "default";
	return jsxs(Select, {
		value: current,
		onValueChange: (v) => onChange({ ...slot, reasoning_effort: v === "default" ? "" : v }),
		children: [
			jsx(SelectTrigger, {
				size: "sm",
				className: "min-w-36",
				children: jsx(SelectValue, {}),
			}),
			jsx(SelectContent, {
				children: REASONING_OPTIONS.map((o) =>
					jsx(SelectItem, { value: o.value, children: o.label }, o.value),
				),
			}),
		],
	});
}

function CouncilPage() {
	const qc = useQueryClient();
	const cfgQ = useCouncilConfig();
	const provQ = useProviders();
	const runsQ = useRuns();
	const [openRunId, setOpenRunId] = useState(null);
	// A background refetch must never write the loaded preset back to disk.
	const [edits, setEdits] = useState(null);
	const draft = edits ?? cfgQ.data?.preset;
	const setDraft = (update) => setEdits((prev) => update(prev ?? cfgQ.data.preset));

	const save = useMutation({
		mutationFn: (preset) =>
			CTX.rest("/config", {
				method: "POST",
				body: { presets: { default: preset }, default_preset: "default" },
			}),
		onSuccess: (res) => {
			if (res?.error) host.notifyError?.(res.error);
			else qc.invalidateQueries({ queryKey: [ID, "config"] });
		},
		onError: (e) => host.notifyError?.(String(e?.message || e)),
	});

	// Debounced autosave — only once the draft can pass the server's write
	// validation (>=1 enabled seat with a model, a chairman, no half-filled
	// slot). Saving an empty/partial draft just raises a validation toast.
	const payloadReady = (p) =>
		!!p &&
		!!p.chairman?.provider &&
		!!p.chairman?.model &&
		(p.members || []).some((m) => m.provider && m.model && m.enabled !== false) &&
		!(p.members || []).some((m) => !!m.provider !== !!m.model) &&
		!(p.judge && !!p.judge.provider !== !!p.judge.model);
	useEffect(() => {
		if (!edits || !payloadReady(edits) || save.isPending || save.variables === edits) return;
		const t = setTimeout(() => save.mutate(edits), 600);
		return () => clearTimeout(t);
	}, [edits, save.isPending, save.variables]); // eslint-disable-line react-hooks/exhaustive-deps

	const setSeat = (i, slot) =>
		setDraft((prev) => ({ ...prev, members: prev.members.map((s, j) => (j === i ? { ...s, ...slot } : s)) }));

	if (cfgQ.isLoading || provQ.isLoading) return jsx(Loader, {});
	if (!draft) return jsx("div", { className: "p-5 text-xs text-(--ui-text-tertiary)", children: "Loading council…" });

	const seats = cfgQ.data?.seats || [];

	return jsx(ScrollArea, {
		className: "h-full",
		children: jsxs("div", {
			className: "mx-auto max-w-2xl space-y-4 p-5",
			children: [
				jsxs("div", {
					children: [
						jsx("h1", { className: "text-lg font-semibold text-(--ui-text-primary)", children: "LLM Council" }),
						jsx("p", {
							className: "mt-0.5 text-xs text-(--ui-text-tertiary)",
							children:
								"Four fixed seats answer in parallel, anonymously review and rank each other, then the Chairman synthesizes the final answer. Pick a model per seat — your existing provider credentials are used; no API keys here.",
						}),
					],
				}),

				...seats.map((seat, i) =>
					jsx(
						"div",
						{
							className: "rounded-lg border border-(--ui-stroke-tertiary) bg-(--ui-bg-elevated) p-3",
							children: jsxs("div", {
								children: [
									jsxs("div", {
										className: "flex items-baseline justify-between gap-2",
										children: [
											jsx("span", { className: "text-xs font-semibold text-(--ui-text-primary)", children: seat.name }),
											jsx("span", {
												className: "font-mono text-[0.625rem] text-(--ui-text-quaternary)",
												children:
													draft.members[i]?.provider && draft.members[i]?.model
														? `${draft.members[i].provider} · ${draft.members[i].model}`
														: "no model selected",
											}),
										],
									}),
									jsx("p", {
										className: "mt-0.5 text-[0.6875rem] leading-snug text-(--ui-text-tertiary)",
										children: seat.role,
									}),
									jsx("div", {
										className: "mt-2",
										children: jsx(ModelPicker, {
											slot: draft.members[i] || { provider: "", model: "" },
											providers: provQ.data,
											onChange: (slot) => setSeat(i, slot),
										}),
									}),
									draft.members[i]?.provider
										? jsx("div", {
												className: "mt-1.5",
												children: jsx(ReasoningSelect, {
													slot: draft.members[i],
													onChange: (slot) => setSeat(i, slot),
												}),
											})
										: null,
								],
							}),
						},
						seat.name,
					),
				),

				// Judge
				jsxs("div", {
					className: "rounded-lg border border-(--ui-stroke-tertiary) bg-(--ui-bg-elevated) p-3",
					children: [
						jsxs("div", {
							className: "flex items-baseline justify-between gap-2",
							children: [
								jsx("span", { className: "text-xs font-semibold text-(--ui-text-primary)", children: "Judge" }),
								jsx("span", { className: "text-[0.625rem] text-(--ui-text-quaternary)", children: "optional" }),
							],
						}),
						jsx("p", {
							className: "mt-0.5 text-[0.6875rem] text-(--ui-text-tertiary)",
							children: "Empty: the seats review each other anonymously. Set a judge to rank in one call instead.",
						}),
						jsx("div", {
							className: "mt-2",
							children: jsx(ModelPicker, {
								slot: draft.judge || { provider: "", model: "" },
								providers: provQ.data,
								onChange: (slot) => setDraft((prev) => ({ ...prev, judge: { ...prev.judge, ...slot } })),
							}),
						}),
						draft.judge?.provider
							? jsx("div", {
									className: "mt-1.5",
									children: jsx(ReasoningSelect, {
										slot: draft.judge,
										onChange: (slot) => setDraft((prev) => ({ ...prev, judge: { ...prev.judge, ...slot } })),
									}),
								})
							: null,
					],
				}),

				// Chairman
				jsxs("div", {
					className: "rounded-lg border border-(--ui-accent)/40 bg-(--ui-accent)/5 p-3",
					children: [
						jsxs("div", {
							className: "flex items-baseline justify-between gap-2",
							children: [
								jsx("span", { className: "text-xs font-semibold text-(--ui-text-primary)", children: "Chairman" }),
								jsx("span", { className: "text-[0.625rem] text-(--ui-text-quaternary)", children: "acting model · billed for the run" }),
							],
						}),
						jsx("div", {
							className: "mt-2",
							children: jsx(ModelPicker, {
								required: true,
								slot: draft.chairman || { provider: "", model: "" },
								providers: provQ.data,
								onChange: (slot) => setDraft((prev) => ({ ...prev, chairman: { ...prev.chairman, ...slot } })),
							}),
						}),
						draft.chairman?.provider
							? jsx("div", {
									className: "mt-1.5",
									children: jsx(ReasoningSelect, {
										slot: draft.chairman,
										onChange: (slot) => setDraft((prev) => ({ ...prev, chairman: { ...prev.chairman, ...slot } })),
									}),
								})
							: null,
					],
				}),

				// Lite
				jsxs("label", {
					className: "flex items-center gap-2 text-xs text-(--ui-text-secondary)",
					children: [
						jsx(Switch, {
							checked: !!draft.lite,
							onCheckedChange: (v) => setDraft((prev) => ({ ...prev, lite: v === true })),
						}),
						"Lite — skip peer review (N+1 calls instead of 2N+1)",
					],
				}),

				jsx(Button, {
					onClick: () => save.mutate(draft),
					disabled: save.isPending || !payloadReady(draft),
					children: save.isPending ? "Saving…" : "Save council",
				}),

				!payloadReady(draft)
					? jsx("p", {
							className: "text-xs text-(--ui-text-tertiary)",
							children: "To save, choose a provider and model for at least one seat and the Chairman. Complete or clear any other selections.",
						})
					: null,

				runsQ.data?.length
					? jsxs("div", {
							children: [
								jsx("div", {
									className: "mb-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-(--ui-text-tertiary)",
									children: "Recent deliberations",
								}),
								jsx("div", {
									className: "space-y-1",
									children: runsQ.data.map((r) =>
										jsxs("button", {
											type: "button",
											onClick: () => setOpenRunId(r.run_id),
											className:
												"flex w-full flex-col rounded-md border border-(--ui-stroke-tertiary) px-2.5 py-1.5 text-left text-xs hover:bg-(--ui-bg-elevated)",
											children: [
												jsx("div", { className: "truncate text-(--ui-text-primary)", children: r.query }),
												jsx("div", { className: "text-[0.625rem] text-(--ui-text-quaternary)", children: r.run_id }),
											],
										}, r.run_id),
									),
								}),
							],
						})
					: null,

				jsx(RunDialog, { runId: openRunId, onClose: () => setOpenRunId(null) }),
			],
		}),
	});
}

export default {
	id: ID,
	name: "LLM Council",
	defaultEnabled: true,
	register(ctx) {
		CTX = ctx;
		ctx.register({
			id: "page",
			area: ROUTES_AREA,
			data: { path: "/council" },
			render: () => jsx(CouncilPage, {}),
		});
		ctx.register({
			id: "nav",
			area: SIDEBAR_NAV_AREA,
			order: 85,
			data: { codicon: "organization", label: "Council", path: "/council" },
		});
	},
};
