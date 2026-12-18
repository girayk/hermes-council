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
	useValue,
} from "@hermes/plugin-sdk";
import { useEffect, useMemo, useState } from "react";
import { jsx, jsxs } from "react/jsx-runtime";

const ID = "hermes-council";
let CTX = null;

function ownerScope(owner) {
	const connectionId = owner?.connectionId?.trim();
	const profile = owner?.profile?.trim();
	return connectionId && profile ? JSON.stringify([connectionId, profile]) : null;
}

function useCouncilScope() {
	return ownerScope(useValue(host.state.focusedSessionOwner));
}

function restForScope(scope, path, opts) {
	// pluginRest captures focusedSessionOwner synchronously while constructing
	// its request. Keep validation and dispatch in this same synchronous turn.
	if (ownerScope(host.state.focusedSessionOwner.get()) !== scope) {
		throw new Error("The active Council agent changed before the request was sent.");
	}
	return CTX.rest(path, opts);
}

function useCouncilConfig(scope) {
	return useQuery({
		queryKey: [ID, scope, "config"],
		enabled: scope !== null,
		queryFn: () => restForScope(scope, "/config"),
		staleTime: 30_000,
	});
}

function useProviders(scope) {
	return useQuery({
		queryKey: [ID, scope, "models"],
		enabled: scope !== null,
		queryFn: async () => (await restForScope(scope, "/models")).providers || [],
		staleTime: 60_000,
	});
}

function useRuns(scope) {
	return useQuery({
		queryKey: [ID, scope, "runs"],
		enabled: scope !== null,
		queryFn: async () => (await restForScope(scope, "/runs?limit=20")).runs || [],
	});
}

function useFullCatalog(provider, enabled) {
	const scope = useCouncilScope();
	return useQuery({
		queryKey: [ID, scope, "models-full", provider],
		enabled: scope !== null && !!provider && enabled,
		queryFn: async () => {
			const res = await restForScope(scope, `/models/full?provider=${encodeURIComponent(provider)}`);
			return res.models || [];
		},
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

function CouncilPage() {
	const scope = useCouncilScope();
	const qc = useQueryClient();
	const cfgQ = useCouncilConfig(scope);
	const provQ = useProviders(scope);
	const runsQ = useRuns(scope);
	// Edits belong to one connection-qualified owner. A background refetch must
	// never write the loaded preset back to disk or carry edits to another agent.
	const [edit, setEdit] = useState(null);
	const draft = edit?.scope === scope ? edit.preset : cfgQ.data?.preset;
	const setDraft = (update) => {
		if (!scope) return;
		setEdit((prev) => {
			const base = prev?.scope === scope ? prev.preset : cfgQ.data?.preset;
			return base ? { scope, preset: update(base) } : prev;
		});
	};
	useEffect(() => setEdit(null), [scope]);

	const save = useMutation({
		mutationFn: ({ scope: targetScope, preset }) =>
			restForScope(targetScope, "/config", {
				method: "POST",
				body: { presets: { default: preset }, default_preset: "default" },
			}),
		onSuccess: (res, variables) => {
			if (res?.error) host.notifyError?.(res.error);
			else qc.invalidateQueries({ queryKey: [ID, variables.scope, "config"] });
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
		if (!scope || edit?.scope !== scope || !payloadReady(edit.preset) || save.isPending || save.variables === edit) return;
		const t = setTimeout(() => save.mutate(edit), 600);
		return () => clearTimeout(t);
	}, [scope, edit, save.isPending, save.variables]); // eslint-disable-line react-hooks/exhaustive-deps

	const setSeat = (i, slot) =>
		setDraft((prev) => ({ ...prev, members: prev.members.map((s, j) => (j === i ? { ...s, ...slot } : s)) }));

	if (!scope) return jsx("div", { className: "p-5 text-xs text-(--ui-text-tertiary)", children: "Open a chat to choose which agent this Council belongs to." });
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
					onClick: () => save.mutate(edit?.scope === scope ? edit : { scope, preset: draft }),
					disabled: save.isPending || !scope || !payloadReady(draft),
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
										jsxs("div", {
											className: "rounded-md border border-(--ui-stroke-tertiary) px-2.5 py-1.5 text-xs",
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
