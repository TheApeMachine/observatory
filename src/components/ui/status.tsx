import type { JSX } from "solid-js";

export type StatusLevel = "ok" | "busy" | "warn" | "crit" | "off";

export const STATUS_LABELS: Record<StatusLevel, string> = {
	ok: "Nominal",
	busy: "Active",
	warn: "Degraded",
	crit: "Critical",
	off: "Offline",
};

export const Status = () => null;

interface DotProps {
	level: StatusLevel;
}

Status.Dot = (props: DotProps) => {
	return (
		<span class="ui-status-dot" data-level={props.level} aria-hidden="true" />
	);
};

interface BadgeProps {
	level?: StatusLevel;
	children?: JSX.Element;
	class?: string;
}

Status.Badge = (props: BadgeProps) => {
	return (
		<span class={props.class ? `ui-badge ${props.class}` : "ui-badge"}>
			{props.level ? <Status.Dot level={props.level} /> : null}
			<span>
				{props.children ?? (props.level ? STATUS_LABELS[props.level] : "")}
			</span>
		</span>
	);
};

interface MeterProps {
	label: string;
	value: number;
	max: number;
	unit?: string;
}

Status.Meter = (props: MeterProps) => {
	const pct = () => Math.max(0, Math.min(100, (props.value / props.max) * 100));
	const formatted = () => {
		const rounded =
			props.value >= 100
				? Math.round(props.value)
				: Math.round(props.value * 10) / 10;
		if (!props.unit) return String(rounded);
		return props.unit === "%" ? `${rounded}%` : `${rounded} ${props.unit}`;
	};

	return (
		<div class="ui-meter">
			<span class="ui-meter__label">{props.label}</span>
			<span class="ui-meter__value">{formatted()}</span>
			<div
				class="ui-meter__track"
				role="progressbar"
				aria-label={props.label}
				aria-valuenow={props.value}
				aria-valuemin={0}
				aria-valuemax={props.max}
			>
				<div class="ui-meter__fill" style={{ width: `${pct()}%` }} />
			</div>
		</div>
	);
};
